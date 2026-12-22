import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gains, pip, spanMin, standings, streaks } from './evening.ts';
import type { MemberView, Played } from './protocol.ts';
import { S } from './strings/index.ts';

const M = (players: string[], winners: string[], o: Partial<Played> = {}, at = 0): Played =>
  ({ game: 'codenames', players, winners, startedAt: at, finishedAt: at + 15 * 60_000, ...o });

test('+N за вечір і серії: програш рве, партія без людини чи без переможця не рве', () => {
  const ev = [M(['a', 'b', 'c'], ['a']), M(['a', 'b', 'c'], ['b', 'c']), M(['b', 'c'], ['b']), M(['a', 'b'], ['b'])];
  assert.deepEqual(gains(ev), { a: 1, b: 3, c: 1 });
  // b три поспіль; c програв у третій; a програв у другій, четверту теж
  assert.deepEqual(streaks(ev), { b: 3 });
  assert.deepEqual(streaks([M(['a', 'b'], ['a']), M(['b', 'c'], ['c'])]), { a: 1, c: 1 });
  assert.deepEqual(streaks([M(['a', 'b'], ['a']), M(['a', 'b'], []), M(['a', 'b'], ['a'])]), { a: 2 }, 'партія без переможця не рве');
  assert.deepEqual(streaks([M(['a', 'b'], ['a', 'b']), M(['a', 'b'], [], { reason: 'miss' }), M(['a', 'b'], ['a', 'b'])]), { a: 1, b: 1 }, 'спільна поразка рве');
  assert.deepEqual(streaks([]), {});
});

test('таблиця вечора: за перемогами, рівні за входом, глядача й того, хто вийшов, немає', () => {
  const ev = [M(['a', 'b', 'c', 'gone'], ['gone']), M(['a', 'b', 'c'], ['c', 'b']), M(['a', 'c'], ['c'])];
  const members = ['a', 'watcher', 'b', 'c'].map((id) => ({ id }) as MemberView);
  assert.deepEqual(standings(ev, members).map(({ m, wins }) => [m.id, wins]), [['c', 2], ['b', 1], ['a', 0]]);
});

test('тривалість вечора і підпис', () => {
  assert.equal(spanMin([]), 0);
  assert.equal(spanMin([M([], [], { startedAt: 0, finishedAt: 10_000 })]), 1);
  assert.equal(spanMin([M([], [], {}, 0), M([], [], {}, 85 * 60_000)]), 100);
  assert.equal(S.eveningMeta(5, 100), '5 партій · 1 год 40 хв');
  assert.deepEqual([1, 2, 4, 5, 11, 21, 22].map(S.matchesN), ['1 партія', '2 партії', '4 партії', '5 партій', '11 партій', '21 партія', '22 партії']);
  assert.deepEqual([40, 60, 120, 61].map(S.duration), ['40 хв', '1 год', '2 год', '1 год 1 хв']);
  assert.deepEqual([1, 2, 5].map(S.winsN), ['1 перемога', '2 перемоги', '5 перемог']);
});

test('плитки стрічки: колір переможця, чорна, без переможця, гра без команд', () => {
  const found = { a: 9, b: 6 }, total = { a: 9, b: 8 };
  assert.deepEqual(pip(M([], ['x'], { team: 'a', reason: 'all', found, total })), { kind: 'a', score: '9:6' });
  assert.deepEqual(pip(M([], ['x'], { team: 'b', reason: 'gift', found, total })), { kind: 'b', score: '6:9' });
  assert.deepEqual(pip(M([], ['x'], { team: 'b', reason: 'black', found: { a: 3, b: 2 }, total })), { kind: 'x', score: '2:3' });
  assert.deepEqual(pip(M([], [], { team: null, reason: 'ended', found: { a: 3, b: 2 }, total })), { kind: 'n', score: '3:2' });
  assert.deepEqual(pip(M([], ['x'])), { kind: 'w', score: null });
  assert.deepEqual(pip(M([], [])), { kind: 'n', score: null });
});
