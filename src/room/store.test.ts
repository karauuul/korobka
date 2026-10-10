import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Profile, RoomView } from '../shared/protocol.ts';
import { get, init, screen, set, type State } from './store.ts';

// Документ з переходом: колбек браузер кличе пізніше, тут вручну
const pending: (() => void)[] = [];
let reduce = false;
Object.assign(globalThis, {
  document: {
    hidden: false,
    documentElement: { classList: { add() {}, remove() {} } },
    startViewTransition: (update: () => void) => {
      let end = () => {};
      const finished = new Promise<void>((r) => { end = r; });
      pending.push(() => { update(); end(); });
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished };
    },
  },
  matchMedia: () => ({ matches: reduce }),
});

const me: Profile = { id: 'a', name: 'a', avatar: { c: 1, s: 'ring', p: 'solid' } } as Profile;
const room = (phase?: string): RoomView => ({
  code: '4821', rev: 1, now: 0, ready: 0, hostId: 'a', ownerId: 'a', pick: 'codenames', evening: [], members: [],
  session: phase ? { id: 's1', game: 'codenames', view: { phase } } : null,
} as unknown as RoomView);
const tick = () => new Promise((r) => setTimeout(r, 0));
const base: State = { code: '4821', me, present: [], game: null, landing: false, room: null, offline: false, restarting: false, back: false,
  full: false, limited: false, peek: null, arrived: [] };

test('ключ екрана: кімната, лобі, гра, підсумки, підгляд; до кімнати null', () => {
  assert.equal(screen(base), null);
  assert.equal(screen({ ...base, room: room() }), 'room');
  assert.equal(screen({ ...base, room: room('setup') }), 'setup');
  assert.equal(screen({ ...base, room: room('clue') }), 'play');
  assert.equal(screen({ ...base, room: room('guess') }), 'play');
  assert.equal(screen({ ...base, room: room('over') }), 'over');
  assert.equal(screen({ ...base, room: room('guess'), peek: 's1' }), 'room');
  assert.equal(screen({ ...base, me: null, room: room('guess') }), null);
  assert.equal(screen({ ...base, landing: true, room: room() }), null);
});

test('set: зміна екрана через перехід (state одразу, React після знімка); той самий екран і перший знімок без переходу', async () => {
  init(base);
  set({ room: room() });   // null → кімната: перший знімок, без переходу
  assert.equal(pending.length, 0);
  set({ room: { ...room(), rev: 2 } });   // той самий екран
  assert.equal(pending.length, 0);

  set({ room: room('setup') });
  assert.equal(pending.length, 1, 'кімната → лобі');
  assert.equal(screen(get()), 'setup', 'get() бачить новий стан одразу');
  set({ room: room('clue') });   // поки браузер знімає старий кадр: тим самим рендером, без другого переходу
  assert.equal(pending.length, 1);
  pending.shift()!();
  await tick();

  set({ room: room('over') }, true);   // перший знімок після перепідключення
  assert.equal(pending.length, 0);
  set({ peek: 's1' });
  assert.equal(pending.length, 1, 'підгляд');
  pending.shift()!();
  await tick();

  reduce = true;
  set({ peek: null });
  assert.equal(pending.length, 0, 'reduced motion');
  reduce = false;
});
