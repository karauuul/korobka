import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DONE, keepHand, sceneStep, votersOf } from './ui.ts';
import type { Recap } from './types.ts';

test('сцена: грає лише на очах, один раз, і без руху одразу стоїть у кінці', () => {
  const runs = (p: string | null) => p === 't0', step = (was: ReturnType<typeof sceneStep> | null, kind: string | null, epoch = 1, still = false) => sceneStep(was, kind, epoch, runs, still);
  const play = step(null, 't0');
  assert.equal(play.step, DONE);   // перший знімок: нічого не програємо
  const talk = step(play, 't1');
  assert.deepEqual([talk.step, talk.live], [0, true]);
  assert.equal(step(talk, 't1'), talk);   // той самий вид: той самий крок
  assert.equal(step(play, 't1', 2).step, DONE);   // повернувся сокет: доганяти нема чого
  assert.equal(step(step(play, 'v1'), 't1').step, DONE);   // попередня не та
  assert.deepEqual([step(play, 't1', 1, true).step, step(play, 't1', 1, true).live], [DONE, true]);   // без руху: кінець, та звук лунає
});

test('рука: нова картка стає на місце зіграної, інша роздача береться як є', () => {
  assert.deepEqual(keepHand(['a', 'b', 'c'], ['a', 'c', 'd']), ['a', 'd', 'c']);
  assert.deepEqual(keepHand(['a', 'd', 'c'], ['a', 'c', 'd']), ['a', 'd', 'c']);
  assert.deepEqual(keepHand([], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(keepHand(['a', 'b'], ['x', 'y']), ['x', 'y']);
  assert.deepEqual(keepHand(['a', 'b', 'c'], ['a', 'c']), ['a', 'c']);   // колода скінчилась
});

test('голоси падають за місцями, а не за тим, хто коли проголосував', () => {
  const r = { votes: { c: 'a', a: 'b', b: null } } as unknown as Recap;
  assert.deepEqual(votersOf(r, ['a', 'b', 'c']), ['a', 'c']);
});
