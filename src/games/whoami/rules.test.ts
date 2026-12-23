import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError, type Ctx, type Memory } from '../types.ts';
import { cleanText } from '../../shared/text.ts';
import { DECK } from './decks.ts';
import { limitFor, places, tally, whoami } from './rules.ts';
import { ANSWERS, OWN_RE, type Action, type State, type View } from './types.ts';

const { join, leave, result } = whoami as Required<typeof whoami>;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type G = { s: State; memory: Memory; members: string[]; host: string; rng: () => number; offline: Set<string> };
const ctxOf = (g: G): Ctx => ({
  now: 0, rng: g.rng, hostId: g.host, memory: g.memory,
  members: g.members.map((id) => ({ id, name: id, online: !g.offline.has(id), wins: 0 })),
});
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

function room(n: number, seed = 1): G {
  const g: G = { members: ids(n), host: 'p0', rng: mulberry32(seed), memory: { usedWords: [], seenCards: [] }, offline: new Set(), s: null as unknown as State };
  g.s = whoami.init(g.members, ctxOf(g));
  return JSON.parse(JSON.stringify(g.s)) === null ? g : g;
}

/** Як рушій: zod, act на клоні через JSON, commit лише без відмови. Не GameError = баг. */
function run(g: G, by: string, raw: unknown): string | null {
  const parsed = whoami.action.safeParse(raw);
  if (!parsed.success) return 'BAD_ACTION';
  const draft = JSON.parse(JSON.stringify({ s: g.s, memory: g.memory })) as { s: State; memory: Memory };
  try {
    whoami.act(draft.s, by, parsed.data, { ...ctxOf(g), memory: draft.memory });
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  g.s = draft.s;
  g.memory = draft.memory;
  return null;
}
const ok = (g: G, by: string, a: Action) => assert.equal(run(g, by, a), null);
function no(g: G, by: string, a: unknown, code: string) {
  const before = JSON.stringify(g.s);
  assert.equal(run(g, by, a), code);
  assert.equal(JSON.stringify(g.s), before);
}
const started = (n: number, seed = 1, deck: State['deck'] = 'animals') => {
  const g = room(n, seed);
  ok(g, 'p0', { type: 'deck', deck });
  ok(g, 'p0', { type: 'start' });
  return g;
};
const vote = (g: G, by: string, answer: (typeof ANSWERS)[number]) => ok(g, by, { type: 'vote', q: g.s.q, answer });
const outOf = (g: G) => (g.s as State).last?.out;
/** Відповідь усіх, хто не питає. */
const all = (g: G, answer: (typeof ANSWERS)[number]) => {
  const q = g.s.q;
  for (const p of g.s.seats) if (p !== g.s.asker && g.s.q === q) vote(g, p, answer);
};

test('набори: 150+ у кожному, без дублів після нормалізації, лише дозволені знаки', () => {
  const seen = new Map<string, string>();
  for (const [name, words] of Object.entries(DECK)) {
    assert.ok(words.length >= 150, `${name}: ${words.length}`);
    for (const w of words) {
      assert.equal(cleanText(w), w, `${name}: «${w}» не чистий`);
      assert.ok(OWN_RE.test(w), `${name}: «${w}»`);
      const k = w.toLocaleLowerCase('uk');
      assert.ok(!seen.has(k), `дубль «${w}» у ${name} і ${seen.get(k)}`);
      seen.set(k, name);
    }
  }
});

test('ліміт питань від столу', () => {
  assert.deepEqual([3, 5, 6, 7, 8, 10].map(limitFor), [20, 20, 15, 15, 12, 12]);
});

test('підготовка: перші 10 сідають, решта дивиться; join сідає, поки є місце', () => {
  const g = room(12);
  assert.equal(g.s.seats.length, 10);
  const h = room(2);
  join(h.s, 'x', ctxOf(h));
  assert.deepEqual(h.s.seats, ['p0', 'p1', 'x']);
  join(h.s, 'x', ctxOf(h));
  assert.equal(h.s.seats.length, 3);
});

test('старт: лише той, хто керує, від 3 на зв’язку; картки різні, черга перемішана', () => {
  const g = room(3);
  no(g, 'p1', { type: 'start' }, 'NOT_HOST');
  g.offline.add('p2');
  no(g, 'p0', { type: 'start' }, 'NEED_PLAYERS');
  g.offline.clear();
  ok(g, 'p0', { type: 'start' });
  assert.equal(g.s.phase, 'play');
  assert.equal(g.s.limit, 20);
  assert.equal(g.s.asker, g.s.seats[0]);
  const words = Object.values(g.s.cards).map((c) => c.word);
  assert.equal(new Set(words).size, 3);
  for (const w of words) assert.ok(DECK.world.includes(w));
});

test('view: свого слова не бачу, чужі бачу; глядач бачить усі; після вгадування й на підсумках відкрите', () => {
  const g = started(4);
  const [a] = g.s.seats;
  const v: View = whoami.view(g.s, a);
  assert.equal(v.cards[a].word, null);
  for (const p of g.s.seats.slice(1)) assert.equal(v.cards[p].word, g.s.cards[p].word);
  assert.ok(!JSON.stringify(v).includes(JSON.stringify(g.s.cards[a].word)));
  const spy = whoami.view(g.s, null);
  for (const p of g.s.seats) assert.equal(spy.cards[p].word, g.s.cards[p].word);
  all(g, 'got');
  assert.equal(whoami.view(g.s, a).cards[a].word, g.s.cards[a].word);
  const b = g.s.asker!;
  assert.equal(whoami.view(g.s, b).cards[b].word, null);
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(whoami.view(g.s, b).cards[b].word, g.s.cards[b].word);
});

test('поріг: більшість закриває одразу; нічия дає «спірно» і хід лишається', () => {
  const g = started(5);   // 4 виборці
  const [a, b, c, d, e] = g.s.seats;
  vote(g, b, 'yes');
  vote(g, c, 'yes');
  assert.equal(g.s.last, null, '2 з 4 ще не більшість');
  vote(g, d, 'yes');
  assert.deepEqual(g.s.last, { q: 0, by: a, out: 'yes' });
  assert.equal(g.s.cards[a].asked, 1);
  assert.equal(g.s.asker, a, '«так»: питає знову');
  vote(g, b, 'yes'); vote(g, c, 'yes'); vote(g, d, 'no'); vote(g, e, 'no');
  assert.equal(outOf(g), 'split');
  assert.equal(g.s.cards[a].asked, 1, '«спірно» не рахується');
  assert.equal(g.s.asker, a);
  vote(g, b, 'idk'); vote(g, c, 'idk'); vote(g, d, 'idk');
  assert.equal(outOf(g), 'idk');
  assert.equal(g.s.asker, a);
  vote(g, b, 'no'); vote(g, c, 'no'); vote(g, d, 'no');
  assert.equal(outOf(g), 'no');
  assert.equal(g.s.cards[a].asked, 2);
  assert.equal(g.s.asker, b, '«ні»: хід далі');
});

test('голос: той самий двічі нічого не змінює, старе питання STALE, той, хто питає, не голосує', () => {
  const g = started(4);
  const [a, b] = g.s.seats;
  vote(g, b, 'yes');
  const before = JSON.stringify(g.s);
  vote(g, b, 'yes');
  assert.equal(JSON.stringify(g.s), before);
  no(g, a, { type: 'vote', q: g.s.q, answer: 'yes' }, 'NOT_YOUR_TURN');
  no(g, b, { type: 'vote', q: g.s.q + 1, answer: 'yes' }, 'STALE');
  no(g, 'zzz', { type: 'vote', q: g.s.q, answer: 'yes' }, 'NOT_SEATED');
});

test('три гравці: двоє виборців, обидва потрібні; один на зв’язку вирішує сам', () => {
  const g = started(3);
  const [a, b, c] = g.s.seats;
  vote(g, b, 'yes');
  assert.equal(g.s.last, null);
  vote(g, c, 'no');
  assert.equal(outOf(g), 'split');
  g.offline.add(c);
  vote(g, b, 'no');
  assert.equal(outOf(g), 'no');
  assert.equal(g.s.asker, b);
  void a;
});

test('«Далі»: лише той, хто питає, і лише з голосом', () => {
  const g = started(5);
  const [a, b] = g.s.seats;
  no(g, a, { type: 'next', q: g.s.q }, 'NO_VOTES');
  vote(g, b, 'yes');
  no(g, b, { type: 'next', q: g.s.q }, 'NOT_YOUR_TURN');
  ok(g, a, { type: 'next', q: g.s.q });
  assert.equal(outOf(g), 'yes');
  assert.equal(g.s.cards[a].asked, 1);
});

test('вгадав: картка відкрита, хід далі; ліміт без вгадування: out; здача: gave', () => {
  const g = started(3);
  const [a, b, c] = g.s.seats;
  all(g, 'got');
  assert.equal(g.s.cards[a].status, 'got');
  assert.equal(g.s.asker, b);
  const open = g.s.log.at(-2);
  assert.deepEqual(open, { n: open!.n, kind: 'open', by: a, word: g.s.cards[a].word, status: 'got', asked: 1 });
  for (let i = 0; i < g.s.limit - 1; i++) all(g, 'yes');
  assert.equal(g.s.cards[b].asked, 19);
  all(g, 'yes');
  assert.equal(g.s.cards[b].status, 'out', 'останнє питання з «так» теж out');
  assert.equal(g.s.asker, c, 'a вже вгадав: черга пропускає його');
  ok(g, c, { type: 'giveUp', q: g.s.q });
  assert.equal(g.s.cards[c].status, 'gave');
  assert.equal(g.s.phase, 'over');
  const r = result(g.s)!;
  assert.deepEqual(r.winners, [a]);
  assert.deepEqual(r.placements, [[a], [b, c]]);
});

test('місця: менше питань вище, рівні ділять місце; ніхто не вгадав: без місць і переможців', () => {
  const s = { seats: ['a', 'b', 'c', 'd'], cards: {
    a: { word: '1', by: null, asked: 5, status: 'got' }, b: { word: '2', by: null, asked: 3, status: 'got' },
    c: { word: '3', by: null, asked: 5, status: 'got' }, d: { word: '4', by: null, asked: 9, status: 'out' },
  } } as Pick<State, 'seats' | 'cards'>;
  assert.deepEqual(places(s), [['b'], ['a', 'c'], ['d']]);
  const g = started(3);
  ok(g, 'p0', { type: 'endGame' });
  assert.deepEqual(result(g.s), { players: g.s.seats, winners: [], placements: [] });
});

test('tally: порожньо, лідер, нічия', () => {
  assert.equal(tally({}).top, null);
  assert.equal(tally({ a: 'yes', b: 'yes', c: 'no' }).top, 'yes');
  assert.equal(tally({ a: 'got', b: 'no' }).top, 'split');
});

test('той, хто керує: пропустити хід зі STALE, завершити', () => {
  const g = started(4);
  const [a, b] = g.s.seats;
  no(g, b, { type: 'skip', turn: g.s.turn }, 'NOT_HOST');
  no(g, 'p0', { type: 'skip', turn: g.s.turn + 1 }, 'STALE');
  ok(g, 'p0', { type: 'skip', turn: g.s.turn });
  assert.equal(g.s.asker, b);
  assert.equal(g.s.cards[a].asked, 0);
  no(g, b, { type: 'endGame' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'endGame' });
  assert.equal(g.s.phase, 'over');
});

test('вихід: той, хто питає, передає хід наступному; виборець, що пішов, перераховує поріг; менше двох: кінець', () => {
  const g = started(5);
  const [a, b, c, d] = g.s.seats;
  const q0 = g.s.q;
  vote(g, c, 'got');
  leave(g.s, a, ctxOf(g));
  assert.equal(g.s.asker, b);
  // голос, що ще летів до питання того, хто пішов, не лягає на питання наступного (рев’ю #47)
  assert.deepEqual(g.s.votes, {});
  no(g, d, { type: 'vote', q: q0, answer: 'got' }, 'STALE');
  assert.equal(g.s.cards[a], undefined);
  vote(g, c, 'no');
  g.offline.add(d);
  assert.equal(g.s.last, null);
  leave(g.s, g.s.seats.at(-1)!, ctxOf(g));   // лишились b (питає), c (проголосував), d (не на зв’язку)
  assert.equal(outOf(g), 'no');
  // останній у черзі питає й іде: хід на початок
  const h = started(3);
  all(h, 'no'); all(h, 'no');
  assert.equal(h.s.asker, h.s.seats[2]);
  leave(h.s, h.s.seats[2], ctxOf(h));
  assert.equal(h.s.asker, h.s.seats[0]);
  leave(h.s, h.s.seats[1], ctxOf(h));
  assert.equal(h.s.phase, 'over');
});

test('вихід на підсумках: переможець і його картка лишаються, «Ще раз» їх прибирає', () => {
  const g = started(4);
  const [win, loser] = g.s.seats;
  all(g, 'got');
  ok(g, 'p0', { type: 'endGame' });
  const was = result(g.s), cards = structuredClone(g.s.cards);
  assert.deepEqual(was!.winners, [win]);
  leave(g.s, win, ctxOf(g));
  assert.deepEqual(result(g.s), was);
  assert.deepEqual(g.s.cards, cards);
  g.members = g.members.filter((p) => p !== win);
  g.host = loser;
  ok(g, loser, { type: 'rematch' });
  assert.deepEqual(Object.keys(g.s.cards).sort(), [...g.members].sort());
});

test('прихід посеред гри: сідає в кінець з новою карткою; на підсумках дивиться; повернення дає нову картку', () => {
  const g = started(3);
  const old = g.s.cards.p1.word;
  join(g.s, 'x', ctxOf(g));
  assert.equal(g.s.seats.at(-1), 'x');
  assert.equal(g.s.cards.x.status, 'in');
  leave(g.s, 'p1', ctxOf(g));
  join(g.s, 'p1', ctxOf(g));
  assert.notEqual(g.s.cards.p1.word, old);
  ok(g, 'p0', { type: 'endGame' });
  join(g.s, 'y', ctxOf(g));
  assert.ok(!g.s.seats.includes('y'));
});

test('ще раз: нові картки без повторів у сесії, глядачі на зв’язку сідають; замало людей: лобі', () => {
  const g = started(3);
  const first = Object.values(g.s.cards).map((c) => c.word);
  ok(g, 'p0', { type: 'endGame' });
  g.members.push('x');
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'play');
  assert.equal(g.s.seats.length, 4);
  for (const c of Object.values(g.s.cards)) assert.ok(!first.includes(c.word));
  ok(g, 'p0', { type: 'endGame' });
  g.offline = new Set(['p1', 'p2']);
  ok(g, 'p0', { type: 'rematch' });
  assert.equal(g.s.phase, 'setup');
});

test('свої картки: кожен пише наступному; адресат свого слова не бачить ніколи до відкриття', () => {
  const g = started(4, 3, 'own');
  assert.equal(g.s.phase, 'write');
  const seats = g.s.seats;
  const words: Record<string, string> = {};
  seats.forEach((p, i) => {
    const to = seats[(i + 1) % seats.length];
    const v = whoami.view(g.s, p);
    assert.equal(v.write?.to, to);
    words[to] = `мітка${'абвг'[i]}`;
  });
  no(g, seats[0], { type: 'write', word: '123' }, 'WORD_FORMAT');
  no(g, 'zzz', { type: 'write', word: 'кіт' }, 'NOT_SEATED');
  seats.slice(0, 3).forEach((p, i) => ok(g, p, { type: 'write', word: words[seats[(i + 1) % 4]] }));
  for (const p of seats) {
    const v = JSON.stringify(whoami.view(g.s, p));
    for (const [to, w] of Object.entries(words)) {
      const author = seats[(seats.indexOf(to) + 3) % 4];
      assert.equal(v.includes(w), p === author && w !== words[seats[0]], `${p} бачить «${w}»`);
    }
  }
  assert.equal(whoami.view(g.s, null).cards[seats[1]], undefined, 'глядач слів у написанні не бачить');
  ok(g, seats[3], { type: 'write', word: words[seats[0]] });
  assert.equal(g.s.phase, 'play', 'усі написали: гра сама');
  for (const p of seats) {
    assert.equal(g.s.cards[p].word, words[p]);
    assert.equal(g.s.cards[p].by, seats[(seats.indexOf(p) + 3) % 4]);
    assert.ok(!JSON.stringify(whoami.view(g.s, p)).includes(words[p]));
  }
});

test('свої картки: автор пішов, «почати без них» бере з запасу; прийшлий отримує стандартну', () => {
  const g = started(4, 5, 'own');
  const [a, b, c] = g.s.seats;
  ok(g, a, { type: 'write', word: 'Слово Для Бе' });
  leave(g.s, c, ctxOf(g));          // c писав для d; d отримає з запасу
  join(g.s, 'x', ctxOf(g));
  assert.ok(g.s.cards.x);
  assert.equal(whoami.view(g.s, 'x').cards.x.word, null);
  no(g, g.s.seats.find((p) => p !== 'p0')!, { type: 'go' }, 'NOT_HOST');
  ok(g, 'p0', { type: 'go' });
  assert.equal(g.s.phase, 'play');
  assert.equal(g.s.cards[b].word, 'Слово Для Бе');
  assert.equal(g.s.cards[b].by, a);
  for (const p of g.s.seats) assert.ok(g.s.cards[p].word);
});

/** Унікальні мітки для свого набору: так перевірка входження рядка не дає хибних збігів. */
const MARKS = Array.from({ length: 400 }, (_, i) => `таємн${[...i.toString(7)].map((d) => 'абвгдеж'[Number(d)]).join('')}я`);

const GAMES_N = Number(process.env.WHOAMI_FUZZ ?? 100);
test(`fuzz: ${GAMES_N} випадкових партій закінчуються, стан валідний, своє слово не тече ні в view, ні в лог`, () => {
  let ended = 0, stuck = 0;
  const steps: number[] = [];
  for (let seed = 1; seed <= GAMES_N; seed++) {
    const rng = mulberry32(seed * 7919);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
    const n = 3 + Math.floor(rng() * 8);
    const g = room(n, seed);
    let mark = 0;
    const deck = pick(['world', 'ua', 'animals', 'things', 'own'] as const);
    ok(g, 'p0', { type: 'deck', deck });
    ok(g, 'p0', { type: 'start' });
    let extra = 0;
    for (let step = 0; step < 2000 && g.s.phase !== 'over'; step++) {
      const r = rng();
      const seats = g.s.seats;
      if (r < 0.02 && g.members.length < 14) {
        const id = `j${extra++}`;
        g.members.push(id);
        join(g.s, id, ctxOf(g));
      } else if (r < 0.035 && seats.length) {
        const p = pick(seats.filter((x) => x !== 'p0').length ? seats.filter((x) => x !== 'p0') : seats);
        g.members = g.members.filter((x) => x !== p);
        leave(g.s, p, ctxOf(g));
      } else if (r < 0.05) {
        const p = pick(g.members);
        if (g.offline.has(p)) g.offline.delete(p); else if (p !== 'p0') g.offline.add(p);
      } else if (g.s.phase === 'write') {
        const author = pick(Object.values(g.s.writes).map((w) => w.by));
        if (author && rng() < 0.9) run(g, author, { type: 'write', word: MARKS[mark++ % MARKS.length] });
        else run(g, 'p0', { type: 'go' });
      } else if (g.s.phase === 'play') {
        const voter = pick(seats);
        if (r < 0.06) run(g, 'p0', { type: 'skip', turn: g.s.turn });
        else if (r < 0.07 && g.s.asker) run(g, g.s.asker, { type: 'giveUp', q: g.s.q });
        else if (r < 0.1 && g.s.asker) run(g, g.s.asker, { type: 'next', q: g.s.q });
        else {
          // у кожного питання своя «правда»: більшість голосує за неї, решта навмання, як живий стіл
          const truth = (['yes', 'yes', 'no', 'no', 'no', 'idk', 'got'] as const)[(g.s.q * 2654435761 + seed) % 7 >>> 0];
          run(g, voter, { type: 'vote', q: g.s.q, answer: rng() < 0.8 ? truth : pick(ANSWERS) });
        }
      } else if (g.s.phase === 'setup') {
        run(g, 'p0', { type: 'start' });
        if (g.s.phase === 'setup') g.offline.clear();
      }
      check(g);
    }
    steps.push(g.s.log.filter((e) => e.kind === 'answer').length);
    if (g.s.phase !== 'over') { stuck++; run(g, 'p0', { type: 'endGame' }); }
    if (g.s.phase === 'over') ended++;
    check(g);
    const r = result(g.s);
    if (r) {
      assert.ok(r.winners.every((p) => r.players.includes(p)));
      assert.deepEqual(new Set(r.placements!.flat()), r.placements!.length ? new Set(r.players) : new Set());
    }
  }
  assert.equal(ended, GAMES_N);
  if (GAMES_N) console.log(`fuzz: ${GAMES_N} партій, без кінця за 2000 кроків ${stuck}, питань у партії в середньому ${Math.round(steps.reduce((a, b) => a + b, 0) / GAMES_N)}`);
  assert.ok(stuck < GAMES_N / 20, `партій без кінця: ${stuck}`);
});

function check(g: G) {
  const s = g.s;
  assert.ok(s.seats.length <= 10);
  assert.equal(new Set(s.seats).size, s.seats.length);
  if (s.phase === 'play') {
    assert.ok(s.asker && s.seats.includes(s.asker), 'той, хто питає, за столом');
    assert.equal(s.cards[s.asker].status, 'in');
    for (const p of s.seats) assert.ok(s.cards[p], `картка ${p}`);
    assert.ok(Object.keys(s.votes).every((p) => s.seats.includes(p) && p !== s.asker));
  }
  for (const c of Object.values(s.cards)) assert.ok(c.asked <= s.limit && c.asked >= 0);
  assert.ok(JSON.parse(JSON.stringify(s)));
  // витік: кожен, хто за столом і ще вгадує, не бачить свого слова ніде у view
  for (const p of s.seats) {
    const c = s.cards[p];
    const v = JSON.stringify(whoami.view(s, p));
    if (c && c.status === 'in' && s.phase !== 'over') assert.ok(!v.includes(JSON.stringify(c.word)) && !(c.by && v.includes(c.word)), `${p} бачить своє «${c.word}»`);
    const w = s.writes[p]?.word;
    if (w) assert.ok(!v.includes(w), `${p} бачить своє написане «${w}»`);
  }
}

test('away: той, хто закрив вкладку, не тримає ні питання, ні написання (spec 40, 71, 81)', () => {
  const { away } = whoami as Required<typeof whoami>;
  // питання: двоє з чотирьох виборців сказали «ні», двоє мовчать; один з них закрив вкладку: 2 з 3 це більшість, питання закрито
  const g = started(5, 3);
  const asker = g.s.asker!, [a, b, c] = g.s.seats.filter((p) => p !== asker);
  ok(g, a, { type: 'vote', q: g.s.q, answer: 'no' });
  ok(g, b, { type: 'vote', q: g.s.q, answer: 'no' });
  const q = g.s.q;
  assert.equal(g.s.asker, asker);
  g.offline.add(c);
  away(g.s, c, ctxOf(g));
  assert.equal(g.s.q, q + 1);
  assert.equal(g.s.last?.out, 'no');
  assert.notEqual(g.s.asker, asker, '«ні»: хід далі');
  // написання: усі на зв’язку написали, останній автор зник: партія починається сама
  const w = started(3, 5, 'own');
  assert.equal(w.s.phase, 'write');
  const [x, y, z] = w.s.seats;
  ok(w, x, { type: 'write', word: 'Кіт' });
  ok(w, y, { type: 'write', word: 'Пес' });
  assert.equal(w.s.phase, 'write');
  w.offline.add(z);
  away(w.s, z, ctxOf(w));
  assert.equal(w.s.phase, 'play');
  // повернувся: нічого не ламається, картка з набору тому, кому писав зниклий
  assert.equal(Object.keys(w.s.cards).length, 3);
});
