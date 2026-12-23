import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MASTER, SIGNALS, VOL, sfxUrl } from './audio.ts';

// Мок Web Audio: лічить запущені джерела, їхній playbackRate, гучність, через яку вони йдуть, і зсув старту (тиша енкодера)
type Node = { gain: { value: number }; connect(to: unknown): void; to?: unknown };
let started: { rate: number; vol: number; offset: number }[] = [];
let state: 'running' | 'suspended' | 'interrupted' = 'running';
/** Декодований семпл: 48 мс тиші енкодера, далі звук. */
const LEAD = 0.048;
class FakeCtx {
  sampleRate = 48000;
  destination = {};
  get state() { return state; }
  resume() { return new Promise<void>((r) => setTimeout(() => { state = 'running'; r(); }, 5)); }
  createGain(): Node { const g: Node = { gain: { value: 1 }, connect(to) { g.to = to; } }; return g; }
  decodeAudioData(_b: ArrayBuffer) {
    const d = new Float32Array(9600);
    for (let i = LEAD * 48000; i < d.length; i++) d[i] = 0.15 * Math.sin(i / 7);
    return Promise.resolve({ sampleRate: 48000, length: d.length, getChannelData: () => d });
  }
  createBufferSource() {
    let to: Node | undefined;
    const s = { buffer: null, playbackRate: { value: 1 }, connect(x: Node) { to = x; }, start(_when = 0, offset = 0) {
      let vol = 1;
      for (let n = to; n?.gain; n = n.to as Node | undefined) vol *= n.gain.value;
      started.push({ rate: s.playbackRate.value, vol, offset });
    } };
    return s;
  }
}
let clock = 0, hidden = false, fetched: string[] = [], fail = new Set<string>();
const fakeFetch = (url: string) => {
  fetched.push(url);
  return Promise.resolve(fail.has(url) ? { ok: false } : { ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
};
Object.assign(globalThis, { AudioContext: FakeCtx, fetch: fakeFetch, document: { get hidden() { return hidden; } } });
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });

let n = 0;
/** Свіжий модуль на кожен тест: контекст, тротлінг і кеш буферів у ньому модульні. */
async function fresh(s: typeof state = 'running') {
  started = []; fetched = []; fail = new Set(); clock = 1000; hidden = false; state = s;
  const a: typeof import('./audio.ts') = await import(`./audio.ts?n=${n++}`);
  return a;
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('до першого жесту тиша і жодного запиту, після нього звук через майстер і множник сигналу з playbackRate ±4%', async () => {
  const a = await fresh();
  a.play('knock');
  assert.equal(started.length, 0);
  assert.equal(fetched.length, 0, 'семпли вантажаться з першим жестом, не з головною');
  await a.unlock();
  await settle();   // семпли
  assert.ok(a.unlocked());
  assert.deepEqual(fetched.sort(), SIGNALS.map(sfxUrl).sort());
  for (let i = 0; i < 20; i++) { clock += 200; a.play('knock'); }
  assert.equal(started.length, 20);
  for (const s of started) {
    assert.ok(Math.abs(s.vol - MASTER * VOL.knock) < 1e-9);
    assert.ok(s.rate >= 0.96 && s.rate <= 1.04);
  }
  assert.ok(new Set(started.map((s) => s.rate)).size > 1);
});

test('не частіше одного звуку на 120 мс, knock проходить завжди', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  a.play('snap');
  clock += 60; a.play('stamp');
  assert.equal(started.length, 1);
  clock += 10; a.play('knock');
  assert.equal(started.length, 2);
  clock += 100; a.play('tuk');   // 100 мс після knock
  assert.equal(started.length, 2);
  clock += 20; a.play('tuk');
  assert.equal(started.length, 3);
});

test('прихована вкладка: лише knock', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  hidden = true;
  for (const s of a.SIGNALS) { clock += 500; a.play(s); }
  assert.equal(started.length, 1);
});

test('вимкнений звук мовчить, гучність vol множиться на майстер і множник сигналу', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  a.setMuted(true);
  a.play('knock');
  assert.equal(started.length, 0);
  a.setMuted(false);
  a.play('snap', 0.5);
  assert.ok(Math.abs(started[0].vol - MASTER * VOL.snap * 0.5) < 1e-9);
  assert.ok(MASTER <= 1 && Object.values(VOL).every((v) => v > 0 && v <= 1), 'майстер і множники не підсилюють понад пік файлу (-16 dBFS)');
});

test('звук з першого тапу грає, щойно контекст прокинувся', async () => {
  const a = await fresh('suspended');
  void a.unlock();
  a.play('snap');
  assert.equal(started.length, 0);
  await settle();
  assert.equal(started.length, 1);
});

test('жест без активації не глушить наступний: resume() кличеться знову', async () => {
  const a = await fresh('suspended');
  let calls = 0;
  const orig = FakeCtx.prototype.resume;
  FakeCtx.prototype.resume = function () { calls++; return calls === 1 ? new Promise<void>(() => {}) : orig.call(this); };
  try {
    void a.unlock();   // перший жест: браузер не дав активації, проміс висить
    a.play('snap');
    await settle();
    assert.equal(started.length, 0);
    void a.unlock();   // другий жест
    clock += 200;
    a.play('snap');
    await settle();
    assert.equal(calls, 2);
    assert.equal(started.length, 1);
  } finally { FakeCtx.prototype.resume = orig; }
});

test('тиша енкодера на початку буфера пропускається: джерело стартує з першого звуку', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  a.play('snap');
  assert.ok(Math.abs(started[0].offset - (LEAD - 0.001)) < 1e-4, `зсув ${started[0].offset}`);
});

test('семпл не приїхав: решта грає, наступний жест довантажує лише відсутній', async () => {
  const a = await fresh();
  fail.add(sfxUrl('end'));
  await a.unlock(); await settle();
  assert.ok(!a.unlocked());
  a.play('end');
  clock += 500; a.play('snap');
  assert.equal(started.length, 1);
  fail.clear(); fetched = [];
  await a.unlock(); await settle();
  assert.deepEqual(fetched, [sfxUrl('end')]);
  assert.ok(a.unlocked());
  clock += 500; a.play('end');
  assert.equal(started.length, 2);
});

test('файли семплів на місці: кожен сигнал має свій .m4a з версією в імені, малий, ліцензія поруч', () => {
  const pub = join(import.meta.dirname, '../../public');
  assert.ok(existsSync(`${pub}/sfx/License.txt`));
  for (const sig of SIGNALS) {
    assert.match(sfxUrl(sig), /^\/sfx\/\w+\.v\d+\.m4a$/);
    const size = statSync(pub + sfxUrl(sig)).size;
    assert.ok(size > 1000 && size < 16000, `${sig}: ${size} Б`);
  }
});

test('feel: звук і вібрація сигналу разом; kb_vibrate і схована вкладка вібрацію вимикають; rate без випадкового зсуву', async () => {
  const a = await fresh(), felt: unknown[] = [];
  Object.defineProperty(navigator, 'vibrate', { value: (p: unknown) => { felt.push(p); return true; }, configurable: true });
  await a.unlock(); await settle();
  a.feel('snap', 1, 1.12);
  assert.equal(started[0].rate, 1.12);
  clock += 200; a.feel('stamp');
  clock += 200; a.feel('wood');
  assert.equal(started.length, 3);
  hidden = true; a.feel('end'); hidden = false;
  a.setStill(true); a.feel('end');
  assert.deepEqual(felt, [8, [18, 40, 30]]);
});

test('iPhone зупинив контекст посеред вечора (interrupted): слухач жестів живий, наступний тап знову кличе resume() і звук вертається', async () => {
  const a = await fresh('suspended'), taps: ((e: unknown) => void)[] = [];
  Object.assign(globalThis, { addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'pointerdown') taps.push(f); }, removeEventListener: (_t: string, f: unknown) => { taps.splice(0, taps.length, ...taps.filter((x) => x !== f)); } });
  const tap = async () => { for (const f of [...taps]) f({ isTrusted: true }); await settle(); };
  a.wakeOnGesture();
  await tap();
  assert.ok(a.unlocked());
  state = 'interrupted';
  await tap();
  assert.ok(a.unlocked(), 'контекст знову грає');
  a.play('knock');
  assert.equal(started.length, 1);
});
