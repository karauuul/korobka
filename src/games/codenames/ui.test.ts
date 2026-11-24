import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Ctx } from '../types.ts';
import { codenames } from './rules.ts';
import { blockers } from './ready.ts';
import type { Action, State, Team, View } from './types.ts';
import { agreedOn, beatAt, beatStep, blockerTeam, callClass, flipOn, clueNumber, decisive, gridStep, history, lastReveal, marksOn, needs, news, pendSettled, revealNews, seatedCount, smallerTeam, step, teamOf, tileClass, tileWord, tries } from './ui.ts';
import { waitingOnMe } from './signal.ts';

// справжні правила: p0 капітан помаранчевих, p1 і p4 відгадують; p2 капітан синіх, p3 відгадує
const ids = ['p0', 'p1', 'p2', 'p3', 'p4'];
let seed = 7;
const ctx: Ctx = {
  now: 0, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), hostId: 'p0',
  memory: { usedWords: [], seenCards: [] }, members: ids.map((id) => ({ id, name: id, online: true, wins: 0 })),
};
const s: State = codenames.init(ids, ctx);
const act = (by: string, a: Action) => codenames.act(s, by, a, ctx);
const seats: [string, Team, 'captain' | 'guesser'][] = [['p0', 'a', 'captain'], ['p1', 'a', 'guesser'], ['p2', 'b', 'captain'], ['p3', 'b', 'guesser'], ['p4', 'a', 'guesser']];
for (const [player, team, role] of seats) act('p0', { type: 'setRole', player, team, role });
const view = (p: string): View => codenames.view(s, p);
const own = (t: Team) => s.board.flatMap((x, i) => (x.key === t ? [i] : []));

test('лобі: склад команди, чого бракує, менша команда', () => {
  assert.deepEqual(teamOf(view('p1'), 'a'), ['p0', 'p1', 'p4']);
  assert.deepEqual(teamOf(view('p1'), 'b'), ['p2', 'p3']);
  assert.equal(smallerTeam(view('p1')), 'b');
  act('p0', { type: 'setRole', player: 'p3', team: 'a', role: 'guesser' });
  assert.deepEqual(needs(view('p0').startBlockers, 'b'), { captain: false, guesser: true });
  assert.deepEqual(needs(view('p0').startBlockers, 'a'), { captain: false, guesser: false });
  assert.equal(blockerTeam(view('p0').startBlockers[0]), 'b');
  assert.equal(blockerTeam('NEED_PLAYERS'), null);
  assert.equal(ids.some((p) => waitingOnMe(view(p))), false, 'у лобі ні на кого не чекають');
  act('p0', { type: 'setRole', player: 'p3', team: 'b', role: 'guesser' });
  // лобі рахує причини з тими, хто на зв’язку: view присутності не бачить
  const away = (gone: string[]) => (p: string) => !gone.includes(p);
  assert.deepEqual(view('p1').startBlockers, []);
  assert.deepEqual(blockers(view('p1').seats, away(['p2'])), ['NEED_CAPTAIN_B']);
  assert.deepEqual(needs(blockers(view('p1').seats, away(['p3'])), 'b'), { captain: false, guesser: true });
  assert.equal(seatedCount(view('p1'), away(['p3', 'p4'])), 3);
});

test('гра: спроби, чипи, класи плиток, остання відкрита, історія', () => {
  act('p0', { type: 'start' });
  const t = s.team;
  const [cap, guesser] = t === 'a' ? ['p0', 'p1'] : ['p2', 'p3'];
  const mine = own(t);
  const waiting = () => ids.filter((p) => waitingOnMe(view(p)));
  assert.deepEqual(waiting(), [cap], 'фаза clue: чекають лише на того, хто підказує за команду ходу');
  assert.equal(history(view(guesser)).length, 0);
  assert.equal(tries(view(guesser)), null);

  act(cap, { type: 'clue', word: 'ромашка', number: 2, targets: mine.slice(0, 2) });
  let v = view(guesser);
  assert.deepEqual(waiting(), t === 'a' ? ['p1', 'p4'] : ['p3'], 'фаза guess: чекають на тих, хто відгадує за команду ходу');
  assert.deepEqual(tries(v), { left: 3, total: 3 });
  assert.equal(history(v).length, 0, 'поточну підказку показує смуга, не історія');

  act(guesser, { type: 'mark', card: mine[0] });
  v = view(guesser);
  assert.deepEqual(marksOn(v, mine[0], guesser), [guesser]);
  // тап X, одразу Y: знімок з X чип Y не скидає (інакше «Відкрити» на мить вказує на X), знімок з Y скидає
  assert.equal(pendSettled(v, guesser, mine[1]), false);
  assert.equal(pendSettled(v, guesser, null), false);
  assert.equal(pendSettled(v, guesser, mine[0]), true);
  assert.equal(tileClass(v, mine[0], guesser, { mine: mine[0], targets: [], last: null }), 'tile is-mine');
  assert.equal(tileClass(v, mine[0], cap, { mine: null, targets: [], last: null }), 'tile is-pick');
  // ключ невідкритих бачить лише той, хто підказує
  assert.equal(tileClass(view(cap), mine[1], cap, { mine: null, targets: [mine[1]], last: null }), `tile k-${t} is-target`);

  act(guesser, { type: 'reveal', card: mine[0], turn: s.turn });
  v = view(guesser);
  assert.equal(lastReveal(v), mine[0]);
  assert.equal(pendSettled(v, guesser, mine[0]), true, 'плитку відкрито: чип більше не потрібен');
  assert.equal(tileClass(v, mine[0], guesser, { mine: null, targets: [], last: lastReveal(v) }), `tile is-${t} is-last`);
  assert.deepEqual(tries(v), { left: 2, total: 3 });

  act(guesser, { type: 'endTurn', turn: s.turn });
  v = view('p4');
  assert.deepEqual(history(v), [{ i: 0, team: t, word: 'ромашка', number: 2, similar: null, cards: [mine[0]] }]);
  assert.equal(tries(v), null);

  const t2 = s.team;
  assert.deepEqual(waiting(), [t2 === 'a' ? 'p0' : 'p2']);
  assert.deepEqual(news(v), { card: mine[0], turn: t2 }, 'відкриття і одразу «Завершити хід»: лог їх не розрізняє, рядок каже обидва');
  act(t2 === 'a' ? 'p0' : 'p2', { type: 'clue', word: 'безмежжя', number: 'inf', targets: [] });
  assert.equal(tries(view('p4')), null, '∞: без ліміту');
  assert.deepEqual(news(view('p4')), { card: null, turn: null }, 'підказку каже смуга');
});

test('скрінрідер: відкриття і зміна ходу з хвоста логу', () => {
  const v = view('p1');
  const at = (log: View['log']) => news({ ...v, log });
  assert.deepEqual(at([{ n: 1, kind: 'turn', team: 'b' }, { n: 2, kind: 'reveal', card: 4, by: 'p3' }]), { card: 4, turn: null });
  assert.deepEqual(at([{ n: 1, kind: 'reveal', card: 4, by: 'p3' }, { n: 2, kind: 'turn', team: 'a' }]), { card: 4, turn: 'a' });
  assert.deepEqual(at([{ n: 1, kind: 'clue', team: 'b', word: 'ріка', number: 1 }, { n: 2, kind: 'turn', team: 'a' }]), { card: null, turn: 'a' });
  assert.deepEqual(at([]), { card: null, turn: null });
});

test('скрінрідер: відкриття, що лягло після нової підказки, кажемо з ходом після нього', () => {
  const v = view('p1');
  const at = (log: View['log']) => revealNews({ ...v, log }, 4);
  const rev = { n: 2, kind: 'reveal', card: 4, by: 'p3' } as const;
  assert.deepEqual(at([{ n: 1, kind: 'turn', team: 'b' }, rev]), { card: 4, turn: null }, 'хід до відкриття не рахується');
  assert.deepEqual(at([rev, { n: 3, kind: 'turn', team: 'a' }, { n: 4, kind: 'clue', team: 'a', word: 'ліс', number: 1 }]), { card: 4, turn: 'a' });
  assert.deepEqual(at([rev, { n: 3, kind: 'turn', team: 'a' }, { n: 4, kind: 'turn', team: 'b' }, { n: 5, kind: 'clue', team: 'b', word: 'ліс', number: 1 }]), { card: 4, turn: 'b' });
});

test('згода: усі, хто відгадує на зв’язку, від двох, на одній невідкритій плитці', () => {
  const v: View = { ...view('p1'), phase: 'guess' };
  const open = v.board.findIndex((x) => x.by !== null);
  const shut = v.board.findIndex((x) => x.by === null);
  const shut2 = v.board.findIndex((x, i) => x.by === null && i !== shut);
  assert.equal(agreedOn({ ...v, marks: { p1: shut, p4: shut } }, ['p1', 'p4']), shut);
  assert.equal(agreedOn({ ...v, marks: { p1: shut, p4: shut2 } }, ['p1', 'p4']), null, 'передумав');
  assert.equal(agreedOn({ ...v, marks: { p1: shut } }, ['p1', 'p4']), null, 'один ще не обрав');
  assert.equal(agreedOn({ ...v, marks: { p1: shut } }, ['p1']), null, 'одному нема з ким погоджуватись');
  assert.equal(agreedOn({ ...v, phase: 'clue', marks: { p1: shut, p4: shut } }, ['p1', 'p4']), null);
  if (open >= 0) assert.equal(agreedOn({ ...v, marks: { p1: open, p4: open } }, ['p1', 'p4']), null);
  // мій чип з тапу випереджає знімок
  assert.equal(agreedOn({ ...v, marks: { p1: shut2, p4: shut } }, ['p1', 'p4'], { p1: shut, p4: shut }), shut);
  assert.equal(tileClass({ ...v, marks: { p1: shut, p4: shut } }, shut, 'p1', { mine: shut, targets: [], last: null, all: shut }), 'tile is-mine is-all');
});

test('переворот лише відкритої плитки: реванш до кінця перевороту дає закриту з тим самим індексом', () => {
  const v = view('p1');
  const open = v.board.findIndex((x) => x.by !== null);
  const shut = v.board.findIndex((x) => x.by === null);
  assert.equal(flipOn(v, null), null);
  assert.equal(flipOn(v, shut), null);
  if (open >= 0) assert.equal(flipOn(v, open), open);
});

test('стрілки по сітці 5×5 без переходу через край', () => {
  assert.equal(gridStep(0, 'ArrowRight'), 1);
  assert.equal(gridStep(4, 'ArrowRight'), null);
  assert.equal(gridStep(5, 'ArrowLeft'), null);
  assert.equal(gridStep(2, 'ArrowDown'), 7);
  assert.equal(gridStep(2, 'ArrowUp'), null);
  assert.equal(gridStep(24, 'ArrowDown'), null);
  assert.equal(gridStep(12, 'Enter'), null);
});

test('вирішальний хід: останнє відкриття, хто відкрив, підказка; без переможця його немає', () => {
  const t = s.team, opp: Team = t === 'a' ? 'b' : 'a';
  const [cap, guesser] = t === 'a' ? ['p0', 'p1'] : ['p2', 'p3'];
  assert.equal(decisive(view(guesser)), null, 'до кінця партії нічого');
  const black = s.board.findIndex((x) => x.key === 'x');
  act(guesser, { type: 'reveal', card: black, turn: s.turn });
  const v = view('p4');
  assert.equal(v.over?.reason, 'black');
  const d = decisive(v)!;
  assert.deepEqual([d.card, d.by, d.clue?.word, d.clue?.by, v.board[d.card].key, v.over?.winner], [black, guesser, 'безмежжя', cap, 'x', opp]);
  // та сама дошка, завершена без переможця
  assert.equal(decisive({ ...v, over: { ...v.over!, winner: null, reason: 'ended' } }), null);
});

test('число підказки: крок 0…9 і ∞, авто з задуманих', () => {
  assert.equal(step(null, 1), 1);
  assert.equal(step(null, -1), 0);
  assert.equal(step(0, -1), 0);
  assert.equal(step(9, 1), 'inf');
  assert.equal(step('inf', 1), 'inf');
  assert.equal(step('inf', -1), 9);
  assert.equal(clueNumber(null, []), null);
  assert.equal(clueNumber(null, [3, 7]), 2);
  assert.equal(clueNumber(0, [3, 7]), 0, 'вручну обране число не перетирається');
});

test('слово на плитці: перша велика, як рахує wordEm', () => {
  assert.equal(tileWord('п’ятниця'), 'П’ятниця');
  assert.equal(tileWord('ґанок'), 'Ґанок');
});

test('світіння смуги: кожен імпульс міняє ім’я анімації, тож повторний стук за 1.5 с світить знову', () => {
  assert.equal(callClass(0), '');
  const [a, b, c] = [1, 2, 3].map(callClass);
  assert.match(a, /\bis-call\b/);
  assert.notEqual(a, b, 'два стуки поспіль: інший клас, інша @keyframes, анімація стартує заново');
  assert.notEqual(b, c);
});

test('рух від подій: подія лише в тій самій партії й на тому самому сокеті; перепідключення й нова партія гасять рух, що йде', () => {
  let b = beatAt(0, 'm1', 0);
  b = beatStep(b, 0, 'm1', 0);
  assert.deepEqual([b.n, b.on], [0, false], 'той самий знімок');
  b = beatStep(b, 1, 'm1', 0);
  assert.deepEqual([b.n, b.on], [1, true], 'нова підказка');
  const same = beatStep(b, 1, 'm1', 0);
  assert.equal(same, b, 'знімок без зміни не міняє стан');
  // перепідключення посеред руху: перший знімок нового сокета без руху, навіть із новою підказкою
  b = beatStep(b, 2, 'm1', 1);
  assert.deepEqual([b.n, b.on], [1, false]);
  b = beatStep(b, 3, 'm1', 1);
  assert.deepEqual([b.n, b.on], [2, true], 'далі на новому сокеті подія знову рух');
  // кінець партії (era null) гасить, підсумки подій не дають, нова партія лише запам’ятовується
  b = beatStep(b, 3, null, 1);
  assert.deepEqual([b.n, b.on], [2, false]);
  b = beatStep(b, 0, 'm2', 1);
  assert.deepEqual([b.n, b.on], [2, false], 'реванш');
  // реванш одразу посеред руху, без знімка підсумків: інша партія, рух гасне
  b = beatStep(beatStep(b, 1, 'm2', 1), 0, 'm3', 1);
  assert.deepEqual([b.n, b.on], [3, false]);
});
