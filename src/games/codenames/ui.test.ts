import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Ctx } from '../types.ts';
import { codenames } from './rules.ts';
import type { Action, State, Team, View } from './types.ts';
import { blockerTeam, clueNumber, history, lastReveal, marksOn, needs, pendSettled, smallerTeam, step, teamOf, tileClass, tileWord, tries } from './ui.ts';
import { waitingOnMe } from './signal.ts';

// справжні правила: p0 капітан помаранчевих, p1 і p4 відгадують; p2 капітан синіх, p3 відгадує
const ids = ['p0', 'p1', 'p2', 'p3', 'p4'];
let seed = 7;
const ctx: Ctx = {
  now: 0, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), hostId: 'p0',
  memory: { usedWords: [], seenCards: [] }, members: ids.map((id) => ({ id, name: id, online: true })),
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
  assert.deepEqual(needs(view('p0'), 'b'), { captain: false, guesser: true });
  assert.deepEqual(needs(view('p0'), 'a'), { captain: false, guesser: false });
  assert.equal(blockerTeam(view('p0').startBlockers[0]), 'b');
  assert.equal(blockerTeam('NEED_PLAYERS'), null);
  assert.equal(ids.some((p) => waitingOnMe(view(p))), false, 'у лобі ні на кого не чекають');
  act('p0', { type: 'setRole', player: 'p3', team: 'b', role: 'guesser' });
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
  assert.deepEqual(history(v), [{ team: t, word: 'ромашка', number: 2, cards: [mine[0]] }]);
  assert.equal(tries(v), null);

  const t2 = s.team;
  assert.deepEqual(waiting(), [t2 === 'a' ? 'p0' : 'p2']);
  act(t2 === 'a' ? 'p0' : 'p2', { type: 'clue', word: 'безмежжя', number: 'inf', targets: [] });
  assert.equal(tries(view('p4')), null, '∞: без ліміту');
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
