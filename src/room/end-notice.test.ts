import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endKey, latch } from './end-notice.ts';

type S = Parameters<typeof endKey>[0];
const st = (host: string, phase: string, turn: number, sid = 's1'): S => ({
  me: { id: 'i', name: 'Іван', avatar: { c: 1, s: 'ring', p: 'solid' } },
  room: { hostId: host, session: { id: sid, game: 'codenames', view: { phase, turn } } } as unknown as S['room'],
});
const scope = (_g: string, v: unknown) => (v as { turn: number }).turn;
const key = (s: S) => endKey(s, scope);

test('відмова завершення: корону забрали й віддали до пізньої відмови, стара відмова не оживає', () => {
  const l = latch(key(st('i', 'clue', 1))!);
  assert.equal(l.see(key(st('i', 'clue', 1))), true);
  assert.equal(l.see(key(st('o', 'clue', 1))), false);   // керування в іншого
  assert.equal(l.see(key(st('i', 'clue', 1))), false);   // повернулось: засувка однаково закрита
  assert.equal(l.open, false);
});

test('відмова завершення: «Ще раз» до таймауту, та сама сесія й фаза, інший хід', () => {
  const l = latch(key(st('i', 'clue', 1))!);
  assert.equal(l.see(key(st('i', 'clue', 2))), false);
  assert.equal(l.see(key(st('i', 'clue', 1))), false);
});

test('відмова завершення: інша сесія, кінець сесії, інша фаза', () => {
  for (const s of [st('i', 'clue', 1, 's2'), st('i', 'over', 1)]) assert.equal(latch(key(st('i', 'clue', 1))!).see(key(s)), false);
  assert.equal(latch(key(st('i', 'clue', 1))!).see(endKey({ me: null, room: null }, scope)), false);
});
