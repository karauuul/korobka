// Сокет кімнати (spec v2 2.9, 4.2; v1 3.4, 3.5): /ws?room=CODE, welcome, room.state, ack, hb, bye,
// send() з id і обіцянкою ack, перепідключення з backoff, watchdog, visibilitychange, online, pageshow, перевірка build.
import type { View as CnView } from '../games/codenames/types.ts';
import { rebase } from '../shared/attention.ts';
import { CLOSE, type ClientMsg, type RoomView, type ServerMsg, type UserId } from '../shared/protocol.ts';
import { arrivals } from './presence.ts';
import { get, set, type Last, type State } from './store.ts';

declare const __BUILD__: string;

export type Ack = { ok: true } | { ok: false; code: string };
type Out = Exclude<ClientMsg, { t: 'hb' }>;
type NoId<T> = T extends unknown ? Omit<T, 'id'> : never;

const BACKOFF = [300, 1000, 2000, 4000];
const RESTART = 500;          // 1012: сервер перезапускається
const WATCHDOG = 60_000;      // без жодного повідомлення: half-open після сну телефона
const STALE = 30_000;         // повернення у вкладку з таким мовчанням перепідключає одразу
const OFFLINE_AFTER = 1500;   // рядок зв’язку
const RESTART_AFTER = 10_000; // після bye: заміна контейнера займає 2–3 с, тривога лише якщо сервер не повернувся
const ACK_TIMEOUT = 5000;
const LIMIT_RETRY = 60_000;   // 4430: вікно ліміту кодів сервера
const FINAL: number[] = [CLOSE.NO_PROFILE, CLOSE.KICKED, CLOSE.NO_ROOM, CLOSE.BAD_MSG, CLOSE.FULL, CLOSE.FLOOD];

let ws: WebSocket | null = null;
let tries = 0, seq = 0, heard = 0, stopped = true, stale = false, first = true;
let fresh = false;   // welcome нового сокета: його перший знімок «твій хід» не сигналить
let retry: ReturnType<typeof setTimeout> | undefined, dog: ReturnType<typeof setTimeout> | undefined, dark: ReturnType<typeof setTimeout> | undefined;
let calm: ReturnType<typeof setTimeout> | undefined;
const pending = new Map<string, { done: (a: Ack) => void; timer: ReturnType<typeof setTimeout> }>();
const afterRev: { rev: number; done: (a: Ack) => void }[] = [];

/** Відкриває сокет; старий закривається без обробників, тож запізнілий знімок «зомбі» не перетре свіжий. */
export function connect() {
  stopped = false;
  clearTimeout(retry);
  drop();
  first = true;   // перший знімок нового сокета без руху: хто прийшов, поки зв’язку не було, просто вже сидить
  const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${get().code}`);
  ws = s;
  heard = Date.now();
  watch();
  soonOffline();
  s.onopen = () => { tries = 0; };
  s.onmessage = (e) => { if (ws === s) onMessage(JSON.parse(String(e.data)) as ServerMsg); };
  s.onclose = (e) => { if (ws === s) onClose(e.code); };
}

function drop() {
  if (ws) {
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    ws = null;
  }
  for (const [id, p] of pending) { clearTimeout(p.timer); p.done({ ok: false, code: 'OFFLINE' }); pending.delete(id); }
  for (const w of afterRev.splice(0)) w.done({ ok: true });
}

/** Рядок «Немає зв’язку» і запечатані кнопки лише після 1.5 с без знімка, щоб швидкий reconnect не блимав;
 *  під час рестарту (bye) лише після 10 с, а доти тиха іскра. */
function soonOffline() {
  if (dark === undefined && !get().offline) {
    dark = setTimeout(() => { dark = undefined; set({ offline: true, restarting: false }); }, get().restarting ? RESTART_AFTER : OFFLINE_AFTER);
  }
}
function backOnline() {
  clearTimeout(dark);
  dark = undefined;
  if (get().restarting) set({ restarting: false });
}

function watch() {
  clearTimeout(dog);
  dog = setTimeout(connect, WATCHDOG);
}

function onMessage(m: ServerMsg) {
  heard = Date.now();
  watch();
  switch (m.t) {
    case 'welcome':
      stale = m.build !== __BUILD__;
      fresh = true;
      set({ me: m.me, limited: false });
      break;
    case 'room.state': {
      if (fresh) rebase();
      fresh = false;
      backOnline();
      // хто прийшов, тримається 1.5 с: наступний знімок (зміна профілю, вибір гри) не обриває рух посередині,
      // а після паузи «← Кімната» поверх сесії не повторює його
      const came = first ? [] : arrivals(get().room, m.room), renew = first || came.length > 0;
      if (renew) clearTimeout(calm);
      if (came.length) calm = setTimeout(() => set({ arrived: [] }), 1500);
      const arrived = first ? [] : [...get().arrived.filter((id) => !came.includes(id)), ...came];   // останній у кінці: його колір на плитці
      first = false;
      set({ ...track(get().room, m.room), room: m.room, offline: false, ...(renew ? { arrived } : {}) });
      for (let i = afterRev.length - 1; i >= 0; i--) if (m.room.rev >= afterRev[i].rev) afterRev.splice(i, 1)[0].done({ ok: true });
      maybeReload();
      break;
    }
    case 'ack': {
      const p = pending.get(m.id);
      if (!p) break;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (!m.ok) p.done({ ok: false, code: m.code });
      // Кнопка відпускає очікування, коли знімок уже має rev дії (v1 3.4): ack приходить раніше за room.state
      else if ((get().room?.rev ?? -1) >= m.rev) p.done({ ok: true });
      else afterRev.push({ rev: m.rev, done: p.done });
      break;
    }
    case 'hb':
      ws?.send(JSON.stringify({ t: 'hb' } satisfies ClientMsg));   // сервер рве сокет без вхідних 60 с
      break;
    case 'bye':
      clearTimeout(dark);   // таймер 1.5 с від можливого попереднього обриву поступається запасу рестарту
      dark = undefined;
      set({ restarting: true });
      // дедлайн 10 с і перепідключення не чекають close: без нього (напіввідкрите з’єднання) інакше лише watchdog за 60 с.
      // Звичайно далі 1012, і onClose ставить ту саму спробу за 500 мс замість цієї
      soonOffline();
      clearTimeout(retry);
      retry = setTimeout(connect, RESTART);
      break;
  }
}

function onClose(code: number) {
  ws = null;
  drop();
  if (code === CLOSE.LIMIT) {   // ліміт кодів до welcome: не ламаний клієнт, а чужий перебір з тієї самої IP
    backOnline();
    set({ limited: true });
    clearTimeout(retry);
    clearTimeout(dog);   // інакше watchdog (теж 60 с) відкрив би другий сокет поруч зі спробою
    retry = setTimeout(connect, LIMIT_RETRY);
    return;
  }
  if (FINAL.includes(code)) {
    stopped = true;
    clearTimeout(dog);
    backOnline();
    if (code === CLOSE.KICKED) return void location.assign('/');
    if (code === CLOSE.NO_ROOM) return void location.replace(`/?gone=${get().code}`);
    // посадку теж скасовує; кешована кімната йде разом із профілем, інакше крок профілю тримав би увагу сесії й Wake Lock
    if (code === CLOSE.NO_PROFILE) return set({ me: null, room: null, peek: null, arrived: [], landing: false, offline: false });
    if (code === CLOSE.FULL) return set({ full: true });
    return set({ offline: true });   // 4400, 4429: клієнт зламаний, не перепідключаємось (v1 3.4)
  }
  soonOffline();
  clearTimeout(retry);
  // без мережі спроби лише сиплють помилками в консоль: повертає слухач online (і watchdog, якщо події не буде)
  if (navigator.onLine === false) return;
  // поки сервер піднімається, сокет закривається 1006, а не 1012: кожні 500 мс, щоб повернутися за пів секунди, а не за backoff
  retry = setTimeout(connect, code === 1012 || get().restarting ? RESTART : (BACKOFF[tries++] ?? 5000 + Math.random() * 1000));
}

/** Повідомлення з id; обіцянка ack. Без сокета одразу OFFLINE, без відповіді 5 с TIMEOUT. Після обриву не перевідправляємо. */
export function send(m: NoId<Out>): Promise<Ack> {
  if (ws?.readyState !== WebSocket.OPEN) return Promise.resolve({ ok: false, code: 'OFFLINE' });
  const id = String(++seq);
  ws.send(JSON.stringify({ ...m, id }));
  return new Promise((done) => {
    const timer = setTimeout(() => { pending.delete(id); done({ ok: false, code: 'TIMEOUT' }); }, ACK_TIMEOUT);
    pending.set(id, { done, timer });
  });
}

// ---------- остання гра і +N перемог (02-room-after) ----------
const LAST = () => `kb_last_${get().code}`;
let base: Map<UserId, { wins: number; plays: number }> | null = null;   // перемоги на старті сесії

export function storedLast(code: string): Last | null {
  try { return JSON.parse(localStorage.getItem(`kb_last_${code}`) ?? 'null') as Last | null; } catch { return null; }
}

/** Різниця між знімками: нова сесія запам’ятовує перемоги, кінець сесії дає «Остання гра» і +N. */
function track(prev: RoomView | null, next: RoomView): Partial<State> {
  const s = next.session, was = prev?.session;
  const snap = () => new Map(next.members.map((m) => [m.id, { wins: m.wins, plays: m.plays }]));
  if (s && s.id !== was?.id) {
    const fresh = !!prev && !was;   // запуск на очах: попередні +N більше не потрібні
    base = snap();
    return fresh ? { delta: {}, peek: null } : { peek: null };
  }
  if (s || !was) return {};
  const out: Partial<State> = { peek: null };
  // Кодові імена: game.end іде з over чи setup, тож останній знімок сесії ще тримає кінець партії. З нього, а не з різниці
  // перемог: вкладка, перезавантажена на підсумках, не має base, а «Остання гра» й +1 мусять бути ті самі, що в усіх
  const v = was.game === 'codenames' ? (was.view as unknown as CnView) : null;
  if (v?.phase === 'over' && v.over) {
    const o = v.over, players = o.players ?? Object.keys(v.seats).filter((p) => v.seats[p]);   // players немає в старих сесіях
    const winners = o.winner ? players.filter((p) => (o.teams?.[p] ?? v.seats[p]?.team) === o.winner) : [];   // teams немає в старих сесіях
    const last: Last = { game: was.game, winners, players: players.length, ...(o.winner ? { team: o.winner, found: v.found, total: v.total } : {}) };
    try { localStorage.setItem(LAST(), JSON.stringify(last)); } catch { /* лише в пам’яті */ }
    base = null;
    return { ...out, last, delta: Object.fromEntries(winners.map((id) => [id, 1])) };
  }
  if (base) {
    const delta: Record<UserId, number> = {};
    let played = 0;
    for (const m of next.members) {
      const b = base.get(m.id) ?? { wins: 0, plays: 0 };
      if (m.plays > b.plays) played++;
      if (m.wins > b.wins) delta[m.id] = m.wins - b.wins;
    }
    if (played) {
      const last: Last = { game: was.game, winners: Object.keys(delta), players: played };
      try { localStorage.setItem(LAST(), JSON.stringify(last)); } catch { /* лише в пам’яті */ }
      Object.assign(out, { last, delta });
    }
  }
  base = null;
  return out;
}

// ---------- версія і повернення у вкладку ----------
/** Нова збірка: перезавантаження лише в кімнаті без сесії або в прихованій вкладці (v1 3.4). */
function maybeReload() {
  if (stale && (get().room?.session === null || document.hidden)) location.reload();
}

function wake() {
  // телефон, що прокинувся, шле visibilitychange, online і pageshow разом: сокет, що вже з’єднується, не рвемо
  if (stopped || ws?.readyState === WebSocket.CONNECTING) return;
  if (ws?.readyState !== WebSocket.OPEN || Date.now() - heard > STALE) connect();
}
addEventListener('online', wake);
// Мережа зникла: сокет, найімовірніше, мертвий, тож одразу на backoff і рядок зв’язку замість 60 с watchdog
addEventListener('offline', () => { if (!stopped) connect(); });
addEventListener('pageshow', (e) => { if (e.persisted) wake(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) maybeReload();
  else wake();
});
