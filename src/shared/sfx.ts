// Синтез звуків столу (spec v1 1.7) семплами: чиста функція, той самий код грає в браузері (audio.ts кладе семпли в AudioBuffer)
// і рендерить WAV для перевірки на Node. Окремий чанк: вантажиться з першим жестом, а не з головною.
import type { Signal } from './audio.ts';

type Voice = (b: Float32Array, at: number) => void;
let SR = 48000;
/** Затухаючий тон (мода тіла): атака a с, спад tau с, висота з’їжджає з f·(1+drop) до f за ~15 мс (удар пружить). */
const ring = (f: number, tau: number, amp: number, drop = 0, a = 0.0015): Voice => (b, at) => {
  if (f * (1 + drop) > 0.45 * SR) return;   // вище Найквіста (гарнітура на 8–16 кГц) лише спотворення
  let ph = 0;
  const n = Math.min(b.length - at | 0, tau * 7 * SR | 0);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += 2 * Math.PI * f * (1 + drop * Math.exp(-t / 0.015)) / SR;
    b[at + i] += amp * (1 - Math.exp(-t / a)) * Math.exp(-t / tau) * Math.sin(ph);
  }
};
/** Шум через смуговий фільтр (два біквади RBJ поспіль, схили 12 дБ/окт, тож без піску вгорі): f(t) частота, q, атака a,
 *  спад tau, grain нерівна зернистість (волокна паперу, картону). */
const hiss = (f: (t: number) => number, q: number, tau: number, amp: number, a = 0.001, grain = 0, len = tau * 7): Voice => (b, at) => {
  const z = [0, 0, 0, 0, 0, 0, 0, 0];
  let b0 = 0, a1 = 0, a2 = 0, g = 1, gt = 1;
  const n = Math.min(b.length - at | 0, len * SR | 0);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if (i % 32 === 0) {
      const w = 2 * Math.PI * Math.min(f(t), 0.45 * SR) / SR, al = Math.sin(w) / (2 * q), a0 = 1 + al;
      b0 = al / a0; a1 = -2 * Math.cos(w) / a0; a2 = (1 - al) / a0;
      if (i % 256 === 0) gt = 1 - grain * Math.random();
    }
    g += (gt - g) * 0.004;
    let x = Math.random() * 2 - 1;
    for (let k = 0; k < 8; k += 4) {
      const y = b0 * x - b0 * z[k + 1] - a1 * z[k + 2] - a2 * z[k + 3];
      z[k + 1] = z[k]; z[k] = x; z[k + 3] = z[k + 2]; z[k + 2] = y; x = y;
    }
    b[at + i] += amp * g * (1 - Math.exp(-t / a)) * Math.exp(-t / tau) * x;
  }
};
const at = (s: number, ...vs: Voice[]): Voice => (b, o) => { for (const v of vs) v(b, o + s * SR); };
/** Дерев’яний удар: моди бруска 1 : 2.76 : 5.4 (верхні гаснуть швидше) і тіло стола; торкання це 3 мс шуму. */
const knock = (f: number, amp: number, tau = 0.03): Voice => at(0, ring(f, tau, amp, 0.04, 4e-4), ring(f * 2.76, tau / 3, amp * 0.45, 0.02, 3e-4),
  ring(f * 5.4, tau / 6, amp * 0.2, 0, 2e-4), ring(f / 3.1, tau * 0.7, amp * 0.6, 0.3), hiss(() => f * 2, 0.6, 0.004, amp * 3, 3e-4));

/** Рецепти: [тривалість с, пік, голоси]. Пік вирівнює гучність на слух: шум голосніший за тон того самого піку. */
const RECIPES: Record<Signal, [number, number, Voice[]]> = {
  whff: [0.34, 0.42, [
    hiss((t) => 500 + 1100 * Math.sin(Math.PI * Math.min(t / 0.3, 1)), 0.7, 0.09, 1, 0.08, 0.5, 0.33),
    hiss(() => 320, 0.7, 0.08, 0.6, 0.06, 0.3),
  ]],
  thup: [0.16, 0.6, [ring(115, 0.03, 0.18, 0.5), ring(380, 0.012, 0.2, 0.1), hiss(() => 520, 0.6, 0.022, 3, 0.002)]],
  snap: [0.08, 0.7, [hiss(() => 2300, 0.8, 0.005, 1, 0.0005), at(0.016, hiss(() => 1100, 0.7, 0.008, 0.6, 0.0008), ring(420, 0.008, 0.08))]],
  wood: [0.12, 0.9, [knock(1250, 1, 0.014)]],
  tick: [0.06, 0.6, [knock(1900, 1, 0.008)]],
  stamp: [0.2, 0.9, [ring(82, 0.03, 0.2, 0.9), ring(480, 0.018, 0.5, 0.15), hiss(() => 380, 0.7, 0.025, 3.5, 0.0015), hiss(() => 2600, 1, 0.002, 1, 0.0004)]],
  knock: [0.26, 0.9, [knock(660, 1, 0.03), at(0.12, knock(880, 1, 0.03))]],
  tuk: [0.14, 0.6, [knock(520, 1, 0.025)]],
  shuffle: [0.38, 0.6, [
    hiss((t) => 800 + 700 * t / 0.25, 0.9, 0.12, 3, 0.03, 0.75, 0.25),
    at(0.24, ring(150, 0.03, 0.15, 0.4), hiss(() => 600, 0.7, 0.02, 2.5, 0.002)),
  ]],
  end: [0.5, 0.7, [knock(740, 1, 0.035), at(0.11, knock(860, 1, 0.035)), at(0.22, knock(1080, 1, 0.045))]],
};

/** Семпли сигналу з частотою sr: без DC (фільтр 30 Гц), м’який вхід і хвіст, пік рецепта. */
export function synth(sig: Signal, sr: number): Float32Array {
  SR = sr;
  const [dur, peak, vs] = RECIPES[sig], b = new Float32Array(dur * sr | 0);
  for (const v of vs) v(b, 0);
  let px = 0, py = 0, m = 0;
  const k = 1 - 2 * Math.PI * 30 / sr, fade = 0.012 * sr;
  for (let i = 0; i < b.length; i++) {
    py = b[i] - px + k * py; px = b[i]; b[i] = py;
    m = Math.max(m, Math.abs(py));
  }
  for (let i = 0; i < b.length; i++) {
    const end = b.length - 1 - i;
    b[i] *= peak / (m || 1) * (end < fade ? 0.5 - 0.5 * Math.cos(Math.PI * end / fade) : 1);
  }
  return b;
}
