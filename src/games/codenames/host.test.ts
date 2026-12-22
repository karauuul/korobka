import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostActions, playerActions } from './host.ts';
import type { View } from './types.ts';

const at = (phase: View['phase'], turn = 1) => hostActions({ phase, turn } as View).map((h) => [h.key, h.msg, !!h.sure, h.scope]);

test('меню корони: у підготовці (вона ж кімната) дій немає, партія завершується дією гри, підсумки без дій', () => {
  assert.deepEqual(at('setup'), []);
  for (const p of ['clue', 'guess'] as const) assert.deepEqual(at(p), [['end', { t: 'game.action', a: { type: 'endGame' } }, true, 1]]);
  // інший хід чи нова партія: ключ (вузол кнопки) той самий, а scope інший, і оболонка скидає озброєне підтвердження
  assert.notEqual(at('clue', 2)[0][3], at('clue', 1)[0][3]);
  assert.deepEqual(at('over'), []);
});

test('меню гравця в того, хто керує: у підготовці посадити того, хто підказуватиме, перенести, у глядачі; у партії дій гри немає', () => {
  const seats = { a1: { team: 'a', role: 'captain' }, a2: { team: 'a', role: 'guesser' }, b1: { team: 'b', role: 'captain' }, w: null } as View['seats'];
  const keys = (phase: View['phase'], p: string) => playerActions({ phase, seats } as View, p).map((h) => [h.key, (h.msg.a as { type: string; team: unknown; role?: string }).team, (h.msg.a as { role?: string }).role]);
  assert.deepEqual(keys('setup', 'a2'), [['capt', 'a', 'captain'], ['to-b', 'b', 'guesser'], ['watch', null, undefined]]);
  assert.deepEqual(keys('setup', 'a1'), [['to-b', 'b', 'guesser'], ['watch', null, undefined]]);   // той, хто вже підказує
  assert.deepEqual(keys('setup', 'w'), [['to-a', 'a', 'guesser'], ['to-b', 'b', 'guesser']]);     // глядача можна посадити
  assert.deepEqual(keys('setup', 'nobody'), []);
  for (const p of ['clue', 'guess', 'over'] as const) assert.deepEqual(keys(p, 'a2'), []);
  // повна команда суперників: перенести нікуди
  const full = { ...seats, ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`b${i + 2}`, { team: 'b', role: 'guesser' }])) } as View['seats'];
  assert.deepEqual(playerActions({ phase: 'setup', seats: full } as View, 'a2').map((h) => h.key), ['capt', 'watch']);
  // двоє за столом грають удвох: команд і ролей немає, лише «дивитися»
  const two = { a1: { team: 'a', role: 'captain' }, b1: { team: 'b', role: 'guesser' }, w: null } as View['seats'];
  assert.deepEqual(playerActions({ phase: 'setup', seats: two } as View, 'b1').map((h) => h.key), ['watch']);
});
