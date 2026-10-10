import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostActions } from './host.ts';
import type { View } from './types.ts';

const at = (phase: View['phase'], turn = 1) => hostActions({ phase, turn } as View).map((h) => [h.key, h.msg, !!h.sure]);

test('меню корони: лобі закриває сесію й перемішує, партія завершується дією гри, підсумки без дій', () => {
  assert.deepEqual(at('setup'), [['end', { t: 'game.end' }, true], ['shuffle', { t: 'game.action', a: { type: 'shuffle' } }, false]]);
  for (const p of ['clue', 'guess'] as const) assert.deepEqual(at(p), [['end:1', { t: 'game.action', a: { type: 'endGame' } }, true]]);
  // інший хід чи нова партія: інший ключ, і оболонка скидає озброєне підтвердження
  assert.notEqual(at('clue', 2)[0][0], at('clue', 1)[0][0]);
  assert.deepEqual(at('over'), []);
});
