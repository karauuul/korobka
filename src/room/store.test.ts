import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Profile, RoomView } from '../shared/protocol.ts';
import { CHUNK_WAIT, gate, get, init, reloadable, screen, set, subscribe, unpeek, type State } from './store.ts';

// Документ з переходом: колбек браузер кличе пізніше, тут вручну
const pending: (() => void)[] = [];
let reduce = false;
Object.assign(globalThis, {
  document: {
    hidden: false,
    documentElement: { classList: { add() {}, remove() {} } },
    querySelectorAll: () => [],
    getAnimations: () => [],
    startViewTransition: (update: () => void) => {
      let end = () => {};
      const finished = new Promise<void>((r) => { end = r; });
      pending.push(() => { update(); end(); });
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished, skipTransition() {} };
    },
  },
  matchMedia: () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }),
  innerHeight: 800,
});

const me: Profile = { id: 'a', name: 'a', avatar: { c: 1, s: 'ring', p: 'solid' } } as Profile;
const room = (phase?: string): RoomView => ({
  id: 'Ab3dE9xY2q', code: '4821', rev: 1, now: 0, ready: 0, hostId: 'a', ownerId: 'a', pick: 'codenames', evening: [], members: [],
  session: phase ? { id: 's1', game: 'codenames', view: { phase } } : null,
} as unknown as RoomView);
const tick = () => new Promise((r) => setTimeout(r, 0));
const base: State = { id: 'Ab3dE9xY2q', code: '4821', me, present: [], game: null, pick: null, landing: false, room: null, offline: false, restarting: false, back: false,
  full: false, limited: false, peek: null, arrived: [], skew: 0 };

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

test('екран гри, чий чанк ще в дорозі: перехід чекає чанк; не прийшов за CHUNK_WAIT чи перший знімок сокета: без переходу', async () => {
  let ok = () => {};
  let chunk: Promise<void> | null = null;
  gate(() => chunk);
  const fresh = () => { chunk = new Promise<void>((r) => { ok = r; }); };
  init({ ...base, room: room() });

  fresh();
  set({ room: room('setup') });
  assert.equal(pending.length, 0, 'чекає чанк');
  ok();
  await tick();
  assert.equal(pending.length, 1, 'чанк прийшов: перехід');
  pending.shift()!();
  await tick();

  fresh();
  set({ room: room() });   // у кімнату чанк не потрібен
  assert.equal(pending.length, 1);
  pending.shift()!();
  await tick();

  fresh();
  set({ room: room('setup') });
  await new Promise((r) => setTimeout(r, CHUNK_WAIT + 30));
  assert.equal(pending.length, 0, 'чанк запізнився: без переходу');
  assert.equal(screen(get()), 'setup');
  ok();
  await tick();
  assert.equal(pending.length, 0, 'запізнілий чанк перехід не запускає');

  chunk = null;
  set({ room: room() });
  pending.shift()!();
  await tick();
  fresh();
  set({ room: room('setup') });
  set({ room: room('clue') }, true);   // перепідключення посеред очікування
  ok();
  await tick();
  assert.equal(pending.length, 0, 'перший знімок сокета показано одразу');

  // інша гра в тому самому лобі: старе лобі стоїть, доки не прийде чанк, далі міняється без переходу
  chunk = null;
  const lobby = (game: string) => ({ ...room('setup'), session: { ...room('setup').session!, game } } as unknown as RoomView);
  set({ room: lobby('codenames') }, true);
  let notified = 0;
  const n = notified, off = subscribe(() => { notified++; });
  fresh();
  set({ room: lobby('masks') });
  assert.equal(notified, n, 'лобі чекає чанк');
  ok();
  await tick();
  assert.equal(notified, n + 1);
  assert.equal(pending.length, 0, 'екран той самий: без переходу');
  off();
  gate(() => null);
});

test('підгляд не липкий: нова сесія, нова партія, вихід з підсумків; хід посеред партії його не скидає', () => {
  const r = (id: string, phase: string | null, match = 0, at = 1): RoomView =>
    ({ ...room(), session: phase === null ? null : { id, game: 'codenames', match, matchStartedAt: at, matchEndedAt: null, view: { phase } } } as unknown as RoomView);
  assert.equal(unpeek(r('s1', 'clue'), r('s1', 'guess')), false);
  assert.equal(unpeek(r('s1', 'setup'), r('s1', 'clue', 0, 2)), false, 'лобі → партія (новий matchStartedAt): хто дивиться на кімнату, дивиться далі');
  assert.equal(unpeek(r('s1', 'guess'), r('s1', 'over')), false);
  assert.equal(unpeek(r('s1', 'over'), r('s1', 'clue')), true, '«Ще раз»');
  assert.equal(unpeek(r('s1', 'over'), r('s1', 'setup')), true, '«Ще раз» без валідної розсадки веде в лобі');
  assert.equal(unpeek(r('s1', 'guess'), r('s1', 'clue', 1, 2)), true, 'нова партія, а підсумків цей сокет не бачив (офлайн)');
  assert.equal(unpeek(r('s1', 'clue'), r('s2', 'setup')), true, 'нова сесія');
  assert.equal(unpeek(r('s1', 'clue'), r('s1', null)), true, 'сесію закрито');
  assert.equal(unpeek(null, r('s1', 'clue')), true);
});

test('нова збірка: перезавантаження в кімнаті (підготовка гри, сесія в setup є завжди) і в прихованій вкладці, не посеред партії', () => {
  assert.equal(reloadable(room('setup'), false), true);
  assert.equal(reloadable(room(), false), true);
  assert.equal(reloadable(room('clue'), false), false);
  assert.equal(reloadable(room('over'), false), false);
  assert.equal(reloadable(room('clue'), true), true);
  assert.equal(reloadable(null, false), false);
});

test('кінець Кодових імен відкриттям: без переходу (плитка ще летить); завершили без відкриття: переходом', async () => {
  gate(() => null);
  const over = (reason: string) => { const r = room('over'); (r.session!.view as Record<string, unknown>).over = { reason }; return r; };
  for (const [reason, n] of [['black', 0], ['all', 0], ['gift', 0], ['ended', 1]] as const) {
    init({ ...base, room: room('guess') });
    set({ room: over(reason) });
    assert.equal(pending.length, n, reason);
    pending.shift()?.();
    await tick();
  }
});

test('інші ігри: старт з лобі й кінець партії наживо без переходу (рух веде сам стіл), решта змін екрана переходом', async () => {
  gate(() => null);
  const at = (game: string, phase: string) => { const r = room(phase); return { ...r, session: { ...r.session!, game } } as unknown as RoomView; };
  for (const game of ['whoami', 'detective', 'masks']) {
    for (const [from, to, n] of [['play', 'over', 0], ['setup', 'play', 0], ['over', 'play', 1], ['over', 'setup', 1]] as const) {
      init({ ...base, room: at(game, from) });
      set({ room: at(game, to) });
      assert.equal(pending.length, n, `${game} ${from} → ${to}`);
      pending.shift()?.();
      await tick();
    }
  }
});
