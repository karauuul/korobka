import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reader, writer } from '../src/shared/delta.ts';
import type { Projected, RoomView } from '../src/shared/protocol.ts';
import { codenames } from '../src/games/codenames/rules.ts';
import type { Action, State } from '../src/games/codenames/types.ts';
import { start } from '../src/server/main.ts';
import { table, type Player } from '../scripts/bench.ts';

const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const room = (view: unknown, match = 0): RoomView => ({
  id: 'room', code: '1234', rev: 9, now: 0, hostId: 'a', ownerId: 'a', pick: 'codenames', ready: 0, members: [], evening: [],
  session: { id: 'x', game: 'codenames', match, matchStartedAt: 1, matchEndedAt: null, view: view as Projected<unknown> },
});

test('дельта: однаковий rev, пропуск, перевхід, нова партія, словники та масиви', () => {
  const write = writer(), read = reader();
  const old = room({ a: [1, { secret: true }], b: { gone: true }, c: [{ n: 1 }] });
  const first = write(old, 1)!;
  assert.equal(first.t, 'room.state');
  const before = read(wire(first));
  assert.equal(write(wire(old), 2), null);
  const next = room({ a: [2], b: {}, c: [{ n: 2 }, null], ...JSON.parse('{"__proto__":{"x":42},"constructor":null}') });
  const d = wire(write(next, 3)!);
  assert.equal(d.t, 'd');
  assert(!/secret|gone/.test(JSON.stringify(d)));
  assert.deepEqual(read(d), { t: 'room.state', room: wire({ ...next, now: 3 }) });
  assert.deepEqual(before, { t: 'room.state', room: wire({ ...old, now: 1 }) });
  assert(!Object.hasOwn(Object.prototype, 'x'));
  assert.equal(reader()(d), null);
  assert.equal(read(d), null, 'повтор після застосування');
  assert.equal(read(wire(write(room({}), 4)!)), null, 'без бази чекаємо новий знімок');
  assert.equal(read(wire(write(room({}, 1), 5)!))?.t, 'room.state');
  read({ t: 'welcome', me: { id: 'a', name: 'Анна', avatar: { c: 3, s: 'leaf', p: 'solid' } }, now: 6, build: 'dev' });
  assert.equal(read(wire(write(room({ x: 1 }, 1), 7)!)), null, 'зміна особи обнуляє базу');
});

test('сервер: кожен кадр як незалежна повна проєкція, роль, цілі, глядач, обрив, повторна гра і логи', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kb-patches-'));
  const logs: string[] = [], log = console.log;
  console.log = (s: string) => logs.push(s);
  const srv = await start({ port: 0, dataDir: dir, games: { codenames: { ...codenames,
    act(s, by, a, ctx) {
      if ((a as Action).type === 'shuffle') throw new Error('private-text');
      codenames.act(s as State, by, a as Action, ctx);
    },
  } } });
  try {
    const url = 'http://127.0.0.1:' + srv.port;
    const { players, room } = await table(url, 8);
    const [host] = players;
    for (const p of players) await p.connect();
    const live = srv.hub.live.get(room)!;
    await Promise.all(players.map(p => p.until(() => p.state.ready === players.length)));
    async function act(who: Player, a: Action) {
      const rev = await who.send({ t: 'game.action', a });
      await Promise.all(players.map(p => p.until(() => p.state.rev === rev)));
      for (const p of players) {
        const expected = codenames.view(live.session!.state as State, p.me);
        assert.deepEqual(p.view, wire(expected));
      }
    }
    await act(host, { type: 'start' });
    const team = host.view.team;
    const side = players.filter(p => p.view.me?.team === team);
    const cap = side.find(p => p.view.me!.role === 'captain')!;
    const [g, sub] = side.filter(p => p !== cap);
    const card = cap.view.board.findIndex(c => c.key === team);
    await act(cap, { type: 'clue', targets: [card], number: 1, word: 'тирлимбом' });
    const last = host.bytes;
    await act(g, { type: 'mark', card });
    assert(host.bytes - last < 300, 'мітка без повтору дошки');
    await act(g, { type: 'mark', card: null });
    await act(host, { type: 'setRole', player: sub.me, role: 'captain', team });
    assert(cap.view.board.every(c => c.key === null));
    assert.equal(sub.view.clues[0].targets, null);
    cap.ws.close();
    await once(cap.ws, 'close');
    await cap.connect();
    assert.deepEqual(cap.view, wire(codenames.view(live.session!.state as State, cap.me)));
    await act(g, { type: 'reveal', turn: g.view.turn, card });
    await act(host, { type: 'endGame' });
    await act(host, { type: 'rematch' });
    await assert.rejects(host.send({ t: 'game.action', a: { type: 'shuffle' } }), /INTERNAL/);
    await fetch(url + '/api/profile?code=private-text', { method: 'POST', headers: { origin: 'https://private-text.test' } });
    assert(logs.some(x => x.includes('game_error')));
    assert(logs.some(x => x.includes('origin_rejected')));
    for (const x of logs) {
      for (const k of Object.keys(JSON.parse(x))) assert(['ts', 'ev', 'build', 'port', 'rooms'].includes(k));
      for (const secret of ['private-text', 'тирлимбом', room, ...players.map(p => p.me)]) assert(!x.includes(secret));
    }
  } finally {
    console.log = log;
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
