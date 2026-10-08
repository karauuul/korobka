// Звуки столу, синтезовані через Web Audio, без аудіофайлів (spec 1.7).
export type Signal = 'whff' | 'thup' | 'snap' | 'wood' | 'stamp' | 'knock';

const KEY = 'kb_sound';
let ctx: AudioContext | null = null;
let out: GainNode;
let noise: AudioBuffer;
let last = 0;
let muted = (() => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } })();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(KEY, m ? 'off' : 'on'); } catch { /* сторінка працює і без сховища */ }
}

/** Викликати в першому обробнику тапу: створює й розблоковує AudioContext.
 *  resume() асинхронний (Safari), тож перший звук граємо після нього: unlock().then(() => play('whff')). */
export function unlock(): Promise<void> {
  if (!ctx) {
    // Без Web Audio (старий Safari, вимкнено приватністю) сайт мовчить, але кришка й фішки працюють
    try {
      ctx = new AudioContext();
      out = new GainNode(ctx, { gain: 0.35 });
      out.connect(ctx.destination);
      noise = new AudioBuffer({ length: ctx.sampleRate, sampleRate: ctx.sampleRate });
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      ctx = null;
      return Promise.resolve();
    }
  }
  return ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();
}

function env(c: AudioContext, t: number, peak: number, attack: number, dur: number) {
  const g = new GainNode(c, { gain: 0 });
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(out);
  return g;
}

function tone(c: AudioContext, t: number, hz: number, dur: number, peak: number) {
  const o = new OscillatorNode(c, { frequency: hz });
  o.connect(env(c, t, peak, 0.003, dur));
  o.start(t);
  o.stop(t + dur);
}

function hiss(c: AudioContext, t: number, dur: number, type: BiquadFilterType, hz: number, rate: number, peak: number, attack = 0.002) {
  const s = new AudioBufferSourceNode(c, { buffer: noise, playbackRate: rate });
  s.connect(new BiquadFilterNode(c, { type, frequency: hz })).connect(env(c, t, peak, attack, dur));
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur);
}

export function play(sig: Signal) {
  if (!ctx || muted || ctx.state !== 'running') return;
  if (document.hidden && sig !== 'knock') return;
  const now = performance.now();
  if (now - last < 120) return;
  last = now;
  const c = ctx, t = c.currentTime, r = 1 + (Math.random() * 2 - 1) * 0.04; // playbackRate ±4%
  switch (sig) {
    case 'whff': hiss(c, t, 0.25, 'lowpass', 900 * r, r, 0.5, 0.12); break;
    case 'thup': tone(c, t, 90 * r, 0.09, 0.9); hiss(c, t, 0.05, 'lowpass', 400 * r, r, 0.25); break;
    case 'snap': hiss(c, t, 0.02, 'highpass', 3000 * r, r, 0.6); break;
    case 'wood': tone(c, t, (1100 + Math.random() * 300) * r, 0.04, 0.4); tone(c, t, 180 * r, 0.03, 0.7); break;
    case 'stamp': hiss(c, t, 0.06, 'lowpass', 180 * r, r, 1); hiss(c, t, 0.006, 'highpass', 2000 * r, r, 0.5); break;
    case 'knock': tone(c, t, 660 * r, 0.06, 0.8); tone(c, t + 0.12, 880 * r, 0.06, 0.8); break;
  }
}
