import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostActions } from './host.ts';
import type { View } from './types.ts';

const at = (phase: View['phase'], turn = 1) => hostActions({ phase, turn } as View).map((h) => [h.key, h.msg, !!h.sure, h.scope]);

test('меню корони: лобі закриває сесію й перемішує, партія завершується дією гри, підсумки без дій', () => {
  assert.deepEqual(at('setup'), [['end', { t: 'game.end' }, true, 'setup'], ['shuffle', { t: 'game.action', a: { type: 'shuffle' } }, false, undefined]]);
  for (const p of ['clue', 'guess'] as const) assert.deepEqual(at(p), [['end', { t: 'game.action', a: { type: 'endGame' } }, true, 1]]);
  // інший хід чи нова партія: ключ (вузол кнопки) той самий, а scope інший, і оболонка скидає озброєне підтвердження
  assert.notEqual(at('clue', 2)[0][3], at('clue', 1)[0][3]);
  assert.deepEqual(at('over'), []);
});
