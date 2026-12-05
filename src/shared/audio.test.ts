import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNALS } from './audio.ts';
import { synth } from './sfx.ts';

// Мок Web Audio: лічить запущені джерела, їхній playbackRate і гучність, через яку вони йдуть
type Node = { gain: { value: number }; connect(to: unknown): void; to?: unknown };
let started: { rate: number; vol: number }[] = [];
let state: 'running' | 'suspended' = 'running';
class FakeCtx {
  sampleRate = 48000;
  destination = {};
  get state() { return state; }
  resume() { return new Promise<void>((r) => setTimeout(() => { state = 'running'; r(); }, 5)); }
  createGain(): Node { const g: Node = { gain: { value: 1 }, connect(to) { g.to = to; } }; return g; }
  createBuffer(_ch: number, n: number) { const d = new Float32Array(n); return { getChannelData: () => d }; }
  createBufferSource() {
    let to: Node | undefined;
    const s = { buffer: null, playbackRate: { value: 1 }, connect(x: Node) { to = x; }, start() {
      let vol = 1;
      for (let n = to; n?.gain; n = n.to as Node | undefined) vol *= n.gain.value;
      started.push({ rate: s.playbackRate.value, vol });
    } };
    return s;
  }
}
let clock = 0, hidden = false;
Object.assign(globalThis, { AudioContext: FakeCtx, document: { get hidden() { return hidden; } } });
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });

let n = 0;
/** Свіжий модуль на кожен тест: контекст, тротлінг і кеш буферів у ньому модульні. */
async function fresh(s: typeof state = 'running') {
  started = []; clock = 1000; hidden = false; state = s;
  const a: typeof import('./audio.ts') = await import(`./audio.ts?n=${n++}`);
  return a;
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('до першого жесту тиша, після нього звук через майстер .35 з playbackRate ±4%', async () => {
  const a = await fresh();
  a.play('wood');
  assert.equal(started.length, 0);
  await a.unlock();
  await settle();   // чанк синтезу
  assert.ok(a.unlocked());
  for (let i = 0; i < 20; i++) { clock += 200; a.play('wood'); }
  assert.equal(started.length, 20);
  for (const s of started) {
    assert.ok(Math.abs(s.vol - 0.35) < 1e-9);
    assert.ok(s.rate >= 0.96 && s.rate <= 1.04);
  }
  assert.ok(new Set(started.map((s) => s.rate)).size > 1);
});

test('не частіше одного звуку на 120 мс, knock проходить завжди', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  a.play('snap');
  clock += 60; a.play('wood');
  assert.equal(started.length, 1);
  clock += 10; a.play('knock');
  assert.equal(started.length, 2);
  clock += 100; a.play('tick');   // 100 мс після knock
  assert.equal(started.length, 2);
  clock += 20; a.play('tick');
  assert.equal(started.length, 3);
});

test('прихована вкладка: лише knock', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  hidden = true;
  for (const s of a.SIGNALS) { clock += 500; a.play(s); }
  assert.equal(started.length, 1);
});

test('вимкнений звук мовчить, гучність vol множиться на майстер', async () => {
  const a = await fresh();
  await a.unlock(); await settle();
  a.setMuted(true);
  a.play('knock');
  assert.equal(started.length, 0);
  a.setMuted(false);
  a.play('tick', 0.5);
  assert.ok(Math.abs(started[0].vol - 0.175) < 1e-9);
});

test('звук з першого тапу грає, щойно контекст прокинувся', async () => {
  const a = await fresh('suspended');
  void a.unlock();
  a.play('wood');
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
    a.play('wood');
    await settle();
    assert.equal(started.length, 0);
    void a.unlock();   // другий жест
    clock += 200;
    a.play('wood');
    await settle();
    assert.equal(calls, 2);
    assert.equal(started.length, 1);
  } finally { FakeCtx.prototype.resume = orig; }
});

test('синтез: без кліку на краях, без DC, пік у межах, без NaN', () => {
  for (const sig of SIGNALS) for (const sr of [8000, 16000, 44100, 48000]) {
    const s = synth(sig, sr);
    let peak = 0, sum = 0;
    for (const x of s) { assert.ok(Number.isFinite(x), sig); peak = Math.max(peak, Math.abs(x)); sum += x; }
    assert.ok(Math.abs(s[0]) < 0.01 && Math.abs(s.at(-1)!) < 1e-4, `${sig}: край`);
    assert.ok(Math.abs(sum / s.length) < 1e-3, `${sig}: DC`);
    assert.ok(peak > 0.3 && peak <= 0.9 + 1e-6, `${sig}: пік ${peak}`);
    assert.ok(s.length / sr <= 0.5, `${sig}: довжина`);
  }
});
