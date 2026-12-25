// Подорожі на рівні правил (бриф t3/journeys): випадкова гра всіх ігор з виходом, прибиранням, входом посеред партії, обривом
// і поверненням у кожній фазі, а дії приходять як через рушій (клон, GameError лишає стан). Після кожного кроку: view кожного
// учасника й глядача не падає, прихованого не видно, посилання стану не ведуть на того, хто пішов, і гра не застрягла
// (хтось може зробити крок, крім «Завершити»). Детермінований rng: падіння відтворюється з тим самим seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type GameDef, type Memory, type PlayerId } from './types.ts';
import { codenames } from './codenames/rules.ts';
import { makeDetective } from './detective/rules.ts';
import { doodle } from './doodle/rules.ts';
import { masks } from './masks/rules.ts';
import { whoami } from './whoami/rules.ts';
import { witness } from './witness/rules.ts';
import { battleship } from './battleship/rules.ts';
import { seeded, type Rng } from './masks/bots.ts';
import { MASKS } from './masks/types.ts';
import { MIN_DECK } from './detective/types.ts';
import { CATS, DECK, TRAITS } from './witness/types.ts';
import type { State as CnState, View as CnView } from './codenames/types.ts';
import type { State as DcState, View as DcView } from './detective/types.ts';
import type { State as DlState, View as DlView } from './doodle/types.ts';
import type { State as MkState, View as MkView } from './masks/types.ts';
import type { State as WhState, View as WhView } from './whoami/types.ts';
import type { State as WtState, View as WtView } from './witness/types.ts';
import type { State as BsState, View as BsView } from './battleship/types.ts';

type Def = GameDef<unknown, unknown, unknown>;
const CARDS = Array.from({ length: MIN_DECK }, (_, i) => `v1/${String(i + 1).padStart(4, '0')}.webp`);
const detective = makeDetective(() => CARDS);
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const pick = <T,>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];

type World = {
  def: Def; s: unknown; memory: Memory; rng: Rng; now: number;
  members: { id: PlayerId; online: boolean }[];   // за joinedAt, як рушій
  host: PlayerId; next: number; trail: string[];
};
const ctxOf = (w: World, memory = w.memory): Ctx => ({
  now: w.now, rng: w.rng, hostId: w.host, memory,
  members: w.members.map((m) => ({ id: m.id, name: m.id, online: m.online, wins: 0 })),
});
/** Як run() у rooms.ts: клон стану й пам’яті, GameError відкочує. null: прийнято, інакше код. */
// знімок стану рядком: спроби одного кроку розбирають той самий рядок, а не серіалізують стан щоразу
const snaps = new WeakMap<World, { s: unknown; text: string }>();
function snap(w: World) {
  const hit = snaps.get(w);
  if (hit && hit.s === w.s) return hit.text;
  const text = JSON.stringify({ s: w.s, memory: w.memory });
  snaps.set(w, { s: w.s, text });
  return text;
}
function run(w: World, label: string, fn: (s: unknown, cx: Ctx) => void): string | null {
  const draft = JSON.parse(snap(w)) as { s: unknown; memory: Memory };
  try { fn(draft.s, ctxOf(w, draft.memory)); } catch (e) {
    if (e instanceof GameError) return e.message;
    throw new Error(`${label}: ${(e as Error).message}\n${w.trail.slice(-25).join('\n')}`, { cause: e });
  }
  w.s = draft.s;
  w.memory = draft.memory;
  w.trail.push(label);
  return null;
}
const act = (w: World, by: PlayerId, a: unknown) => {
  const parsed = w.def.action.safeParse(a);
  if (!parsed.success) throw new Error(`кандидат не проходить схему: ${JSON.stringify(a)}`);
  return run(w, `${by} ${JSON.stringify(a)}`, (s, cx) => w.def.act(s, by, parsed.data, cx));
};
/** Хто керує: як hostOf без запасу, найдавніший онлайн. */
const rehost = (w: World) => { w.host = w.members.find((m) => m.online)?.id ?? w.members[0]?.id ?? ''; };

// ---------- кандидати дій: що міг би натиснути кожен ----------
type Cands = (w: World, p: PlayerId) => unknown[];
const cnCands: Cands = (w) => {
  const s = w.s as CnState, ids = w.members.map((m) => m.id);
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'toSetup' }, { type: 'shuffle' },
    ...(w.rng() < 0.1 ? [{ type: 'seat', team: 'a', role: 'guesser' }, { type: 'seat', team: 'b', role: 'captain' }, { type: 'seat', team: null }] : [])];
  // пересадки рідко, інакше партія не доходить до кінця; аварійне призначення того, хто підказує, завжди (canMove його бачить)
  for (const x of ids) for (const t of ['a', 'b'] as const) out.push({ type: 'setRole', player: x, team: t, role: 'captain' });
  if (w.rng() < 0.05) for (const x of ids) out.push({ type: 'setRole', player: x, team: pick(['a', 'b'], w.rng), role: 'guesser' });
  const free = s.board.map((t, i) => (t.by === null ? i : -1)).filter((i) => i >= 0);
  const others = s.duo ? [] : free.filter((i) => s.board[i].key === s.team);
  out.push({ type: 'clue', word: `слово${s.turn}`, number: 1, targets: others.slice(0, 1) });
  // удвох: плитки, нейтральні для того, хто ходить, пропускаємо, інакше кандидатів могло б не лишитись
  for (const i of free.filter((i) => !s.duo || !s.duo.tried.a.includes(i) && !s.duo.tried.b.includes(i)).slice(0, 6)) out.push({ type: 'reveal', card: i, turn: s.turn }, { type: 'reveal', card: i, turn: s.turn }, { type: 'mark', card: i });
  out.push({ type: 'endTurn', turn: s.turn });
  return out;
};
const whCands: Cands = (w) => {
  const s = w.s as WhState;
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'go' }, { type: 'write', word: 'Кіт' }, { type: 'deck', deck: pick(['world', 'own'], w.rng) },
    { type: 'next', q: s.q }, { type: 'giveUp', q: s.q }, { type: 'skip', turn: s.turn }];
  for (const answer of ['yes', 'no', 'idk', 'got'] as const) out.push({ type: 'vote', q: s.q, answer });
  return out;
};
const dcCands: Cands = (w, p) => {
  const s = w.s as DcState;
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'toSetup' }, { type: 'seat', on: true }, { type: 'length', value: 'short' },
    { type: 'toVote' }, { type: 'speak', index: 1 }, { type: 'skip' }, { type: 'voidRound' }];
  const hand = s.hands[p] ?? [];
  if (hand.length) out.push({ type: 'chooseWord', card: hand[0], word: 'Тиша' }, { type: 'playCard', card: hand[0], turn: s.turn });
  for (const x of s.seats) out.push({ type: 'vote', target: x, turn: s.turn });
  return out;
};
const mkCands: Cands = (w, p) => {
  const s = w.s as MkState;
  const spots = [...s.seats, ...s.chairs].filter((x) => x !== p);
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'toSetup' }, { type: 'seat', sit: true }, { type: 'ready' },
    { type: 'peek', turn: s.turn }, { type: 'swap', turn: s.turn, did: 1 }, { type: 'answer', turn: s.turn, contest: w.rng() < 0.5 },
    { type: 'skip', turn: s.turn }, { type: 'claim', turn: s.turn, mask: pick(s.masks.length ? s.masks : MASKS, w.rng) }];
  // час: показ і вікно заперечення закриває будь-хто після дедлайну
  out.push({ type: 'flip', turn: s.turn }, { type: 'close', turn: s.turn });
  for (const x of spots.slice(0, 3)) out.push({ type: 'under', turn: s.turn, target: x }, { type: 'power', turn: s.turn, target: x, guess: pick(s.masks.length ? s.masks : MASKS, w.rng) });
  return out;
};
const dlCands: Cands = (w, p) => {
  const s = w.s as DlState, turn = s.turn, kind = (doodle.view(s, p) as DlView).task?.kind;
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'time', turn }, { type: 'next', turn }, { type: 'edit', turn }, { type: 'heart', c: s.at.c, n: Math.floor(w.rng() * Math.max(1, s.at.n)) }];
  if (kind) out.push({ type: 'submit', turn, v: kind === 'ink' ? '01AAAABBBB' : `фраза ${p}` });
  if (w.rng() < 0.05) out.push({ type: 'go', turn });
  return out;
};
const wtCands: Cands = (w, p) => {
  const s = w.s as WtState, turns = s.turns, rack = s.racks[p];
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'skip', turns }];
  for (const to of s.seats.slice(0, 3)) out.push({ type: 'ask', turns, to, is: pick(TRAITS, w.rng), cat: pick([null, ...CATS], w.rng) });
  // часом правильно, інакше партія не кінчається, часом навмання
  if (w.rng() < 0.3) out.push({ type: 'name', turns, cards: w.rng() < 0.4 && rack ? rack : CATS.map((c) => pick(DECK.filter((d) => d.cat === c), w.rng).id) });
  return out;
};
const bsCands: Cands = (w) => {
  const s = w.s as BsState;
  const out: unknown[] = [{ type: 'start' }, { type: 'rematch' }, { type: 'shuffle' }, { type: 'ready', on: true }, { type: 'skip', turns: s.turns },
    { type: 'team', team: pick(['a', 'b'], w.rng) }, { type: 'mix' }];
  const target = s.turn === 'a' ? 'b' : 'a';
  for (let k = 0; k < 4; k++) out.push({ type: 'fire', n: s.n, cell: Math.floor(w.rng() * 100) });
  // часом цілимо в палубу, інакше партія не доходить до кінця за 300 кроків
  const deck = s.fleets[target]?.flat().find((i) => !s.shots[target].includes(i));
  if (deck !== undefined) out.push({ type: 'fire', n: s.n, cell: deck });
  return out;
};
/** Аварійні дії того, хто керує: вони теж рух, а не застрягання. Завершення партії не рахується. */
const END = new Set(['endGame']);

// ---------- інваріанти ----------
type Check = (w: World) => void;
const ids = (w: World) => w.members.map((m) => m.id);
const cnCheck: Check = (w) => {
  const s = w.s as CnState;
  for (const p of Object.keys(s.seats)) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  for (const v of [...ids(w), null]) {
    const view = codenames.view(s, v) as CnView;
    const me = v === null ? null : s.seats[v];
    if (s.duo && s.phase !== 'over') {
      assert.equal(view.duo!.keys, null);
      assert.deepEqual(view.board.map((t) => t.key), s.board.map((t, i) => (t.by !== null ? t.key : me ? s.duo!.keys[me.team][i] : null)), `ключ партнера видно ${v}`);
    }
    if (s.phase !== 'over' && me?.role !== 'captain') for (const [i, t] of view.board.entries()) if (s.board[i].by === null) assert.equal(t.key, null, `ключ видно ${v}`);
  }
};
const whCheck: Check = (w) => {
  const s = w.s as WhState;
  for (const p of s.seats) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  if (s.phase === 'play') assert.ok(s.asker === null || s.seats.includes(s.asker), 'питає той, кого немає');
  if (s.phase === 'play') assert.ok(s.asker !== null, 'гра без того, хто питає');
  for (const v of [...ids(w), null]) {
    const view = whoami.view(s, v) as WhView;
    if (v && s.seats.includes(v) && s.cards[v]?.status === 'in' && s.phase !== 'over') assert.equal(view.cards[v].word, null, `своя картка видна ${v}`);
  }
};
const dcCheck: Check = (w) => {
  const s = w.s as DcState;
  for (const p of s.seats) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  if (s.r && s.phase !== 'over') {
    assert.ok(s.seats.includes(s.r.ap), `веде той, кого немає ${s.r.ap}`);
    for (const q of s.r.queue) assert.ok(s.seats.includes(q), `у черзі той, кого немає ${q}`);
    for (const q of s.r.voters) assert.ok(s.seats.includes(q), `голосує той, кого немає ${q}`);
    if (s.r.conspirator) assert.ok(s.seats.includes(s.r.conspirator), 'змовник пішов, а раунд іде');
    for (const t of Object.values(s.r.votes)) if (t !== null) assert.ok(s.seats.includes(t), `голос за того, кого немає ${t}`);
  }
  for (const v of [...ids(w), null]) {
    const view = detective.view(s, v) as DcView;
    if (s.r?.conspirator === v && (s.phase === 'word' || s.phase === 'play')) assert.equal(view.word, null, 'змовник бачить слово');
    if (v !== null && view.hand) assert.deepEqual(view.hand, s.hands[v]);
    if (s.phase !== 'over' && v !== null) for (const k of Object.keys(view.scores)) assert.equal(k, v, 'чужий рахунок до кінця');
  }
};
const mkCheck: Check = (w) => {
  const s = w.s as MkState;
  for (const p of s.seats) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  const play = ['show', 'turn', 'under', 'claim', 'power'].includes(s.phase);
  if (play && s.phase !== 'show') assert.ok(s.active >= 0 && s.active < s.seats.length, `active ${s.active} поза столом ${s.seats.length}`);
  if (s.under) assert.ok(s.seats.includes(s.under.by), 'під столом той, кого немає');
  if (s.claim && s.phase === 'claim') assert.ok(s.seats.includes(s.claim.by), 'оголосив той, кого немає');
  if (s.power && s.phase === 'power') assert.ok(s.seats.includes(s.power.owner), 'сила в того, кого немає');
  if (play) assert.equal(Object.keys(s.at).length, s.seats.length + s.chairs.length, 'маски не на своїх місцях');
  for (const v of [...ids(w), null]) {
    const view = masks.view(s, v) as MkView;
    if (s.phase !== 'show' && s.phase !== 'over') assert.equal(view.faces, null, 'лиця видно посеред ходу');
    if (v !== null && view.mine !== null) assert.equal(view.mine, s.know[v][v], 'mine не з знання');
    if (view.peek) assert.equal(v !== null && s.peeked[v] !== null, true);
  }
};
const dlCheck: Check = (w) => {
  const s = w.s as DlState, n = s.order.length;
  for (const p of s.seats) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  if (s.phase === 'play') for (const p of s.seats) assert.ok(s.order.includes(p), `не в колі: ${p}`);
  if (s.phase !== 'setup') assert.equal(s.chains.length, n, 'ланцюжків не стільки, скільки людей у колі');
  for (const chain of s.chains) chain.forEach((x, i) => assert.equal(x.kind, i % 2 ? 'ink' : 'text', 'два однакові аркуші поспіль'));
  for (const v of [...ids(w), null]) {
    const view = doodle.view(s, v) as DlView;
    if (s.phase !== 'over') assert.equal(view.over, null, 'усі ланцюжки до кінця');
    if (s.phase === 'play') {
      assert.equal(view.show, null);
      const seen = v !== null && s.seats.includes(v) ? s.chains[(s.order.indexOf(v) - s.step + n) % n].at(-1)?.v ?? null : null;
      assert.equal(view.task?.from ?? null, seen, 'видно не свій аркуш');
      if (v !== null) assert.ok(s.chains.every((c) => c.filter((x) => x.by === v).length <= 1), 'двічі в одному ланцюжку');
    }
    if (view.show) assert.equal(view.show.items.length, s.at.n, 'невідкритий аркуш');
  }
};
const wtCheck: Check = (w) => {
  const s = w.s as WtState;
  for (const p of s.seats) assert.ok(ids(w).includes(p), `місце того, кого немає: ${p}`);
  if (s.phase === 'play') assert.ok(s.turn !== null && s.seats.includes(s.turn) && !s.out.includes(s.turn), 'хід того, хто не грає');
  for (const v of [...ids(w), null]) {
    const view = witness.view(s, v) as WtView, mine = v !== null && s.seats.includes(v);
    if (mine && s.phase === 'play' && !s.out.includes(v)) assert.equal(view.racks[v], null, `свої картки видно ${v}`);
    assert.deepEqual(view.alibi, mine ? s.alibi[v] ?? [] : [], `не свої підказки в ${v}`);
    assert.ok(!JSON.stringify(view).includes('selfs'), 'чужі висновки');
  }
};

const bsCheck: Check = (w) => {
  const s = w.s as BsState;
  for (const p of Object.keys(s.teams)) assert.ok(ids(w).includes(p), `у команді той, кого немає: ${p}`);
  for (const v of [...ids(w), null]) {
    const view = battleship.view(s, v) as BsView;
    const me = v === null ? null : s.teams[v] ?? null;
    if (s.phase !== 'over') for (const t of ['a', 'b'] as const) if (t !== me) assert.equal(view.boards[t].ships, null, `чужий флот видно ${v}`);
  }
};

type Game = { name: string; def: Def; min: number; max: number; cands: Cands; check: Check; playing: (s: unknown) => boolean };
const GAMES_: Game[] = [
  { name: 'codenames', def: codenames as Def, min: 4, max: 12, cands: cnCands, check: cnCheck, playing: (s) => ['clue', 'guess'].includes((s as CnState).phase) },
  { name: 'codenames-duo', def: codenames as Def, min: 2, max: 2, cands: cnCands, check: cnCheck, playing: (s) => ['clue', 'guess'].includes((s as CnState).phase) },
  { name: 'whoami', def: whoami as Def, min: 3, max: 10, cands: whCands, check: whCheck, playing: (s) => ['write', 'play'].includes((s as WhState).phase) },
  { name: 'detective', def: detective as Def, min: 4, max: 8, cands: dcCands, check: dcCheck, playing: (s) => ['word', 'play', 'discuss', 'vote'].includes((s as DcState).phase) },
  { name: 'battleship', def: battleship as Def, min: 2, max: 12, cands: bsCands, check: bsCheck, playing: (s) => ['place', 'fire'].includes((s as BsState).phase) },
  { name: 'masks', def: masks as Def, min: 4, max: 8, cands: mkCands, check: mkCheck, playing: (s) => ['show', 'turn', 'under', 'claim', 'power'].includes((s as MkState).phase) },
  { name: 'doodle', def: doodle as Def, min: 3, max: 10, cands: dlCands, check: dlCheck, playing: (s) => ['play', 'show'].includes((s as DlState).phase) },
  { name: 'witness', def: witness as Def, min: 3, max: 6, cands: wtCands, check: wtCheck, playing: (s) => (s as WtState).phase === 'play' },
];

/** Кодові імена вдвох: один із двох не на зв’язку, другий чекає (замінити нікого, вихід лише «Завершити»). */
const awaits = (w: World) => !!(w.s as CnState).duo && w.members.some((m) => !m.online && (w.s as CnState).seats[m.id]);

/** Хтось може зробити крок, що міняє стан, крім завершення (той, хто керує, теж: його аварійні дії і є вихід із завислого ходу). */
function canMove(g: Game, w: World): boolean {
  const later = { ...w, now: w.now + 60_000 }, before = JSON.stringify(w.s);
  snaps.set(later, { s: w.s, text: snap(w) });
  for (const m of w.members) for (const a of g.cands(later, m.id)) {
    if (END.has((a as { type: string }).type)) continue;
    const t = { ...later, trail: [] as string[] };
    if (act(t, m.id, a) === null && JSON.stringify(t.s) !== before) return true;
  }
  return false;
}

function fuzz(g: Game, seed: number, n: number, steps: number) {
  const rng = seeded(seed);
  const members = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, online: true }));
  const w: World = { def: g.def, s: null, memory: { usedWords: [], seenCards: [] }, rng, now: 1_000_000, members, host: 'p0', next: n, trail: [] };
  w.s = copy(g.def.init(members.map((m) => m.id), ctxOf(w)));
  let leaves = 0, joins = 0, matches = 0, played = 0;
  const phases = new Set<string>();
  for (let i = 0; i < steps; i++) {
    w.now += 500 + Math.floor(rng() * 4000);
    const r = rng(), was = g.def.result?.(w.s) ?? null;
    if (r < 0.04 && w.members.length > 1) {
      // вийшов чи прибраний: def.leave, рядок members геть
      const p = pick(w.members, rng).id;
      run(w, `leave ${p}`, (s, cx) => g.def.leave?.(s, p, cx));
      w.members = w.members.filter((m) => m.id !== p);
      rehost(w);
      leaves++;
    } else if (r < 0.07 && w.members.length < g.max + 2) {
      // новенький або той самий, що повернувся з іншим id (у рушії вхід завжди новим рядком)
      const p = `p${w.next++}`;
      w.members.push({ id: p, online: true });
      run(w, `join ${p}`, (s, cx) => g.def.join?.(s, p, cx));
      joins++;
    } else if (r < 0.09) {
      // обрив за межею grace і повернення (join того, хто вже був, як connect у рушії)
      const m = pick(w.members, rng);
      m.online = !m.online;
      rehost(w);
      if (m.online) run(w, `back ${m.id}`, (s, cx) => g.def.join?.(s, m.id, cx));
      else run(w, `away ${m.id}`, (s, cx) => g.def.away?.(s, m.id, cx));   // кінець grace у рушії
    } else {
      // переважно дії тих, від кого чогось чекають: перебираємо всіх, перший прийнятий кандидат у випадковому порядку
      const order = [...w.members].sort(() => rng() - 0.5);
      for (const m of order) {
        if (!m.online) continue;
        const cands = g.cands(w, m.id).filter((a) => !END.has((a as { type: string }).type) || rng() < 0.01).sort(() => rng() - 0.5);
        let done = false;
        for (const a of cands) if (act(w, m.id, a) === null) { done = true; break; }
        if (done) break;
      }
    }
    if (g.playing(w.s)) played++;
    phases.add((w.s as { phase: string }).phase);
    if (!was && g.def.result?.(w.s)) matches++;
    g.check(w);
    // застрягання шукаємо, лише коли хтось є на зв’язку
    // у підготовці людей може просто бракувати: застрягання шукаємо в партії
    if (i % 4 === 0 && g.playing(w.s) && w.members.some((m) => m.online) && !awaits(w) && !canMove(g, w)) assert.fail(`${g.name} seed ${seed}: застрягла у ${JSON.stringify((w.s as { phase: string }).phase)}\n${w.trail.slice(-20).join('\n')}`);
  }
  return { leaves, joins, matches, played, phases };
}

for (const g of GAMES_) {
  test(`подорожі правил: ${g.name}, мінімум і максимум гравців, вихід і вхід у кожній фазі`, () => {
    let matches = 0, played = 0;
    const phases = new Set<string>();
    for (let seed = 1; seed <= (g.name === 'codenames' ? 4 : 8); seed++) {
      const n = seed % 2 ? g.min : g.max;
      const r = fuzz(g, seed * 7919 + g.name.length, n, 300);
      r.phases.forEach((x) => phases.add(x));
      matches += r.matches;
      played += r.played;
    }
    assert.ok(matches > 0, 'жодна партія не дійшла до підсумків');
    assert.ok(played > 0, 'жодна партія не почалась');
    if (process.env.FUZZ_LOG) console.log(g.name, { matches, played, phases: [...phases] });
  });
}
