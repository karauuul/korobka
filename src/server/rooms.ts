// Кімнати (spec v2 1, 4.1, 4.2, 4.5; v1 3.3–3.6): учасники, присутність, хто керує, рушій сесії, проєкції, розсилка.
// Node однопотоковий, а act синхронний, тож дії кімнати серіалізовані без локів.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { GAMES, isGame, type GameId } from '../games/meta.ts';
import { GameError, type Ctx, type GameDef, type Memory, type Outcome } from '../games/types.ts';
import { CHAT_KEEP, CHAT_RAW, RATE, REACTIONS, STATUSES, allow, cleanChat, type Status } from '../shared/chat.ts';
import { CLOSE, type ChatLine, type ClientMsg, type MemberView, type Played, type Profile, type Projected, type RoomView, type ServerMsg, type UserId } from '../shared/protocol.ts';
import { CODE_LEN } from '../shared/text.ts';
import { writer } from '../shared/delta.ts';
import { dedupeOutcome, swapDeep, swapId, type Db, type RoomRow } from './db.ts';

export type Defs = Partial<Record<GameId, GameDef<unknown, unknown, unknown>>>;
type Log = (ev: string, data?: { rooms: number }) => void;

const MAX_MEMBERS = 24;           // В19
const MAX_SOCKETS = 5;            // на користувача в кімнаті (v1 р. 18)
const GRACE = 5_000;              // away після останнього сокета (v1 3.5)
const HOST_GRACE = 30_000;        // запас власника (v1 р. 17)
const RESUME = 12_000;            // тихий рестарт: хто був онлайн до зупинки, лишається онлайн, доки перепідключається
const EVENING = 6 * 3600_000;     // новий вечір (В18)
const EXPIRE = 2 * 3600_000;      // кімната на один вечір: геть через 2 год після того, як пішов останній (decisions-log 2026-12-03)
const IDLE = 60_000, HB = 25_000; // heartbeat (v1 3.4)
const FLOOD = 20;                 // повідомлень за секунду
const TOUCH = 10 * 60_000;       // кімната з людьми без дій: updated_at рухається не рідше, ніж раз на 10 хв
const SITE = 45_000;              // головна без сокета: «на сайті», якщо питала boot за останні 45 с

// match: номер партії в сесії (rematch +1); matchEndedAt: кінець поточної партії (over), до rematch чи toSetup. Нова сесія пише
// обидва з запуску, тож сесія без них записана старою збіркою (legacyEnd). startUnknown: стара сесія піднялась посеред партії чи
// в підсумках, а її matchStartedAt тоді був запуском лобі: справжнього старту немає до наступного (start, rematch, toSetup)
type Session = { id: string; game: GameId; state: unknown; startedAt: number; matchStartedAt: number; match: number; matchEndedAt: number | null; startUnknown?: true };
/** home: сокет головної (вона теж «у кімнаті»: присутність, корона, підготовка), а не столу; посеред партії за стіл не рахується. */
type Client = { ws: WebSocket; user: UserId; seen: number; burst: number; burstAt: number; sent: string; home?: boolean | 'signals'; write?: ReturnType<typeof writer> };
type Room = {
  id: string; code: string; ownerId: UserId | null; pick: GameId; session: Session | null; memory: Memory; rev: number; updatedAt: number;
  host: UserId | null;                                       // hostId останнього знімка, у SQLite: корона після рестарту
  members: Map<UserId, number>;                              // joinedAt
  stats: Map<UserId, { wins: number; plays: number }>;
  eveningAt: number; evening: Played[];                      // початок вечора (В18) і його партії з matches
  clients: Set<Client>;
  away: Map<UserId, number>;                                 // коли закрився останній сокет
  resumed: Set<UserId>;                                      // були онлайн у мить зупинки попереднього процесу: онлайн до bootAt + resume
  kicked: Set<UserId>;                                       // прибрані до нового вечора; у SQLite у memory.kicked, рестарт пам’ятає
  chat: ChatLine[];                                          // останні CHAT_KEEP рядків чату, лише в пам’яті (рестарт їх губить)
  rate: Map<UserId, { say: number[]; react: number[]; status: number[] }>;   // тротлінг чату, реакцій і статусів на людину, не на сокет
  status: Map<UserId, { s: Status; c: Client }>;             // читає правила чи пише: з якого сокета, щоб його close знімав статус
  want: { key: string; ids: Map<UserId, GameId | null> };    // голоси гостей (null: «Ще раз», інакше інша гра) у підсумках партії key (wantKey), лише в пам’яті
};

const GAME_IDS = Object.keys(GAMES) as [GameId, ...GameId[]];
const Id = z.string().min(1).max(64);
const Msg: z.ZodType<ClientMsg> = z.discriminatedUnion('t', [
  z.object({ t: z.literal('room.pick'), id: Id, game: z.enum(GAME_IDS) }),
  z.object({ t: z.literal('game.launch'), id: Id }),
  z.object({ t: z.literal('game.action'), id: Id, a: z.unknown() }),
  z.object({ t: z.literal('game.end'), id: Id, game: z.enum(GAME_IDS).optional() }),
  z.object({ t: z.literal('room.kick'), id: Id, user: Id }),
  z.object({ t: z.literal('room.crown'), id: Id, user: Id }),
  z.object({ t: z.literal('room.leave'), id: Id }),
  z.object({ t: z.literal('chat.say'), id: Id, text: z.string().max(CHAT_RAW) }),
  z.object({ t: z.literal('chat.react'), id: Id, e: z.number().int().min(0).max(REACTIONS.length - 1), to: Id.optional() }),
  z.object({ t: z.literal('chat.status'), id: Id, s: z.enum(STATUSES).nullable() }),
  z.object({ t: z.literal('room.want'), id: Id, on: z.boolean(), game: z.enum(GAME_IDS).optional() }),
  z.object({ t: z.literal('hb') }),
]);

/** Єдине місце, що створює Projected (v1 3.3): стан іде в мережу лише через def.view(). */
export const project = <V>(def: GameDef<unknown, unknown, V>, state: unknown, viewer: UserId | null, spectator?: () => V) => def.view(state, viewer, spectator) as Projected<V>;

const send = (ws: WebSocket, msg: ServerMsg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
const rng = () => randomInt(2 ** 47) / 2 ** 47;

/** Час кімнат: now() і разовий таймер після ms (unref, не скасовується). Тести підставляють керований годинник і рухають
 *  час явно, тож межі запасів не залежать від затримок циклу подій. */
export type Clock = { now: () => number; after: (ms: number, fn: () => void) => void };
const REAL: Clock = { now: () => Date.now(), after: (ms, fn) => { setTimeout(fn, ms).unref(); } };

const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Незмінний id кімнати для посилання й сокета: 10 знаків base62 (≈ 59 біт), не вгадується перебором, як 4 цифри коду. */
export const newRoomId = () => [...randomBytes(10)].map((b) => B62[b % 62]).join('');
/** Код кімнати: CODE_LEN цифр без нуля попереду. Тести підставляють свій генератор, щоб перевидати той самий код. */
export const randomCode = () => String(randomInt(10 ** (CODE_LEN - 1), 10 ** CODE_LEN));

/** hostGrace: запас власника (v1 р. 17), resume: запас тихого рестарту, touchEvery: запис updated_at кімнати з людьми без дій;
 *  тести дають коротші, щоб не чекати. */
export function createHub(db: Db, defs: Defs, log: Log, build: string,
  { hostGrace = HOST_GRACE, resume = RESUME, touchEvery = TOUCH, clock = REAL, codes = randomCode }: { hostGrace?: number; resume?: number; touchEvery?: number; clock?: Clock; codes?: () => string } = {}) {
  const live = new Map<string, Room>();
  const profiles = new Map<UserId, Profile>();
  let stopped = false;
  const bootAt = clock.now();

  function profile(id: UserId | null) {
    if (!id) return null;
    let p = profiles.get(id) ?? null;
    if (!p && (p = db.getUser(id))) profiles.set(id, p);
    return p;
  }

  // Однаковий joinedAt (та сама мілісекунда) розводить порядок вставки: у Map він зберігається, sort стабільний,
  // а SQLite віддає учасників за joined_at, rowid, тож після рестарту порядок той самий
  const byJoined = (r: Room) => [...r.members].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const hasSocket = (r: Room, u: UserId) => { for (const c of r.clients) if (c.user === u) return true; return false; };
  const near = (r: Room, u: UserId, now: number, grace: number) => hasSocket(r, u) || now - (r.away.get(u) ?? -Infinity) < grace;
  /** Партія йде (не підготовка й не підсумки): тоді за столом лише ті, хто в самій кімнаті, а не на головній. */
  const playing = (r: Room) => {
    const s = r.session, def = s && defs[s.game];
    try { return !!def?.playing?.(s!.state); } catch { return false; }
  };
  /** Сокет, що садить за стіл: кімнатний завжди, головної лише поза партією (підготовка, підсумки). */
  const seated = (r: Room, u: UserId) => { let p: boolean | undefined; for (const c of r.clients) if (c.user === u && (!c.home || !(p ??= playing(r)))) return true; return false; };
  /** Онлайн для правил: сокет столу або звичайний grace. Лише ці люди сідають за стіл (init, join, ctx.members). Посеред партії ще й
   *  ті, хто перепідключається після рестарту: інакше крок чи питання закривав би сам перший, хто повернувся. */
  const online = (r: Room, u: UserId, now: number) => seated(r, u) || now - (r.away.get(u) ?? -Infinity) < GRACE
    || (now < bootAt + resume && r.resumed.has(u) && playing(r));
  /** Онлайн для показу: будь-який сокет (і головна), grace, ще й ті, хто був онлайн до рестарту і перепідключається (до bootAt + resume). */
  const shown = (r: Room, u: UserId, now: number) => near(r, u, now, GRACE) || (now < bootAt + resume && r.resumed.has(u));
  // Хто був онлайн, коли попередній процес зупинявся (stop пише стовпець online). Читається й стирається один раз на буті,
  // тож бут, що зупинився, не завантаживши кімнату, не передасть старий список наступному; копія тут для lazy load і peek.
  // Лише якщо та зупинка була щойно перед цим бутом
  const atBoot = new Map<string, UserId[]>();
  for (const row of db.takeOnline()) {
    const was = JSON.parse(row.online) as { at: number; ids: UserId[] };
    if (bootAt - was.at < resume) atBoot.set(row.id, was.ids);
  }
  const resumedOf = (id: string) => new Set(clock.now() < bootAt + resume ? atBoot.get(id) : []);
  /** v1 3.5: власник, якщо онлайн із запасом 30 с, інакше найдавніший за joinedAt серед онлайн.
   *  Після рестарту away порожній (онлайн лише resumed, до bootAt + resume): перші 30 с корона в того, хто керував у останньому знімку (стовпець host), якщо він ще учасник,
   *  а не у власника, що давно пішов, і не в першого, хто перепідключився. */
  function hostOf(r: Room, now: number): UserId {
    // resumed власника не рахуємо: до рестарту корона могла бути вже не в нього, а запас після рестарту тримає kept
    if (r.ownerId && near(r, r.ownerId, now, hostGrace)) return r.ownerId;
    const kept = r.host ?? r.ownerId;
    if (now - bootAt < hostGrace && kept && r.members.has(kept)) return kept;
    // корону бере будь-який живий сокет (і головна), а не лише той, що за столом: хто на головній посеред партії, корону не губить
    return byJoined(r).find((u) => u !== r.ownerId && near(r, u, now, GRACE)) ?? r.ownerId ?? '';
  }

  /** Однакові ніки: «Іван 2» (v1 р. 19). Найдавніший за joinedAt лишає нік без суфікса. */
  function names(ids: UserId[]) {
    const out = new Map<UserId, Profile>(), taken = new Set<string>();
    for (const id of ids) {
      const p = profile(id);
      if (!p) continue;
      let name = p.name, key = name.toLocaleLowerCase('uk');
      for (let n = 2; taken.has(key); n++) {
        name = `${p.name} ${n}`;
        key = name.toLocaleLowerCase('uk');
      }
      taken.add(key);
      out.set(id, { ...p, name });
    }
    return out;
  }

  /** Новий вечір (В18): усі офлайн 6 год, тож скидаються usedWords, usedIdeas, seenCards, captained і сесія. updatedAt рухають вхід, commit і вихід останнього. */
  function evening(r: Room, now: number) {
    if (r.clients.size || now - r.updatedAt < EVENING) return;
    r.memory.usedWords = [];
    delete r.memory.usedIdeas;
    r.memory.seenCards = [];
    r.memory.captained = [];
    r.session = null;
    r.kicked.clear();
    delete r.memory.kicked;
    r.eveningAt = now;
    r.evening = [];
    r.chat = [];
    db.setEvening(now, r.id);
  }

  /** Рядок matches у партію вечора: старі рядки без команди й рахунку дають лише гравців і переможців. */
  function played(row: { game: string; result: string; started_at: number; finished_at: number }): Played {
    const { log: _, ...o } = JSON.parse(row.result) as Outcome & { log?: unknown };
    return { ...o, game: row.game as GameId, startedAt: row.started_at, finishedAt: row.finished_at };
  }

  function touch(r: Room, now: number) {
    db.touchRoom(now, r.id);
    r.updatedAt = now;
  }

  /** Сесія, записана до match і matchEndedAt (стара збірка). У підсумках кінець з рядка matches тієї самої партії (started_at =
   *  matchStartedAt), а без нього остання дія кімнати, але не «зараз» (хвилини пігулки на підсумках інакше росли б). Посеред партії
   *  чи в підсумках matchStartedAt старої збірки був запуском лобі, а не стартом партії: старт невідомий (startUnknown), хвилин
   *  немає до наступного старту. Пишеться одразу, без rev++ і без руху updated_at (від нього рахується новий вечір). */
  function legacyEnd(r: Room, row: RoomRow) {
    const s = r.session as (Omit<Session, 'match' | 'matchEndedAt'> & Partial<Session>) | null, def = s && defs[s.game];
    if (!s || !def || s.matchEndedAt !== undefined) return;
    let over = false, playing = false;
    try { over = !!def.result?.(s.state); playing = !!def.playing?.(s.state); } catch { /* код гри: без кінця, як і було */ }
    s.match ??= 0;
    s.matchEndedAt = over ? db.played(r.id, 0).findLast((m) => m.started_at === s.matchStartedAt)?.finished_at ?? row.updated_at : null;
    if (over || playing) s.startUnknown = true;
    db.saveRoom(r.ownerId, r.pick, JSON.stringify(s), row.memory, row.rev, row.updated_at, r.id);
  }

  /** Строк кімнати вечора (product-v3 розділ 1): без жодного сокета й 2 год без руху updated_at кімната закрита одразу, а не з
   *  наступним sweep. Один предикат для boot, коду, посилання й сокета; перегляд строку не подовжує. Під час запасу тихого рестарту
   *  нічого не закривається: люди саме перепідключаються. Закриту кімнату прибирає з пам’яті й БД, як sweep. */
  function expired(id: string, now = clock.now()) {
    if (now < bootAt + resume) return false;
    const r = live.get(id), at = r ? (r.clients.size ? Infinity : r.updatedAt) : db.room(id)?.updated_at;
    if (at === undefined || now - at < EXPIRE) return false;
    db.dropRoom(id);
    live.delete(id);
    log('rooms_expired', { rooms: 1 });
    return true;
  }

  function load(id: string): Room | null {
    if (expired(id)) return null;
    const hit = live.get(id);
    if (hit) return hit;
    const row = db.room(id);
    if (!row) return null;
    const session: Session | null = row.session && JSON.parse(row.session);
    const memory = JSON.parse(row.memory) as Memory;
    const r: Room = {
      id, code: row.code, ownerId: row.owner, host: row.host, pick: defs[row.pick as GameId] ? row.pick as GameId : 'codenames', memory, rev: row.rev, updatedAt: row.updated_at,
      session: session && defs[session.game] ? session : null,     // гру прибрали з реєстру: сесія не відкривається
      members: new Map(db.members(id).map((m) => [m.user, m.joined_at])),
      stats: new Map(db.stats(id).map((s) => [s.user, { wins: s.wins, plays: s.plays }])),
      eveningAt: row.evening_at, evening: db.played(id, row.evening_at).map(played),
      clients: new Set(), away: new Map(), resumed: resumedOf(id), kicked: new Set(memory.kicked),
      chat: [], rate: new Map(), status: new Map(), want: { key: '', ids: new Map() },
    };
    legacyEnd(r, row);
    evening(r, clock.now());
    if (r.session) defs[r.session.game]?.restore?.(r.session.state, r.memory);
    live.set(id, r);
    return r;
  }

  function ctx(r: Room, now: number, memory: Memory): Ctx {
    // На мітку, підказку чи відкриття плитки правила складу не питають.
    let members: Ctx['members'] | undefined;
    return { now, rng, memory, hostId: hostOf(r, now), get members() {
      if (members) return members;
      const ids = byJoined(r), nm = names(ids);
      return members = ids.map((id) => ({ id, name: nm.get(id)?.name ?? '', online: online(r, id, now), wins: r.stats.get(id)?.wins ?? 0 }));
    } };
  }

  type Match = Outcome & { game: GameId; startedAt: number; log: unknown };
  /** Рядки match_players: перемога з winners; місце з placements, інакше переможці 1, решта 2; без переможців місць немає. */
  function seats(m: Outcome) {
    return [...new Set(m.players)].map((id) => {
      const at = m.placements?.findIndex((g) => g.includes(id)) ?? -1;
      return { id, won: m.winners.includes(id) ? 1 : 0, place: at >= 0 ? at + 1 : m.placements ? null : m.winners.length ? (m.winners.includes(id) ? 1 : 2) : null };
    });
  }
  type Change = Partial<Pick<Room, 'ownerId' | 'pick' | 'session' | 'memory'>> & {
    match?: Match; before?: { session: string; memory: string }; remove?: UserId; notify?: boolean;
  };
  // Спочатку SQLite. Лише успішна транзакція міняє живу кімнату, rev, рахунок і право на наступний хід.
  function commit(r: Room, change: Change = {}) {
    const { session = r.session, memory = r.memory, ownerId = r.ownerId, pick = r.pick, match, before, remove } = change;
    const state = session && JSON.stringify(session), mem = JSON.stringify(memory);
    if (!remove && before && state === before.session && mem === before.memory) return;
    const now = clock.now(), rev = r.rev + 1;
    const save = () => {
      if (db.saveRoom(ownerId, pick, state, mem, rev, now, r.id) !== 1) throw new Error('missing_room');
      if (remove) db.removeMember(r.id, remove);
      if (match) {
        const { game, startedAt, ...result } = match;
        db.addMatch(r.id, game, seats(match), JSON.stringify(result), startedAt, now);
      }
    };
    if (match || remove) db.tx(save);
    else save();  // один UPDATE уже атомарний
    Object.assign(r, { session, memory, ownerId, pick, rev, updatedAt: now });
    if (match) {
      const { log: _, ...m } = match;
      r.evening = [...r.evening, { ...m, finishedAt: now }];
    }
    if (match) for (const id of match.players) {
      const s = r.stats.get(id) ?? { wins: 0, plays: 0 };
      s.plays++;
      if (match.winners.includes(id)) s.wins++;
      r.stats.set(id, s);
    }
    if (change.notify) nudge(r);
  }

  /** Повідомлення винятку та дії гри можуть містити таємниці. У журнал потрапляє тільки код події. */
  function attempt(fn: () => void): string | null {
    try { fn(); return null; } catch (e) {
      if (e instanceof GameError) return e.message;
      log('game_error');
      return 'INTERNAL';
    }
  }

  /** Рушій v1 3.3 з дельтами v2 4.5: act/join/leave на клоні, commit, запис матчу рівно раз. */
  type Move = (def: GameDef<unknown, unknown, unknown>, s: unknown, ctx: Ctx) => void;
  function draft(r: Room, fn: Move): Change | string {
    const prevSession = r.session!, def = defs[prevSession.game]!, now = clock.now();
    // Клон через JSON, а не structuredClone: стан однаково живе в SQLite як JSON, тож Map чи Set ламаються одразу, а не після рестарту
    const before = { session: JSON.stringify(prevSession), memory: JSON.stringify(r.memory) };
    const s = JSON.parse(before.session) as Session, memory = JSON.parse(before.memory) as Memory;
    type Result = ReturnType<NonNullable<typeof def.result>>;
    let prev: Result = null, next: Result = null, matchLog: unknown = null, wasPlaying = false, isPlaying = false;
    // result() і view() теж код гри: їхня помилка дає INTERNAL і лишає кімнату як була
    const err = attempt(() => {
      prev = def.result?.(s.state) ?? null;
      wasPlaying = def.playing?.(s.state) ?? false;
      fn(def, s.state, ctx(r, now, memory));
      next = def.result?.(s.state) ?? null;
      isPlaying = def.playing?.(s.state) ?? false;
      // log партії береться з проєкції глядача: у ній немає секретів
      if (!prev && next) matchLog = (project(def, s.state, null) as { log?: unknown }).log ?? null;
    });
    if (err) return err;
    // rematch (чи toSetup): нова партія тієї самої сесії; старт партії (spec 4.1: start або rematch) там, де гра почала йти,
    // тож лобі першої партії в хвилини не входить. Гра без playing рахує від запуску й від rematch
    if (prev && !next) {
      s.match++;
      s.matchStartedAt = now;
      s.matchEndedAt = null;
      delete s.startUnknown;
    }
    if (!wasPlaying && isPlaying) {
      s.matchStartedAt = now;
      delete s.startUnknown;
    }
    if (!prev && next) s.matchEndedAt = now;
    const match = !prev && next ? { ...(next as NonNullable<Result>), game: s.game, startedAt: s.matchStartedAt, log: matchLog } : undefined;
    return { session: s, memory, before, match, notify: (wasPlaying && !isPlaying) || !!match };
  }

  function run(r: Room, fn: Move): string | null {
    const change = draft(r, fn);
    if (typeof change === 'string') return change;
    commit(r, change);
    return null;
  }

  /** Партія скінчилась: гостю, чиє злиття з акаунтом чекало її кінця, сокет каже спитати HTTP. Злити тут же не можна: рядок гостя
   *  зникає, а sid браузера міняє лише HTTP-відповідь (main.ts identify), тож без неї браузер лишився б з мертвою cookie. */
  function nudge(r: Room) {
    for (const c of r.clients) if (db.pendingOf(c.user)) send(c.ws, { t: 'merge' });
  }

  function broadcast(r: Room) {
    if (stopped) return;
    // нова партія, кімната чи кінець сесії: голоси «Ще раз» минулих підсумків скидаються
    if (r.want.key && r.want.key !== wantKey(r)) { r.want = { key: '', ids: new Map() }; tellWant(r); }
    const now = clock.now(), ids = byJoined(r), nm = names(ids), hostId = hostOf(r, now);
    // корона пишеться лише коли змінилась: перехід через 30 с без власника не має commit, а рестарт мусить його пам’ятати
    if (hostId !== (r.host ?? '')) {
      try {
        db.setHost(hostId || null, r.id);
        r.host = hostId || null;
      } catch { log('host_error'); }
    }
    const members: MemberView[] = ids.flatMap((id) => {
      const p = nm.get(id), st = r.stats.get(id);
      return p ? [{ ...p, online: shown(r, id, now), live: online(r, id, now), wins: st?.wins ?? 0, plays: st?.plays ?? 0 }] : [];
    });
    const ready = ids.filter((u) => online(r, u, now)).length;
    const base = { id: r.id, code: r.code, rev: r.rev, now: 0, hostId, ownerId: r.ownerId, pick: r.pick, members, ready, evening: r.evening };
    const s = r.session, def = s && defs[s.game];
    let shared: Projected<unknown> | undefined;
    const spectator = () => shared ??= project(def!, s!.state, null);
    const compared = new WeakMap();
    let home: { key: string; match: string | null } | undefined;
    for (const c of r.clients) {
      if (c.ws.readyState !== c.ws.OPEN || !r.members.has(c.user)) continue;
      if (c.home === 'signals') {
        // Головна читає дані через boot. Сюди не проєктуємо ані гру, ані чат, навіть капітанові.
        if (!home) {
          const match = s && !idle(r) ? `${s.id}:${s.match}` : null;
          const key = JSON.stringify([r.pick, hostId, r.ownerId, members.map(m => [m.id, m.name, m.avatar, m.online, m.wins]),
            s?.id, s?.match, match, s?.matchEndedAt]);
          home = { key, match };
        }
        if (home.key !== c.sent) send(c.ws, { t: 'home', match: home.match });
        c.sent = home.key;
        continue;
      }
      let session: RoomView['session'] = null;
      if (s && def) try { session = { id: s.id, game: s.game, match: s.match, matchStartedAt: s.startUnknown ? null : s.matchStartedAt, matchEndedAt: s.matchEndedAt, view: project(def, s.state, c.user, spectator) }; } catch {
        log('projection_error');
        c.ws.close(1011);
        continue;
      }
      const room: RoomView = { ...base, session };
      if (c.write) {
        const msg = c.write(room, now, compared);
        if (msg) send(c.ws, msg);
        continue;
      }
      // Однаковий знімок сокету вдруге не шлемо (v1 3.3); now у порівнянні не бере участі
      const key = JSON.stringify(room);
      if (key === c.sent) continue;
      c.sent = key;
      send(c.ws, { t: 'room.state', room: { ...room, now } });
    }
  }

  /** why 'left': вийшов сам, а не прибрали; головна тоді не каже «Тебе прибрали з кімнати» (net.ts onClose). */
  const closeUser = (r: Room, u: UserId, code: number, why = '') => { for (const c of r.clients) if (c.user === u) c.ws.close(code, why); };

  /** room.leave і room.kick (v2 2.10): def.leave у сесії, рядок members геть. Власник переходить найдавнішому, хто на зв’язку
   *  (product-v3 розділ 1), а коли нікого немає, першому, хто зайде (connect: ownerId ??=). */
  function remove(r: Room, u: UserId, kick = false): string | null {
    const change: Change | string = r.session && defs[r.session.game]?.leave ? draft(r, (def, s, cx) => def.leave!(s, u, cx)) : {};
    if (typeof change === 'string') return change;
    const memory = change.memory ?? { ...r.memory }, now = clock.now(), moved = r.ownerId === u;
    if (memory.captained) memory.captained = memory.captained.filter((p) => p !== u);
    if (kick) memory.kicked = [...r.kicked, u];
    const ownerId = moved ? byJoined(r).find((x) => x !== u && near(r, x, now, GRACE)) ?? null : r.ownerId;
    commit(r, { ...change, ownerId, memory, remove: u });
    if (kick) r.kicked.add(u);
    r.members.delete(u);
    r.away.delete(u);
    r.resumed.delete(u);
    r.rate.delete(u);
    unstatus(r, u);
    if (moved) ownerMoved(r);
    return null;
  }

  /** Новий власник може бути не на зв’язку: таймер з close стоїть лише для того, хто був власником у мить від’єднання,
   *  тож перехід до заступника плануємо тут, на кінець запасу від його від’єднання, а не від зміни власника.
   *  Без away (не заходив від рестарту) він і так не онлайн, корону бере заступник одразу. Зайвий broadcast нічого не шле. */
  function ownerMoved(r: Room) {
    const away = r.ownerId && !hasSocket(r, r.ownerId) ? r.away.get(r.ownerId) : undefined;
    if (away !== undefined) clock.after(Math.max(0, away + hostGrace - clock.now()) + 50, () => broadcast(r));
  }

  /** Кімната й підготовка гри це один екран (бриф v5, decisions-log 2026-11-24): сесія обраної гри в підготовці є завжди, щойно
   *  в кімнаті хтось є. Мінімуму гравців тут немає: чого бракує до старту, каже сама гра (start). null: є або створено. */
  function setup(r: Room, now: number, pick = r.pick): string | null {
    const def = defs[pick];
    if (!def) return 'BAD_ACTION';
    const lobby = { ...r, pick, session: null };
    const ids = byJoined(lobby).filter((u) => online(lobby, u, now));
    const memory = JSON.parse(JSON.stringify(r.memory)) as Memory;
    let state: unknown;
    const err = attempt(() => { state = JSON.parse(JSON.stringify(def.init(ids, ctx(lobby, now, memory)))); });
    if (err) return err;
    const session = { id: randomUUID(), game: pick, state, startedAt: now, matchStartedAt: now, match: 0, matchEndedAt: null };
    commit(r, { memory, session, pick });
    return null;
  }
  /** Сесія в підготовці: партія не йде й підсумків немає. Лише тоді гру можна змінити. */
  function idle(r: Room): boolean {
    const s = r.session, def = s && defs[s.game];
    if (!s || !def) return true;
    try { return !def.playing?.(s.state) && !def.result?.(s.state); } catch { return false; }
  }

  function handle(r: Room, by: UserId, m: Exclude<ClientMsg, { t: 'hb' }>): string | null {
    const now = clock.now();
    if (m.t === 'game.action') {
      if (!r.session) return 'NO_SESSION';
      const parsed = defs[r.session.game]!.action.safeParse(m.a);
      if (!parsed.success) return 'BAD_ACTION';
      return run(r, (def, s, cx) => def.act(s, by, parsed.data, cx));
    }
    if (m.t === 'room.leave') return remove(r, by);
    if (hostOf(r, now) !== by) return 'NOT_HOST';
    switch (m.t) {
      case 'room.pick':
        if (!idle(r)) return 'IN_SESSION';
        if (!defs[m.game]) return 'BAD_ACTION';   // гри немає в серверному реєстрі: її не обрати
        if (!r.session || r.pick !== m.game) return setup(r, now, m.game);
        commit(r);
        return null;
      case 'game.launch': {
        // підготовка вже є з першого входу. Запуск у підготовці розсаджує всіх, хто на зв’язку, наново (як перший запуск раніше);
        // посеред партії чи в підсумках відмова
        if (!idle(r)) return 'IN_SESSION';
        return setup(r, now);
      }
      case 'game.end':
        // Партія не в over нікуди не пишеться; та, що дійшла до over, уже записана в run()
        if (!r.session) return 'NO_SESSION';
        { const err = setup(r, now, m.game); if (err) return err; }
        nudge(r);
        return null;
      // Передає й прибирає власника лише сам власник: той, хто керує замість нього, не забирає кімнату собі (spec 2.8, decisions-log)
      case 'room.crown':
        if (by !== r.ownerId) return 'NOT_HOST';
        // адресат мусить мати живий сокет: щойно від’єднаний у межах grace ще «онлайн», але корону вже не візьме.
        // Сокет, що вже отримав close-кадр (CLOSING), не живий, хоч close-подія ще не прибрала його з clients
        if (!r.members.has(m.user) || ![...r.clients].some((c) => c.user === m.user && c.ws.readyState === c.ws.OPEN)) return 'BAD_ACTION';
        commit(r, { ownerId: m.user });
        ownerMoved(r);
        return null;
      case 'room.kick':
        if (!r.members.has(m.user) || m.user === by || m.user === r.ownerId) return 'BAD_ACTION';
        return remove(r, m.user, true);
      default: return 'BAD_ACTION';
    }
  }

  /** Чат і реакції столу (decisions-log 2026-12-05): будь-який учасник, і глядач; прибраний сюди не доходить (onMessage, connect).
   *  Публічні для кімнати, тож ідуть усім сокетам однаково. Текст не пишеться в лог. */
  function talk(r: Room, by: UserId, m: Extract<ClientMsg, { t: 'chat.say' | 'chat.react' | 'chat.status' | 'room.want' }>, c: Client): string | null {
    const now = clock.now();
    let rt = r.rate.get(by);
    if (!rt) r.rate.set(by, (rt = { say: [], react: [], status: [] }));
    if (m.t === 'room.want') {
      // лише в підсумках партії й лише гість: той, хто керує, сам запускає
      const key = wantKey(r);
      if (c.home || !key || by === hostOf(r, now)) return 'BAD_ACTION';
      if (r.want.key !== key) r.want = { key, ids: new Map() };
      const game = m.game && m.game !== r.session!.game ? m.game : null;   // голос один: інша гра замінює «Ще раз» і навпаки
      if (m.on ? r.want.ids.get(by) === game : !r.want.ids.has(by)) return null;
      if (!allow(rt.react, now, RATE.react)) return 'SLOW';
      if (m.on) r.want.ids.set(by, game);
      else r.want.ids.delete(by);
      tellWant(r);
      return null;
    }
    if (m.t === 'chat.status') {
      if (c.home) return 'BAD_ACTION';   // лише стіл: головна про правила нічого не каже
      const cur = r.status.get(by), was = cur?.s ?? null;
      if (m.s && was === m.s && cur?.c === c) return null;   // повтор того самого: квоту не палимо
      // зняти можна завжди (інакше тротлінг лишив би «пише» висіти); поставити в межах RATE
      if (m.s && !allow(rt.status, now, RATE.status)) return 'SLOW';
      if (m.s) r.status.set(by, { s: m.s, c });
      else if (cur?.c === c) r.status.delete(by);
      else return null;   // статус ставила інша вкладка тієї ж людини: вона його й зніме
      if (was !== m.s) shout(r, { t: 'status', by, s: m.s }, by);
      return null;
    }
    if (m.t === 'chat.react') {
      if (!allow(rt.react, now, RATE.react)) return 'SLOW';
      const to = m.to && m.to !== by && r.members.has(m.to) ? m.to : undefined;   // не з цієї кімнати чи в себе: звичайна реакція
      for (const c of r.clients) if (c.home !== 'signals') send(c.ws, { t: 'react', by, e: m.e, to });
      return null;
    }
    const text = cleanChat(m.text), p = names(byJoined(r)).get(by);
    if (!text || !p) return 'BAD_ACTION';
    if (!allow(rt.say, now, RATE.say)) return 'SLOW';
    const line: ChatLine = { n: Math.max(now, (r.chat.at(-1)?.n ?? 0) + 1), by, name: p.name, avatar: p.avatar, text, at: now };
    r.chat.push(line);
    if (r.chat.length > CHAT_KEEP) r.chat.splice(0, r.chat.length - CHAT_KEEP);
    for (const c of r.clients) if (c.home !== 'signals') send(c.ws, { t: 'chat', line });
    return null;
  }

  /** Статус біля фішки знято: людина пішла, закрила сокет, з якого його ставила, чи злилась з акаунтом. */
  function unstatus(r: Room, u: UserId) {
    if (!r.status.delete(u)) return;
    if (!stopped) shout(r, { t: 'status', by: u, s: null }, u);
  }
  /** Статус лише столам інших: головна статусів не малює, а свій клієнт знає й так. Один JSON на всіх. */
  function shout(r: Room, msg: ServerMsg, by: UserId) {
    let raw = '';
    for (const x of r.clients) if (!x.home && x.user !== by && x.ws.readyState === x.ws.OPEN) x.ws.send((raw ||= JSON.stringify(msg)));
  }
  const statusAll = (r: Room): ServerMsg => ({ t: 'status.all', all: [...r.status].map(([u, x]) => [u, x.s]) });
  /** Підсумки поточної партії: «сесія:партія», поза ними порожньо (голосів «Ще раз» немає). */
  const wantKey = (r: Room) => (r.session && r.session.matchEndedAt !== null ? `${r.session.id}:${r.session.match}` : '');
  const wantMsg = (r: Room): ServerMsg => ({ t: 'want', key: r.want.key,
    all: [...r.want.ids].flatMap(([u, g]) => (g ? [] : [u])), games: [...r.want.ids].flatMap(([u, g]) => (g ? [[u, g] as [UserId, GameId]] : [])) });
  /** Список «Ще раз» усім столам (і собі: інша вкладка тієї ж людини теж бачить свій голос). */
  function tellWant(r: Room) {
    const raw = JSON.stringify(wantMsg(r));
    for (const x of r.clients) if (!x.home && x.ws.readyState === x.ws.OPEN) x.ws.send(raw);
  }

  function onMessage(r: Room, c: Client, raw: string) {
    if (stopped || c.ws.readyState !== c.ws.OPEN) return;
    const now = clock.now();
    c.seen = now;
    if (now - c.burstAt >= 1000) { c.burstAt = now; c.burst = 0; }
    if (++c.burst > FLOOD) return c.ws.close(CLOSE.FLOOD);
    let m: ClientMsg;
    try { m = Msg.parse(JSON.parse(raw)); } catch { return c.ws.close(CLOSE.BAD_MSG); }
    if (m.t === 'hb') return;
    if (c.home === 'signals') return c.ws.close(CLOSE.BAD_MSG);
    if (!r.members.has(c.user)) return c.ws.close(CLOSE.KICKED);
    // чат і реакції повз рушій: без commit, rev++ і знімка; відмова (тротлінг, порожнє) м’яка, сокет живе
    if (m.t === 'chat.say' || m.t === 'chat.react' || m.t === 'chat.status' || m.t === 'room.want') {
      const code = talk(r, c.user, m, c);
      return send(c.ws, code ? { t: 'ack', id: m.id, ok: false, code } : { t: 'ack', id: m.id, ok: true, rev: r.rev });
    }
    const code = handle(r, c.user, m);
    send(c.ws, code ? { t: 'ack', id: m.id, ok: false, code } : { t: 'ack', id: m.id, ok: true, rev: r.rev });
    if (code) return;
    // Після ack: той, хто вийшов, і прибраний більше не в кімнаті, їхні сокети закриваються без перепідключення
    if (m.t === 'room.leave') closeUser(r, c.user, CLOSE.KICKED, 'left');
    if (m.t === 'room.kick') closeUser(r, m.user, CLOSE.KICKED);
    broadcast(r);
  }

  /** room.join (v2 4.2): відкриття сокета /ws?room=<id>. Reconnect це те саме.
   *  limit: ліміт кодів (v2 4.7) для тих, хто ще не учасник. Перевірка до load, щоб перебір не вантажив кімнати в пам’ять;
   *  рахується лише промах, тож вхід в існуючу кімнату нічого не коштує, а вичерпаний ліміт однаковий для влучань і промахів. */
  function connect(ws: WebSocket, userId: UserId | null, id: string, limit = { over: () => false, miss: () => {} }, home: boolean | 'signals' = false, delta = false) {
    const me = profile(userId);
    if (!me) return ws.close(CLOSE.NO_PROFILE);
    const member = live.get(id)?.members.has(me.id) ?? db.members(id).some((m) => m.user === me.id);
    // головна відкриває сокет лише тієї кімнати, де людина вже учасник: вона нікого не вводить у кімнату
    if (home && !member) return ws.close(CLOSE.NO_ROOM);
    if (!member && limit.over()) return ws.close(CLOSE.LIMIT);
    const r = load(id);
    if (!r) {
      limit.miss();
      return ws.close(CLOSE.NO_ROOM);
    }
    if (r.kicked.has(me.id)) return ws.close(CLOSE.KICKED);
    const isNew = !r.members.has(me.id);
    if (isNew && r.members.size >= MAX_MEMBERS) return ws.close(CLOSE.FULL);
    const now = clock.now();
    evening(r, now);
    const mine = [...r.clients].filter((c) => c.user === me.id);
    // ponytail: шостий сокет витісняє найстаріший (зазвичай мертва вкладка); живий старий перепідключиться і витіснить наступний
    if (mine.length >= MAX_SOCKETS) mine[0].ws.close(1008);
    const owner = r.ownerId ?? me.id;
    db.tx(() => {
      if (isNew) db.addMember(id, me.id, now);
      if (!r.ownerId) db.saveRoom(owner, r.pick, r.session && JSON.stringify(r.session), JSON.stringify(r.memory), r.rev, now, id);
      else db.touchRoom(now, id);
      db.seen(now, me.id);
    });
    if (isNew) r.members.set(me.id, now);
    r.ownerId = owner;
    r.updatedAt = now;

    const c: Client = { ws, user: me.id, seen: now, burst: 0, burstAt: now, sent: '', ...(home ? { home } : {}) };
    if (delta && !home) c.write = writer();
    const atTable = mine.some((x) => !x.home);
    r.clients.add(c);
    r.away.delete(me.id);
    // повернувся: далі звичайні правила, і новий обрив дає 5 с grace, а не решту запасу рестарту. Головна не рахується: за столом
    // його ще немає, а без resumed кінець запасу не перерахував би стіл без нього (lapse)
    if (!home) r.resumed.delete(me.id);
    ws.on('message', (data) => {
      // Остання сітка: виняток у слухачі ws інакше валив би весь процес
      try { onMessage(r, c, String(data)); } catch { log('message_error'); ws.close(1011); }
    });
    ws.on('close', () => {
      r.clients.delete(c);
      if (r.status.get(c.user)?.c === c) unstatus(r, c.user);
      // grace починається, коли йде останній сокет столу (кімната → головна теж), або останній взагалі
      if (stopped || !r.members.has(c.user) || (c.home ? hasSocket(r, c.user) : [...r.clients].some((x) => x.user === c.user && !x.home))) return;
      const t = clock.now();
      r.away.set(c.user, t);
      if (!r.clients.size) try { touch(r, t); } catch { r.updatedAt = t; log('touch_error'); }
      // ponytail: таймери на межі grace і запасу власника; зайвий broadcast нічого не шле, бо знімок не змінився.
      // На межі grace ще й def.away: правила, що чекають на тих, хто на зв’язку, рахують наново без чиєїсь дії
      clock.after(GRACE + 50, () => { try { lapse(r, c.user); broadcast(r); } catch { log('lapse_error'); } });
      if (c.user === r.ownerId) clock.after(hostGrace + 50, () => broadcast(r));
    });
    send(ws, { t: 'welcome', me, build, now, ...(db.pendingOf(me.id) ? { pending: true as const } : {}), ...(db.isAccount(me.id) ? { acct: true as const } : {}) });
    if (home !== 'signals') send(ws, { t: 'chat.history', lines: r.chat });   // і на перепідключення: заміна списку
    if (!home) send(ws, statusAll(r));
    if (!home && r.want.key && r.want.key === wantKey(r)) send(ws, wantMsg(r));
    // Хто з’являється онлайн під час сесії, іде в def.join() за правилами гри; для того, хто вже за столом, join нічого не робить
    // Головна посеред партії за стіл не підсідає: це зробить сама кімната, коли людина туди зайде. У підготовці головна теж у лобі
    if (r.session && !(home && playing(r)) && !atTable && defs[r.session.game]?.join) run(r, (def, s, cx) => def.join!(s, me.id, cx));
    // перший, хто зайшов у кімнату без сесії (нова кімната, новий вечір): підготовка обраної гри одразу
    else if (!r.session) setup(r, clock.now());
    broadcast(r);
  }

  /** Людина вже не на зв’язку (grace минув), але учасник: def.away сесії. Повернулась чи пішла насовсім: нічого. */
  function lapse(r: Room, u: UserId) {
    const def = r.session && defs[r.session.game];
    if (stopped || !def?.away || !r.members.has(u) || online(r, u, clock.now())) return;
    run(r, (d, s, cx) => d.away!(s, u, cx));
  }

  /** Профіль змінився (POST /api/profile): новий знімок у кожну живу кімнату, де людина учасник, а її власним столам ще й сам
   *  профіль: у знімку нік може мати число тезки («Іван 2»). Головна дізнається з boot. */
  function profileChanged(p: Profile) {
    profiles.set(p.id, p);
    for (const r of live.values()) if (r.members.has(p.id)) {
      for (const c of r.clients) if (!c.home && c.user === p.id) send(c.ws, { t: 'me', me: p });
      broadcast(r);
    }
  }

  /** Кімната для boot і GET /api/rooms/:code без завантаження в пам’ять: з пам’яті, якщо жива, інакше з БД, усі офлайн.
   *  Від сесії лише гра й startedAt (хвилини на кроці профілю), стан гри звідси не йде. */
  function peek(id: string) {
    if (expired(id)) return null;
    const r = live.get(id), now = clock.now();
    const row = r ? null : db.room(id);
    if (!r && !row) return null;
    const ids = r ? byJoined(r) : db.members(id).map((m) => m.user);
    const session: Session | null = r ? r.session : row!.session && JSON.parse(row!.session);
    const cur = r || now - row!.updated_at < EVENING ? session : null;
    const cdef = cur && defs[cur.game];
    let started = false;
    // гра без playing() (не розрізняє підготовку й партію) рахується від запуску, як раніше
    try { started = !!cdef && (!cdef.playing || cdef.playing(cur!.state) || !!cdef.result?.(cur!.state)); } catch { /* код гри */ }
    const was = r ? null : resumedOf(id);
    // перемоги цього вечора (головна: цеглинки на плитах людей); вечір, що минув (В18), уже не рахується
    const ev = r ? r.evening : now - row!.updated_at < EVENING ? db.played(id, row!.evening_at).map(played) : [];
    const won = new Map<UserId, GameId[]>();
    for (const m of ev) for (const w of new Set(m.winners)) won.set(w, [...won.get(w) ?? [], m.game]);
    // невантажена кімната в межах запасу після рестарту: корона там, де її бачитиме перший, хто зайде (hostOf, kept)
    const kept = row?.host ?? row?.owner;
    const crown = r ? hostOf(r, now) : now - bootAt < hostGrace && kept && ids.includes(kept) ? kept : row!.owner;
    return {
      id, code: r ? r.code : row!.code, owner: r ? r.ownerId : row!.owner,
      full: ids.length >= MAX_MEMBERS,
      // гра «йде» лише від старту партії: підготовка є в кімнаті завжди й на вході та в розгортці посилання не рахується
      game: started ? cur!.game : null,
      // обрана гра для прогріву чанка ще в HTML і до першого room.state
      pick: cur?.game ?? (r ? r.pick : isGame(row!.pick) ? row!.pick : GAME_IDS[0]),
      // від старту партії (matchStartedAt), а не сесії: підготовка в кімнаті може стояти годинами. Сесія старої збірки без
      // відомого старту партії лишає початок сесії
      startedAt: started ? (cur!.startUnknown ? cur!.startedAt : cur!.matchStartedAt ?? cur!.startedAt) : null,
      members: [...names(ids).entries()].map(([u, p]) => ({
        id: u, name: p.name, avatar: p.avatar, online: r ? shown(r, u, now) : was!.has(u), host: crown === u, wins: won.get(u)?.length ?? 0, won: won.get(u) ?? [],
      })),
      /** Партії цього вечора: лише для серверних підсумків (чемпіон гри на головній), у мережу не йде. */
      evening: ev,
    };
  }

  /** Вихід з головної (POST /api/rooms/:code/leave): те саме, що room.leave із сокета, інші вкладки цієї людини закриваються. */
  function leave(id: string, u: UserId) {
    const r = load(id);
    if (!r || !r.members.has(u)) return false;
    if (remove(r, u)) return false;
    closeUser(r, u, CLOSE.KICKED, 'left');
    broadcast(r);
    return true;
  }

  /** Керування з головної (POST /api/rooms/:id/{crown,kick}): ті самі правила handle(), що й із сокета, лише без сокета того,
   *  хто керує. Відмова кодом handle(); після вдалого прибирання сокети прибраного закриваються, як із кімнати. */
  function manage(id: string, by: UserId, m: { t: 'room.crown' | 'room.kick'; user: UserId } | { t: 'room.pick'; game: GameId }): string | null {
    const r = load(id);
    if (!r || !r.members.has(by)) return 'NO_ROOM';
    const code = handle(r, by, { ...m, id: 'http' });
    if (code) return code;
    if (m.t === 'room.kick') closeUser(r, m.user, CLOSE.KICKED);
    broadcast(r);
    return null;
  }

  /** «Грати» того, хто керує, з головної: головні решти учасників ідуть за ним у кімнату (лобі обраної гри). */
  function gather(id: string, by: UserId) {
    const r = live.get(id);
    if (r && hostOf(r, clock.now()) === by) for (const c of r.clients) if (c.home && c.user !== by) send(c.ws, { t: 'gather' });
  }

  /** Дружба змінилась з іншого боку: столи цієї людини питають друзів знову (головна дізнається з boot). */
  function befriended(user: UserId) {
    for (const r of live.values()) for (const c of r.clients) if (!c.home && c.user === user) send(c.ws, { t: 'friends' });
  }

  /** Людина ввійшла через Google: акаунтам за тим самим столом (і її власній сторінці кімнати) є що спитати про друзів. */
  function signedIn(user: UserId) {
    for (const r of live.values()) if (r.members.has(user)) for (const c of r.clients) if (!c.home && db.isAccount(c.user)) send(c.ws, { t: 'friends' });
  }

  /** Створення кімнати (POST /api/rooms) годинником кімнат: новий id і вільний код; null, якщо 50 кодів поспіль зайняті. */
  function create(owner: UserId, pick: GameId): { id: string; code: string } | null {
    const now = clock.now();
    for (let i = 0; i < 50; i++) {
      const code = codes(), held = db.roomByCode(code);
      if (held && !expired(held, now)) continue;   // прострочена кімната з цим кодом закривається тут, код знову вільний
      const id = newRoomId();
      if (db.createRoom(id, code, owner, pick, now, now)) return { id, code };
    }
    return null;
  }
  /** Чинна кімната за кодом (ввід 4 цифр): id або null, якщо такої немає чи її строк минув. */
  const find = (code: string) => { const id = db.roomByCode(code); return id && !expired(id) ? id : null; };

  /** Присутність (council fable 5.1): хто з ids зараз на зв’язку: room, якщо має живий сокет у будь-якій кімнаті, site, якщо
   *  головна питала boot за останні SITE мс (вона питає кожні 20 с, поки вкладку видно). Єдине місце, де головна й профіль питають
   *  «хто на зв’язку»; окремий канал присутності чи другий процес колись замінить лише цю функцію й visit(). */
  const visits = new Map<UserId, number>();
  const visit = (id: UserId) => { visits.set(id, clock.now()); };
  function present(ids: UserId[]) {
    const want = new Set(ids), out = new Map<UserId, 'room' | 'site'>(), now = clock.now();
    for (const r of live.values()) for (const c of r.clients) if (want.has(c.user)) out.set(c.user, 'room');
    for (const id of want) if (!out.has(id) && now - (visits.get(id) ?? -Infinity) < SITE) out.set(id, 'site');
    return out;
  }

  /** Злиття гостя from з акаунтом to (product-v3 розділ 2, home-final PR 2): одна людина, тож у кожній живій кімнаті from стає to
   *  у стані сесії, пам’яті, вечорі, членстві, короні й сокетах (сокети from далі отримують проєкцію того самого місця, вже як to).
   *  Обоє за столом у партії, що йде: дві ролі не злити й не розкрити, тож 'defer', і гість грає далі. Поза партією (підготовка,
   *  підсумки) місце гостя звільняє def.leave, як вихід. Решту (партії між вечорами, невантажені кімнати) переписує db.mergeUser. */
  function merge(from: UserId, to: UserId): 'done' | 'defer' {
    const qf = JSON.stringify(from), qt = JSON.stringify(to);
    // невантажена кімната, де в збереженому стані є й акаунт: у пам’ять, щоб правило нижче бачило її так само, як живу
    for (const { id } of db.userRooms(from)) if (!live.has(id) && (db.room(id)?.session ?? '').includes(qt)) load(id);
    const rooms = [...live.values()].filter((r) => r.members.has(from) || (r.session && JSON.stringify(r.session.state).includes(qf)));
    for (const r of rooms) {
      const s = r.session, def = s && defs[s.game];
      if (!s || !def) continue;
      const st = JSON.stringify(s.state);
      if (!st.includes(qf) || !st.includes(qt)) continue;
      let playing = true;
      try { playing = !!def.playing?.(s.state) && !def.result?.(s.state); } catch { /* код гри: як партія, що йде */ }
      if (playing) return 'defer';
    }
    for (const r of rooms) {
      const s = r.session, def = s && defs[s.game];
      if (s && def?.leave && JSON.stringify(s.state).includes(qt) && JSON.stringify(s.state).includes(qf)) {
        run(r, (d, x, cx) => d.leave!(x, from, cx));
      }
    }
    db.mergeUser(from, to);
    profiles.delete(from);
    profiles.delete(to);   // нік і знак гостя могли перейти до акаунта без профілю
    for (const r of rooms) {
      if (r.session) r.session.state = swapDeep(r.session.state, from, to);
      r.memory = swapDeep(r.memory, from, to) as Memory;
      r.evening = r.evening.map((m) => dedupeOutcome(JSON.parse(swapId(JSON.stringify(m), from, to)) as Played));
      if (r.ownerId === from) r.ownerId = to;
      if (r.host === from) r.host = to;
      const joined = r.members.get(from);
      if (joined !== undefined) {
        r.members.delete(from);
        r.members.set(to, Math.min(joined, r.members.get(to) ?? Infinity));
      }
      for (const set of [r.resumed, r.kicked]) if (set.delete(from)) set.add(to);
      for (const l of r.chat) if (l.by === from) l.by = to;
      const rt = r.rate.get(from);
      if (rt && !r.rate.has(to)) r.rate.set(to, rt);
      r.rate.delete(from);
      unstatus(r, from);
      const away = r.away.get(from);
      r.away.delete(from);
      if (away !== undefined && !r.away.has(to) && !hasSocket(r, to)) r.away.set(to, away);
      // сокет гостя тепер акаунт: welcome з новим me, інакше клієнт кімнати лишився б зі старим id (корона, своє місце в грі)
      const me = profile(to);
      for (const c of r.clients) if (c.user === from) {
        c.user = to; c.sent = '';
        if (c.write) c.write = writer();
        if (me) send(c.ws, { t: 'welcome', me, build, now: clock.now(), acct: true });
        if (!c.home) send(c.ws, statusAll(r));   // новий me: свій статус клієнт відфільтрує й поставить знову
      }
      if (r.chat.some((l) => l.by === to)) for (const c of r.clients) if (c.home !== 'signals') send(c.ws, { t: 'chat.history', lines: r.chat });
      r.stats = new Map(db.stats(r.id).map((x) => [x.user, { wins: x.wins, plays: x.plays }]));
      commit(r);
      broadcast(r);
    }
    signedIn(to);
    log('merged', { rooms: rooms.length });
    return 'done';
  }

  /** Кімната на один вечір (decisions-log 2026-12-03): без жодного сокета й 2 год без руху updated_at (його рухають вхід, дія
   *  і вихід останнього) кімната зникає з пам’яті й БД, код вільний, партії лишаються. Невантажені після рестарту теж: stop()
   *  записав updated_at кімнатам з людьми. Під час запасу тихого рестарту нічого не видаляє: люди саме перепідключаються. */
  function sweep() {
    const now = clock.now();
    if (stopped || now < bootAt + resume) return [];
    const busy = [...live].filter(([, r]) => r.clients.size || now - r.updatedAt < EXPIRE).map(([id]) => id);
    const gone = db.expire(now - EXPIRE, busy);
    for (const id of gone) live.delete(id);
    // Профілі поза кімнатами (історія, гості на головній) не ростуть з кожним тижнем.
    const keep = new Set<UserId>();
    for (const r of live.values()) for (const id of r.members.keys()) keep.add(id);
    for (const id of profiles.keys()) if (!keep.has(id)) profiles.delete(id);
    if (gone.length) log('rooms_expired', { rooms: gone.length });
    return gone;
  }

  // Heartbeat: hb кожні 25 с, сокет без вхідних 60 с отримує terminate. Раз на хвилину кімнати, що відслужили вечір.
  const timers = [
    setInterval(() => {
      const now = clock.now();
      for (const r of live.values()) for (const c of r.clients) {
        if (now - c.seen > IDLE) c.ws.terminate();
        else send(c.ws, { t: 'hb', now });
      }
    }, HB),
    setInterval(() => {
      try { sweep(); } catch { log('sweep_error'); }
      const now = clock.now();
      for (const [id, at] of visits) if (now - at >= SITE) visits.delete(id);
    }, 60_000),
    // хтось на зв’язку, але 6 год без жодної дії (heartbeat updated_at не рухає): без цього падіння процесу без stop()
    // після рестарту почало б новий вечір (В18) і стерло історію
    setInterval(() => {
      const now = clock.now();
      for (const r of live.values()) if (r.clients.size && now - r.updatedAt >= touchEvery) {
        try { touch(r, now); } catch { log('touch_error'); }
      }
    }, Math.min(touchEvery, 60_000)),
  ];
  // hostId міняє лише broadcast: коли запас після рестарту мине, корона переходить без чекання на наступну подію
  clock.after(hostGrace + 50, () => live.forEach(broadcast));
  // запас тихого рестарту минув: хто так і не перепідключився, зникає зі складу без чекання на наступну подію, і гра йде без нього
  clock.after(resume + 50, () => {
    atBoot.clear();
    for (const r of live.values()) try { for (const u of r.resumed) lapse(r, u); broadcast(r); } catch { log('lapse_error'); }
  });

  /** SIGTERM і тести: bye і 1012 кожному сокету (клієнт перепідключається кожні 500 мс), далі БД закриває main.
   *  Перед bye кожна жива кімната запам’ятовує, хто онлайн: наступний процес тримає їх онлайн на час перепідключення. */
  function stop() {
    if (stopped) return;
    const now = clock.now();
    // присутність для тихого рестарту і updated_at кімнат з людьми однією транзакцією: close-обробник після stopped уже нічого
    // не пише, а кімната, де були люди, мусить пережити рестарт тим самим вечором (В18)
    db.tx(() => {
      for (const r of live.values()) {
        db.setOnline(JSON.stringify({ at: now, ids: byJoined(r).filter((u) => shown(r, u, now)) }), r.id);
        if (r.clients.size) touch(r, now);
      }
    });
    stopped = true;
    timers.forEach(clearInterval);
    for (const r of live.values()) for (const c of r.clients) {
      send(c.ws, { t: 'bye', reason: 'restart' });
      c.ws.close(1012);
    }
  }

  return { connect, profile, profileChanged, peek, leave, manage, gather, befriended, signedIn, create, find, present, visit, merge, stop, sweep, live };
}
