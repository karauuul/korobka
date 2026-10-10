import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busy, flat, seen, transition, type Env } from './vt.ts';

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

/** Елемент без DOM: рамка на екрані, стиль і предок. */
type Box = { l: number; t: number; w: number; h: number };
function node(b: Box, o: { parent?: object; style?: Partial<CSSStyleDeclaration>; hidden?: boolean } = {}) {
  return {
    getBoundingClientRect: () => ({ left: b.l, top: b.t, right: b.l + b.w, bottom: b.t + b.h, width: b.w, height: b.h }),
    parentElement: o.parent ?? null,
    checkVisibility: () => !o.hidden,
    style: { position: 'static', overflowX: 'visible', overflowY: 'visible', ...o.style },
  };
}
test('seen: половина рамки за розкладкою у вікні й у межах предків з overflow, fixed-предок теж ріже', () => {
  const body = {};
  Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800, document: { body, documentElement: {} }, getComputedStyle: (p: { style: object }) => p.style });
  const el = (b: Box, o?: Parameters<typeof node>[1]) => seen(node(b, { parent: body, ...o }) as unknown as HTMLElement, 800);
  try {
    assert.equal(el({ l: 100, t: 100, w: 40, h: 40 }), true);
    assert.equal(el({ l: 100, t: 790, w: 40, h: 40 }), false, 'під краєм вікна');
    assert.equal(el({ l: 100, t: 100, w: 40, h: 40 }, { hidden: true }), false, 'visibility/display/opacity 0');
    assert.equal(seen(node({ l: 100, t: 100, w: 40, h: 40 }, { parent: body }) as unknown as HTMLElement, 110), false, 'під доком');
    // прокручені підсумки: fixed і overflow-y:auto, аватар над їхнім видимим краєм; рев’ю: діалог до y=384, аватар 372…408
    const res = node({ l: 0, t: 200, w: 600, h: 184 }, { parent: body, style: { position: 'fixed', overflowY: 'auto' } });
    assert.equal(el({ l: 100, t: 150, w: 40, h: 40 }, { parent: res }), false, 'за краєм fixed-діалогу');
    assert.equal(el({ l: 100, t: 372, w: 36, h: 36 }, { parent: res }), false, '12 з 36 px на виду');
    assert.equal(el({ l: 100, t: 300, w: 40, h: 40 }, { parent: res }), true);
    // предок з overflow ріже по своїй осі; за fixed-предка вгору не йдемо
    const row = node({ l: 0, t: 0, w: 120, h: 800 }, { parent: res, style: { overflowX: 'hidden' } });
    assert.equal(el({ l: 100, t: 300, w: 40, h: 40 }, { parent: row }), true, 'рівно половина');
    assert.equal(el({ l: 110, t: 300, w: 40, h: 40 }, { parent: row }), false, 'менше половини');
  } finally {
    for (const k of ['innerWidth', 'innerHeight', 'document', 'getComputedStyle']) delete (globalThis as Record<string, unknown>)[k];
  }
});

test('flat: групи з розміром летять лише transform; розмір auto чи NaN (Safari 18.0–18.2) лишає стандартні кадри всім групам', () => {
  // матриця-заглушка: у Node немає DOMMatrix
  class M {
    v: number[];
    constructor(init?: string) { if (init === 'bad') throw new SyntaxError(init); this.v = [1, 0, 0, 1, 0, 0]; }
    translate() { return this; }
    multiply() { return this; }
    scale() { return this; }
    toFloat64Array() { return this.v; }
    toString() { return 'matrix(1, 0, 0, 1, 0, 0)'; }
  }
  const fx = (name: string, from: Keyframe, to: Keyframe) => {
    const set: Keyframe[][] = [];
    return { set, e: { pseudoElement: `::view-transition-group(${name})`, getKeyframes: () => [from, to] as ComputedKeyframe[], setKeyframes: (k: Keyframe[] | null) => void set.push(k!) } };
  };
  const ok = () => fx('a', { width: '100px', height: '50px', transform: 'matrix(1, 0, 0, 1, 0, 0)', easing: 'ease' }, { width: '200px', height: '80px', transform: 'none' });
  const a = ok();
  flat([a.e], M);
  assert.equal(a.set.length, 1);
  assert.ok(a.set[0].every((k) => !('width' in k) && !('height' in k) && 'transform' in k));
  assert.equal(a.set[0][0].easing, 'ease');
  for (const bad of [{ width: 'auto' }, { height: 'auto' }, { width: 'NaNpx' }, { width: '0px' }, { width: '12' }, { transform: 'bad' }]) {
    const g = ok(), b = fx('b', { width: '40px', height: '40px', transform: 'none' }, { width: '48px', height: '48px', transform: 'none', ...bad });
    flat([g.e, b.e], M);
    assert.deepEqual([g.set.length, b.set.length], [0, 0], JSON.stringify(bad));
  }
  const root = fx('x', { opacity: '0' }, { opacity: '1' });
  root.e.pseudoElement = '::view-transition-old(x)';
  flat([root.e], M);
  assert.equal(root.set.length, 0, 'лише групи');
});
