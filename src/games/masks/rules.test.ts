// Бал масок: сценарії правил і прихована інформація (docs/spec-masks.md 5, 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameError } from '../types.ts';
import { ctxOf, seeded } from './bots.ts';
import { masks } from './rules.ts';
import { CLAIM_MS, GOAL, SHOW_MS, START, type Action, type Mask, type State } from './types.ts';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
let now = 1_000_000;
const cx = (s: State, host = 'a') => ctxOf([...new Set([...s.seats, ...IDS])], seeded(7), now, host);
const act = (s: State, by: string, a: Action) => masks.act(s, by, a, cx(s));
const code = (f: () => void) => {
  try { f(); } catch (e) { if (e instanceof GameError) return e.message; throw e; }
  return null;
};
const v = (s: State, p: string | null) => masks.view(s, p);
const J = (x: unknown) => JSON.stringify(x);

/** Партія на n гравців після показу: стіл у порядку IDS (без перемішування), маски задані. */
function table(n: number, deal?: Mask[]): State {
  const ids = IDS.slice(0, n);
  const s = masks.init(ids, ctxOf(ids, seeded(1), now));
  act(s, 'a', { type: 'start' });
  s.seats = [...ids];
  if (deal) {
    const spots = [...s.seats, ...s.chairs];
    s.masks = [...new Set(deal)];
    s.at = Object.fromEntries(spots.map((x, i) => [x, deal[i]]));
    s.know = Object.fromEntries(s.seats.map((p) => [p, { ...s.at }]));
    s.coins = Object.fromEntries(s.seats.map((p) => [p, START]));
    s.bank = START * n;
  }
  for (const p of s.seats) act(s, p, { type: 'ready' });
  return s;
}
/** Перше коло: кожен підглядає свою маску (знання не губляться). */
function openRound(s: State) {
  for (let i = 0; i < s.seats.length; i++) act(s, s.seats[s.active], { type: 'peek', turn: s.turn });
}
const DEAL6: Mask[] = ['lion', 'sun', 'cat', 'raven', 'fox', 'owl'];

test('показ: кожен бачить усі маски; «Готово» від усіх перевертає; flip лише після дедлайну', () => {
  const s = masks.init(['a', 'b', 'c', 'd'], ctxOf(['a', 'b', 'c', 'd'], seeded(3), now));
  assert.equal(code(() => act(s, 'a', { type: 'start' })), null);
  assert.equal(s.phase, 'show');
  assert.equal(s.chairs.length, 2);
  assert.equal(s.masks.length, 6);
  assert.ok(s.masks.includes('lion') && s.masks.includes('cat'));
  for (const p of [...s.seats, null]) assert.deepEqual(v(s, p).faces, s.at);
  assert.equal(code(() => act(s, 'b', { type: 'flip', turn: s.turn })), 'TOO_EARLY');
  now += SHOW_MS;
  act(s, 'b', { type: 'flip', turn: s.turn });
  assert.equal(s.phase, 'turn');
  assert.equal(v(s, 'a').faces, null);
  assert.equal(v(s, null).faces, null);
  // після показу кожен знає свою маску, чужих у view немає
  for (const p of s.seats) assert.equal(v(s, p).mine, s.at[p]);
  assert.equal(v(s, null).mine, null);
});

test('лобі: сісти, встати, повний стіл, причина старту, північ', () => {
  const s = masks.init(['a', 'b', 'c'], ctxOf(['a', 'b', 'c'], seeded(1), now));
  assert.deepEqual(v(s, 'a').startBlockers, ['NEED_PLAYERS']);
  assert.equal(code(() => act(s, 'a', { type: 'start' })), 'NEED_PLAYERS');
  act(s, 'd', { type: 'seat', sit: true });
  assert.deepEqual(v(s, 'a').startBlockers, []);
  act(s, 'b', { type: 'seat', sit: false });
  assert.deepEqual(s.seats, ['a', 'c', 'd']);
  assert.equal(code(() => act(s, 'b', { type: 'clock', start: 22 })), 'NOT_HOST');
  act(s, 'a', { type: 'clock', start: 22 });
  act(s, 'a', { type: 'place', player: 'b', sit: true });
  for (const p of ['e', 'f', 'g', 'h']) masks.act(s, p, { type: 'seat', sit: true }, ctxOf([...s.seats, 'e', 'f', 'g', 'h', 'i'], seeded(1), now));
  assert.equal(s.seats.length, 8);
  assert.equal(code(() => masks.act(s, 'z', { type: 'seat', sit: true }, ctxOf([...s.seats, 'z'], seeded(1), now))), 'TABLE_FULL');
  masks.act(s, 'a', { type: 'start' }, ctxOf(s.seats, seeded(1), now));
  assert.equal(s.limit, 24);   // 22:00 на 8: 3 кола
  assert.equal(s.chairs.length, 0);
  // перша половина столу від першого ходу з дукатом більше
  assert.deepEqual(s.seats.map((p) => s.coins[p]), [7, 7, 7, 7, 6, 6, 6, 6]);
});

test('перше коло лише обмін і підглядання; хід по колу; STALE і чужий хід', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  assert.equal(code(() => act(s, 'a', { type: 'claim', turn: s.turn, mask: 'lion' })), 'FIRST_ROUND');
  assert.equal(code(() => act(s, 'b', { type: 'peek', turn: s.turn })), 'NOT_YOUR_TURN');
  const t = s.turn;
  act(s, 'a', { type: 'peek', turn: t });
  assert.equal(code(() => act(s, 'b', { type: 'peek', turn: t })), 'STALE');
  assert.equal(v(s, null).active, 'b');
  assert.equal(code(() => act(s, 'b', { type: 'under', turn: s.turn, target: 'b' })), 'BAD_TARGET');
  act(s, 'b', { type: 'under', turn: s.turn, target: '#0' });
  act(s, 'b', { type: 'swap', turn: s.turn, did: 1 });
  assert.equal(s.at.b, 'fox');
  assert.equal(v(s, 'b').mine, 'fox');   // b знав маску стільця з показу
  act(s, 'c', { type: 'peek', turn: s.turn });
  act(s, 'd', { type: 'peek', turn: s.turn });
  assert.equal(v(s, 'a').firstRound, false);
  assert.equal(code(() => act(s, 'a', { type: 'claim', turn: s.turn, mask: 'moth' })), 'BAD_MASK');
});

test('обмін під столом: для всіх, крім того, хто міняв, view байт-у-байт однаковий у обох гілках', () => {
  for (let seed = 0; seed < 40; seed++) {
    const s = table(5, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
    openRound(s);
    const r = seeded(seed);
    // кілька ходів, щоб знання розійшлися
    for (let k = 0; k < 3; k++) {
      const p = s.seats[s.active];
      act(s, p, { type: 'under', turn: s.turn, target: [...s.seats, ...s.chairs].filter((x) => x !== p)[Math.floor(r() * 5)] });
      act(s, p, { type: 'swap', turn: s.turn, did: r() < 0.5 ? 1 : 0 });
    }
    const by = s.seats[s.active], target = [...s.seats, ...s.chairs].filter((x) => x !== by)[Math.floor(r() * 5)];
    act(s, by, { type: 'under', turn: s.turn, target });
    const yes = structuredClone(s), no = structuredClone(s);
    act(yes, by, { type: 'swap', turn: s.turn, did: 1 });
    act(no, by, { type: 'swap', turn: s.turn, did: 0 });
    assert.notDeepEqual(yes.at, no.at);
    for (const p of [...s.seats.filter((x) => x !== by), null, 'чужий']) assert.equal(J(v(yes, p)), J(v(no, p)), `глядач ${p}`);
    // той, з ким міняли, своєї маски більше не знає
    if (!target.startsWith('#')) assert.equal(v(yes, target).mine, null);
  }
});

test('Заєць: обмін під столом після сили теж однаковий для всіх, крім Зайця', () => {
  const s = table(4, ['lion', 'hare', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  act(s, 'a', { type: 'peek', turn: s.turn });
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'hare' });
  for (const p of ['c', 'd', 'a']) act(s, p, { type: 'answer', turn: s.turn, contest: false });
  assert.equal(s.phase, 'power');
  assert.equal(v(s, 'a').power?.need, 'spot');
  act(s, 'b', { type: 'power', turn: s.turn, target: 'c', guess: null });
  assert.equal(s.phase, 'under');
  assert.equal(s.coins.b, START + 2);
  const yes = structuredClone(s), no = structuredClone(s);
  act(yes, 'b', { type: 'swap', turn: s.turn, did: 1 });
  act(no, 'b', { type: 'swap', turn: s.turn, did: 0 });
  for (const p of ['a', 'c', 'd', null]) assert.equal(J(v(yes, p)), J(v(no, p)));
  assert.equal(v(yes, 'b').mine, 'cat');
  assert.equal(v(no, 'b').mine, 'hare');
});

test('глядач і гравець не бачать масок, яких не знають: перестановка невідомих масок не міняє view', () => {
  for (let seed = 0; seed < 60; seed++) {
    const s = table(6, DEAL6);
    openRound(s);
    const r = seeded(seed);
    for (let k = 0; k < 4; k++) {
      const p = s.seats[s.active];
      if (r() < 0.3) { act(s, p, { type: 'peek', turn: s.turn }); continue; }
      act(s, p, { type: 'under', turn: s.turn, target: s.seats.filter((x) => x !== p)[Math.floor(r() * 5)] });
      act(s, p, { type: 'swap', turn: s.turn, did: r() < 0.5 ? 1 : 0 });
    }
    for (const viewer of [...s.seats, null]) {
      const unknown = s.seats.filter((x) => viewer === null || s.know[viewer][x] === null);
      if (unknown.length < 2) continue;
      const t = structuredClone(s);
      const ms = unknown.map((x) => t.at[x]);
      unknown.forEach((x, i) => { t.at[x] = ms[(i + 1) % ms.length]; });
      assert.equal(J(v(t, viewer)), J(v(s, viewer)), `view ${viewer} залежить від невідомих масок`);
    }
  }
});

test('оголошення без заперечення: сила без відкриття, маски не видно; блеф працює', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  // a носить Лева, але оголошує Сонце (на b)
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'sun' });
  assert.equal(v(s, 'c').claim?.by, 'a');
  assert.equal(v(s, 'c').deadline, now + CLAIM_MS);
  act(s, 'b', { type: 'answer', turn: s.turn, contest: false });
  assert.equal(code(() => act(s, 'b', { type: 'answer', turn: s.turn, contest: true })), 'ANSWERED');
  assert.equal(code(() => act(s, 'a', { type: 'close', turn: s.turn })), 'TOO_EARLY');
  now += CLAIM_MS;
  act(s, 'c', { type: 'close', turn: s.turn });
  assert.equal(s.coins.a, START + 2);
  assert.equal(v(s, 'b').reveal, null);
  assert.ok(!J(v(s, 'b').log).includes('"lion"'));
  assert.equal(s.last, 'sun');
});

test('заперечення: заявники відкривають маски, власник застосовує силу, самозванці платять Сонцю', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'sun' });
  act(s, 'b', { type: 'answer', turn: s.turn, contest: true });   // справжнє Сонце
  act(s, 'c', { type: 'answer', turn: s.turn, contest: true });   // самозванець
  act(s, 'd', { type: 'answer', turn: s.turn, contest: false });
  const r = v(s, 'd').reveal!;
  assert.equal(r.owner, 'b');
  assert.deepEqual(r.shown, [{ spot: 'a', mask: 'lion' }, { spot: 'b', mask: 'sun' }, { spot: 'c', mask: 'cat' }]);
  assert.deepEqual([s.coins.a, s.coins.b, s.coins.c, s.pot], [START - 1, START + 2 + 2, START - 1, 0]);
  // відкриті маски тепер знають усі, лог масок не містить
  assert.equal(s.know.d.a, 'lion');
  assert.ok(!J(s.log).includes('"lion"'));
  // відкриття гасне з першою дією наступного ходу
  assert.equal(v(s, null).active, 'b');
  act(s, 'b', { type: 'peek', turn: s.turn });
  assert.equal(v(s, 'a').reveal, null);
});

test('маски на стільці ніхто не має: усі заявники самозванці, штраф у скарбничку; Кіт забирає половину', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'fox' });
  act(s, 'b', { type: 'answer', turn: s.turn, contest: true });
  act(s, 'c', { type: 'answer', turn: s.turn, contest: false });
  act(s, 'd', { type: 'answer', turn: s.turn, contest: true });
  assert.equal(s.pot, 3);
  assert.equal(v(s, 'a').reveal?.owner, null);
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'cat' });
  for (const p of ['c', 'd', 'a']) act(s, p, { type: 'answer', turn: s.turn, contest: false });
  assert.equal(s.pot, 1);
  assert.equal(s.coins.b, START - 1 + 2);
});

test('Лис бачить чужу маску лише сам; Сова влучила й відкрила; Ворон; Папуга повторює', () => {
  const s = table(6, ['fox', 'owl', 'raven', 'parrot', 'lion', 'cat']);
  openRound(s);
  const pass = (by: string) => { for (const p of s.seats) if (p !== by && s.phase === 'claim') act(s, p, { type: 'answer', turn: s.turn, contest: false }); };
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'fox' }); pass('a');
  act(s, 'a', { type: 'power', turn: s.turn, target: 'e', guess: null });
  assert.deepEqual(v(s, 'a').peek, { spot: 'e', mask: 'lion' });
  for (const p of ['b', 'c', null]) assert.equal(v(s, p).peek, null);
  const moved = structuredClone(s);
  [moved.at.e, moved.at.f] = [moved.at.f, moved.at.e];
  assert.equal(J(v(moved, 'b')), J(v(s, 'b')));
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'owl' }); pass('b');
  assert.equal(v(s, 'a').peek, null);   // гасне з першою дією наступного ходу
  act(s, 'b', { type: 'power', turn: s.turn, target: 'c', guess: 'raven' });
  assert.equal(s.coins.b, START + 3);
  assert.equal(s.know.f.c, 'raven');
  act(s, 'c', { type: 'claim', turn: s.turn, mask: 'raven' }); pass('c');
  act(s, 'c', { type: 'power', turn: s.turn, target: 'b', guess: null });
  assert.deepEqual([s.coins.b, s.coins.c], [START + 1, START - 3 + 2]);
  act(s, 'd', { type: 'claim', turn: s.turn, mask: 'parrot' }); pass('d');
  assert.equal(v(s, 'a').power?.mask, 'raven');
  act(s, 'd', { type: 'power', turn: s.turn, target: 'a', guess: null });
  assert.deepEqual([s.coins.a, s.coins.d], [START + 2 - 2, START + 2]);
});

test('Метелик: полонез зсуває маски й знання; Павич бере в багатших; Лев найбіднішому +3', () => {
  const s = table(6, ['moth', 'peacock', 'lion', 'cat', 'sun', 'owl']);
  openRound(s);
  const pass = (by: string) => { for (const p of s.seats) if (p !== by && s.phase === 'claim') act(s, p, { type: 'answer', turn: s.turn, contest: false }); };
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'moth' }); pass('a');
  assert.deepEqual(s.seats.map((p) => s.at[p]), ['owl', 'moth', 'peacock', 'lion', 'cat', 'sun']);
  assert.equal(v(s, 'b').mine, 'moth');   // b знав маску a з показу, вона прийшла до нього
  assert.equal(s.coins.a, START + 2);
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'peacock' }); pass('b');
  assert.equal(s.coins.b, START + 1);   // лише a багатший
  act(s, 'c', { type: 'claim', turn: s.turn, mask: 'lion' }); pass('c');
  assert.equal(s.coins.c, START + 3);   // c серед найбідніших (нарівні): a і b по 7, решта по 6
});

test('кінець: поріг, банкрутство, північ; переможці й місця; «Ще раз» і «До кімнати»', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  s.coins.a = GOAL - 2;
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'sun' });
  for (const p of ['b', 'c', 'd']) act(s, p, { type: 'answer', turn: s.turn, contest: false });
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.over?.winners, ['a']);
  assert.equal(s.over?.reason, 'goal');
  const res = masks.result!(s)!;
  assert.deepEqual(res.winners, ['a']);
  assert.deepEqual(res.placements?.[0], ['a']);
  assert.deepEqual(v(s, null).faces, s.at);   // у підсумках маски відкриті всім
  assert.equal(code(() => act(s, 'b', { type: 'rematch' })), 'NOT_HOST');
  const first = s.first;
  act(s, 'a', { type: 'rematch' });
  assert.equal(s.phase, 'show');
  assert.equal(s.first, (first + 1) % 4);
  assert.equal(masks.result!(s), null);
  now += SHOW_MS;
  act(s, 'a', { type: 'flip', turn: s.turn });
  act(s, 'a', { type: 'endGame' });
  assert.equal(s.over?.reason, 'ended');
  assert.deepEqual(masks.result!(s)?.winners, []);
  act(s, 'a', { type: 'toSetup' });
  assert.equal(s.phase, 'setup');
  assert.equal(v(s, 'a').mine, null);

  const b = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(b);
  b.coins.b = 1;
  act(b, 'a', { type: 'claim', turn: b.turn, mask: 'raven' });   // a блефує, b заперечує даремно
  act(b, 'b', { type: 'answer', turn: b.turn, contest: true });
  act(b, 'c', { type: 'answer', turn: b.turn, contest: false });
  act(b, 'd', { type: 'answer', turn: b.turn, contest: false });
  assert.equal(b.over?.reason, 'broke');

  const m = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  m.limit = 6;
  openRound(m);
  act(m, 'a', { type: 'peek', turn: m.turn });
  act(m, 'b', { type: 'peek', turn: m.turn });
  assert.equal(m.over?.reason, 'midnight');
  assert.equal(m.over?.winners.length, 4);   // усі нарівні
});

test('вихід посеред партії: стілець з маскою, хід далі; менше трьох: кінець без переможця', () => {
  const s = table(5, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  act(s, 'a', { type: 'claim', turn: s.turn, mask: 'sun' });
  masks.leave!(s, 'a', cx(s));
  assert.equal(s.phase, 'turn');
  assert.equal(v(s, null).active, 'b');
  assert.equal(s.chairs.length, 2);
  assert.equal(s.at['#1'], 'lion');
  assert.equal(s.know.b['#1'], 'lion');
  // вихід того, хто не відповів у вікні: вікно закривається, коли відповіли решта
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'sun' });
  act(s, 'c', { type: 'answer', turn: s.turn, contest: false });
  act(s, 'd', { type: 'answer', turn: s.turn, contest: false });
  masks.leave!(s, 'e', cx(s));
  assert.equal(s.phase, 'turn');
  assert.equal(v(s, null).active, 'c');
  masks.leave!(s, 'd', cx(s));
  assert.equal(s.over?.reason, 'ended');
  assert.deepEqual(s.over?.players, ['b', 'c']);
});

test('вихід після вікна заперечення не повторює силу, штрафи й не знімає чужої сили', () => {
  // Заєць без заперечення вже взяв 2 дукати і стоїть під столом: вихід стороннього не повертає вибір цілі
  const s = table(5, ['lion', 'hare', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  act(s, 'a', { type: 'peek', turn: s.turn });
  act(s, 'b', { type: 'claim', turn: s.turn, mask: 'hare' });
  for (const p of ['c', 'd', 'e', 'a']) act(s, p, { type: 'answer', turn: s.turn, contest: false });
  act(s, 'b', { type: 'power', turn: s.turn, target: 'c', guess: null });
  assert.equal(s.phase, 'under');
  masks.leave!(s, 'e', cx(s));
  assert.equal(s.phase, 'under');
  assert.equal(s.coins.b, START + 2);
  // заперечене оголошення: Ворон у d, самозванець a платить раз і йде; сила d лишається за ним
  const r = table(5, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(r);
  act(r, 'a', { type: 'claim', turn: r.turn, mask: 'raven' });
  act(r, 'd', { type: 'answer', turn: r.turn, contest: true });
  for (const p of ['b', 'c', 'e']) act(r, p, { type: 'answer', turn: r.turn, contest: false });
  assert.equal(r.phase, 'power');
  assert.equal(r.power?.owner, 'd');
  const pot = r.pot;
  masks.leave!(r, 'a', cx(r));
  masks.leave!(r, 'e', cx(r));
  assert.equal(r.phase, 'power');
  assert.equal(r.power?.owner, 'd');
  assert.equal(r.pot, pot);
  act(r, 'd', { type: 'power', turn: r.turn, target: 'b', guess: null });
  assert.deepEqual([r.coins.d, r.coins.b], [START + 2, START - 2]);
});

test('той, хто керує, знімає хід, що завис; глядач посеред партії не сідає', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  act(s, 'a', { type: 'under', turn: s.turn, target: 'b' });
  assert.equal(code(() => act(s, 'b', { type: 'skip', turn: s.turn })), 'NOT_HOST');
  act(s, 'a', { type: 'skip', turn: s.turn });
  assert.equal(v(s, null).active, 'b');
  masks.join!(s, 'z', cx(s));
  assert.ok(!s.seats.includes('z'));
  assert.equal(v(s, 'z').me, false);
  assert.equal(v(s, 'z').mine, null);
});

test('заперечений Заєць: після «Міняти» чи «Лишити» відкриття згасає, у підсумках лиця справжні', () => {
  for (const coins of [START, GOAL - 2]) {
    const s = table(4, ['lion', 'hare', 'cat', 'raven', 'fox', 'owl']);
    openRound(s);
    s.coins.b = coins;
    act(s, 'a', { type: 'claim', turn: s.turn, mask: 'hare' });
    for (const p of ['b', 'c', 'd']) act(s, p, { type: 'answer', turn: s.turn, contest: p === 'b' });
    act(s, 'b', { type: 'power', turn: s.turn, target: 'a', guess: null });
    assert.equal(v(s, null).reveal?.owner, 'b');
    const yes = structuredClone(s), no = structuredClone(s);
    act(yes, 'b', { type: 'swap', turn: s.turn, did: 1 });
    act(no, 'b', { type: 'swap', turn: s.turn, did: 0 });
    for (const x of [yes, no]) {
      assert.equal(x.phase, coins === START ? 'turn' : 'over');
      assert.equal(v(x, null).reveal, null);
    }
    if (coins === START) for (const p of ['a', 'c', 'd', null]) assert.equal(J(v(yes, p)), J(v(no, p)));
  }
});

test('відкриття, коли хтось вийшов: справжній власник лишається власником на стільці, після полонезу відкриття згасає', () => {
  const duel = (mask: Mask, coins = START) => {
    const s = table(5, ['lion', 'cat', 'moth', 'raven', 'fox', 'owl']), owner = s.seats.find((p) => s.at[p] === mask)!;
    openRound(s);
    s.coins[owner] = coins;
    act(s, 'a', { type: 'claim', turn: s.turn, mask });
    for (const p of ['b', 'c', 'd', 'e']) act(s, p, { type: 'answer', turn: s.turn, contest: p === owner });
    assert.equal(s.phase, coins === START ? 'turn' : 'over');
    masks.leave!(s, owner, cx(s));
    return v(s, null).reveal;
  };
  assert.deepEqual(duel('cat'), { claimed: 'cat', shown: [{ spot: 'a', mask: 'lion' }, { spot: '#1', mask: 'cat' }], owner: '#1' });
  assert.equal(duel('moth'), null);
  assert.equal(duel('moth', GOAL - 2), null);   // і на підсумках
});

test('лобі після балу: новенькі сідають, а хто сам обрав дивитися, дивиться, хоч би скільки разів перезайшов', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'], room = (xs: string[]) => ctxOf(xs, seeded(1), now, 'a');
  const s = masks.init(ids, room(ids));
  act(s, 'e', { type: 'seat', sit: false });
  masks.join!(s, 'e', room(ids));
  assert.deepEqual(s.seats, ['a', 'b', 'c', 'd']);
  assert.ok(!('out' in v(s, 'e')));
  // «До кімнати»: f зайшов посеред балу
  const all = [...ids, 'f'];
  masks.act(s, 'a', { type: 'start' }, room(all));
  masks.act(s, 'a', { type: 'endGame' }, room(all));
  masks.act(s, 'a', { type: 'toSetup' }, room(all));
  assert.deepEqual([...s.seats].sort(), ['a', 'b', 'c', 'd', 'f']);
  // «Ще раз», за столом замало: лобі, і новенький g вже сидить
  masks.act(s, 'a', { type: 'start' }, room(all));
  masks.act(s, 'a', { type: 'endGame' }, room(all));
  masks.act(s, 'a', { type: 'rematch' }, room(['a', 'b', 'c', 'e', 'g']));
  assert.equal(s.phase, 'setup');
  assert.deepEqual([...s.seats].sort(), ['a', 'b', 'c', 'g']);
  // сів сам, і вибір забуто; вийшов з кімнати й повернувся: сідає, як новенький; стан старої збірки поля не має
  act(s, 'e', { type: 'seat', sit: true });
  assert.ok(s.seats.includes('e'));
  masks.act(s, 'a', { type: 'place', player: 'e', sit: false }, room(ids));
  masks.join!(s, 'e', room(ids));
  assert.ok(!s.seats.includes('e'));
  masks.leave!(s, 'e', room(ids));
  masks.join!(s, 'e', room(ids));
  assert.ok(s.seats.includes('e'));
  delete s.out;
  masks.join!(s, 'h', room(ids));
  assert.ok(s.seats.includes('h'));
});

test('коди відмов не залежать від того, де маски', () => {
  const s = table(4, ['lion', 'sun', 'cat', 'raven', 'fox', 'owl']);
  openRound(s);
  const t = structuredClone(s);
  [t.at.a, t.at.b] = [t.at.b, t.at.a];
  const tries: [string, Action][] = [['a', { type: 'claim', turn: s.turn, mask: 'sun' }], ['b', { type: 'peek', turn: s.turn }], ['a', { type: 'claim', turn: s.turn, mask: 'moth' }]];
  for (const [by, a] of tries) assert.equal(code(() => act(structuredClone(s), by, a)), code(() => act(structuredClone(t), by, a)));
});
