import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostActions } from './host.ts';
import type { View } from './types.ts';

const at = (phase: View['phase']) => hostActions({ phase } as View).map((h) => [h.key, h.msg, !!h.sure]);

test('меню корони: лобі закриває сесію й перемішує, партія завершується дією гри, підсумки без дій', () => {
  assert.deepEqual(at('setup'), [['end', { t: 'game.end' }, true], ['shuffle', { t: 'game.action', a: { type: 'shuffle' } }, false]]);
  for (const p of ['clue', 'guess'] as const) assert.deepEqual(at(p), [['end', { t: 'game.action', a: { type: 'endGame' } }, true]]);
  assert.deepEqual(at('over'), []);
});
