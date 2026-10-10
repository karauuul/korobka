import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busy, transition, type Env } from './vt.ts';

/** Документ з підробленим startViewTransition: update браузер кличе пізніше (тут вручну), finished і ready керуємо самі. */
function fake(o: { api?: boolean; hidden?: boolean; still?: boolean; reject?: boolean } = {}) {
  const cls = new Set<string>();
  const calls: (() => void)[] = [];
  let end = () => {};
  const flushed: number[] = [];
  const log: string[] = [];
  let calm: (() => void) | null = null;
  const e: Env = {
    doc: {
      hidden: o.hidden ?? false,
      documentElement: { classList: { add: (c) => void cls.add(c), remove: (c) => void cls.delete(c) } },
      startViewTransition: o.api === false ? undefined : (update) => {
        calls.push(update);
        const fail = () => Promise.reject(new DOMException('Transition was skipped', 'AbortError'));
        const finished = o.reject ? fail() : new Promise<void>((r) => { end = r; });
        return {
          ready: o.reject ? fail() : Promise.resolve(), finished, updateCallbackDone: o.reject ? fail() : Promise.resolve(),
          skipTransition: () => { log.push('skip'); update(); end(); },
        };
      },
    },
    still: () => o.still ?? false,
    flush: (f) => { flushed.push(1); f(); },
    mark: () => log.push(`mark:${cls.has('is-vt') ? 'vt' : '-'}:${flushed.length}`),
    ready: () => log.push('ready'),
    calm: (f) => { calm = f; log.push('calm+'); return () => { calm = null; log.push('calm-'); }; },
  };
  return { e, cls, calls, flushed, log, end: () => end(), calm: () => calm?.() };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

for (const [why, o] of [['без API', { api: false }], ['прихована вкладка', { hidden: true }], ['reduced motion', { still: true }]] as const) {
  test(`без переходу (${why}): update одразу, синхронно, без класу й без знімка`, () => {
    const f = fake(o);
    let n = 0;
    assert.equal(transition(() => n++, f.e), false);
    assert.equal(n, 1);
    assert.equal(f.calls.length, 0);
    assert.equal(f.cls.size, 0);
    assert.equal(busy(), false);
  });
}

test('перехід: update лише в колбеку браузера через flushSync; is-vt до знімка й до finished; другий поверх нього без переходу', async () => {
  const f = fake();
  let n = 0;
  assert.equal(transition(() => n++, f.e), true);
  assert.equal(n, 0, 'старий кадр знімається до update');
  assert.ok(f.cls.has('is-vt'), 'імена вже є на старому кадрі');
  assert.equal(busy(), true);
  f.calls[0]();
  assert.equal(n, 1);
  assert.equal(f.flushed.length, 1);
  f.calls[0]();
  assert.equal(n, 1, 'update не двічі');

  let m = 0;
  assert.equal(transition(() => m++, f.e), false, 'поверх переходу, що йде');
  assert.equal(m, 1);
  assert.equal(f.calls.length, 1);

  f.end();
  await tick();
  assert.equal(busy(), false);
  assert.ok(!f.cls.has('is-vt'));
});

test('обірваний перехід: проміси не падають у unhandledrejection, update однаково відбувається', async () => {
  const f = fake({ reject: true });
  const loud: unknown[] = [];
  const on = (r: unknown) => loud.push(r);
  process.on('unhandledRejection', on);
  let n = 0;
  try {
    assert.equal(transition(() => n++, f.e), true);
    await tick();
    await tick();
    assert.equal(n, 1, 'браузер не покликав update, а finished упав: update з finally');
    assert.equal(busy(), false);
    assert.ok(!f.cls.has('is-vt'));
    assert.deepEqual(loud, []);
  } finally {
    process.off('unhandledRejection', on);
  }
});

test('startViewTransition кидає: update синхронно, клас прибрано', () => {
  const f = fake();
  f.e.doc.startViewTransition = () => { throw new Error('nope'); };
  let n = 0;
  assert.equal(transition(() => n++, f.e), false);
  assert.equal(n, 1);
  assert.equal(f.cls.size, 0);
  assert.equal(busy(), false);
});

test('перед кожним знімком mark (старий під is-vt, новий після flush); ready після ready; reduced motion посеред переходу: skipTransition', async () => {
  const f = fake();
  let n = 0;
  assert.equal(transition(() => n++, f.e), true);
  assert.deepEqual(f.log, ['mark:vt:0', 'calm+'], 'старий кадр: аватари без виду вже без імені');
  await tick();
  assert.ok(f.log.includes('ready'));
  f.calls[0]();
  assert.equal(f.log.at(-1), 'mark:vt:1', 'новий кадр: після рендера');
  f.calm();
  assert.ok(f.log.includes('skip'));
  await tick();
  assert.equal(busy(), false);
  assert.equal(f.log.at(-1), 'calm-', 'відписка після кінця');
  assert.equal(n, 1);
});
