import { test } from 'node:test';
import assert from 'node:assert/strict';
import { status } from './status.ts';
import type { View } from './types.ts';

const seats = { o: { team: 'b', role: 'captain' }, m: { team: 'b', role: 'guesser' }, d: { team: 'a', role: 'captain' } } as View['seats'];
const names: Record<string, string> = { o: 'Оля', m: 'Марко', d: 'Денис' };
const at = (v: Partial<View>) => status({ seats, team: 'b', over: null, ...v } as View, (id) => names[id]);

test('пігулка живої гри: розсадка, хто підказує, хід команди, підсумки кольором переможців', () => {
  assert.deepEqual(at({ phase: 'setup' }), { text: 'Розсадка' });
  assert.deepEqual(at({ phase: 'clue' }), { text: 'Підказує Оля', tone: 'b' });
  assert.deepEqual(at({ phase: 'clue', team: 'a' }), { text: 'Підказує Денис', tone: 'a' });
  assert.deepEqual(at({ phase: 'guess' }), { text: 'Хід синіх', tone: 'b' });
  assert.deepEqual(at({ phase: 'over', over: { winner: 'a', reason: 'all', players: [], teams: {} } }), { text: 'Підсумки', tone: 'a' });
  assert.deepEqual(at({ phase: 'over', over: { winner: null, reason: 'ended', players: [], teams: {} } }), { text: 'Підсумки', tone: undefined });
});

test('пігулка живої гри: без того, хто підказує (місце порожнє, людина вийшла з кімнати), просто хід команди', () => {
  assert.deepEqual(at({ phase: 'clue', seats: { m: { team: 'b', role: 'guesser' } } }), { text: 'Хід синіх', tone: 'b' });
  assert.deepEqual(status({ phase: 'clue', seats, team: 'b', over: null } as unknown as View, () => undefined), { text: 'Хід синіх', tone: 'b' });
});
