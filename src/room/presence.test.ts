import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RoomView } from '../shared/protocol.ts';
import { arrivals, hopTile } from './presence.ts';

const room = (on: Record<string, boolean>): RoomView => ({
  id: 'Ab3dE9xY2q', code: '4821', rev: 1, now: 0, ready: 0, hostId: 'a', ownerId: 'a', pick: 'codenames', session: null, evening: [],
  members: Object.entries(on).map(([id, online]) => ({ id, name: id, avatar: { c: 1, s: 'ring', p: 'solid' }, online, live: online, wins: 0, plays: 0 })),
});

test('arrivals: лише ті, кого не було онлайн у попередньому знімку', () => {
  assert.deepEqual(arrivals(room({ a: true }), room({ a: true, b: true })), ['b']);
  assert.deepEqual(arrivals(room({ a: true, b: false }), room({ a: true, b: true, c: true })), ['b', 'c']);
  assert.deepEqual(arrivals(room({ a: true, b: true }), room({ a: true, b: false })), []);
  assert.deepEqual(arrivals(room({ a: true, b: true }), room({ a: true, b: true })), []);
});

test('arrivals: перший знімок після входу чи перепідключення без руху', () => {
  assert.deepEqual(arrivals(null, room({ a: true, b: true, c: true })), []);
});

test('hopTile: порожня плитка арту, стала для людини', () => {
  const tiles = ['', 'b', 'n', 'a', '', 'a', '', 'b', '', 'n', 'b', 'n', 'b up', 'a', '', '', 'a', 'k', '', 'b', 'n', '', 'a', 'b', 'n'];
  for (const id of ['a', 'Bq3x', 'u-123', '']) {
    assert.equal(tiles[hopTile(id)], '');
    assert.equal(hopTile(id), hopTile(id));
  }
});
