// Один сигнал «твій хід» (spec v2 В13), синтез через Web Audio, без аудіофайлів.
const KEY = 'kb_sound';
let ctx: AudioContext | null = null;
let out: GainNode;
let muted = (() => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } })();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(KEY, m ? 'off' : 'on'); } catch { /* сторінка працює і без сховища */ }
  for (const f of mutedSubs) f();
}
const mutedSubs = new Set<() => void>();
/** Перемикачі звуку (шапка, профіль, клавіша) бачать зміну одне одного. */
export function onMuted(f: () => void) {
  mutedSubs.add(f);
  return () => { mutedSubs.delete(f); };
}

// Вібрація «твій хід» (р. 27): перемикач у профілі на телефоні, той самий localStorage між головною й кімнатою
const VIB = 'kb_vibrate';
let still = (() => { try { return localStorage.getItem(VIB) === 'off'; } catch { return false; } })();
export const canVibrate = () => typeof navigator !== 'undefined' && 'vibrate' in navigator;
export const isStill = () => still;
export function setStill(v: boolean) {
  still = v;
  try { localStorage.setItem(VIB, v ? 'off' : 'on'); } catch { /* без сховища лише до перезавантаження */ }
}
export function buzz(ms: number) { if (!still) navigator.vibrate?.(ms); }

/** AudioContext уже грає: жести більше не потрібні. */
export const unlocked = () => ctx?.state === 'running';

/** Викликати синхронно в обробнику жесту (тап чи клавіша): створює й розблоковує AudioContext (Safari дозволяє лише з жесту). */
export function unlock(): Promise<void> {
  if (!ctx) {
    // Без Web Audio (старий Safari, вимкнено приватністю) сайт мовчить
    try {
      ctx = new AudioContext();
      out = new GainNode(ctx, { gain: 0.35 });
      out.connect(ctx.destination);
    } catch {
      ctx = null;
      return Promise.resolve();
    }
  }
  return ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();
}

function tone(c: AudioContext, t: number, hz: number) {
  const g = new GainNode(c, { gain: 0 });
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.8, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  g.connect(out);
  const o = new OscillatorNode(c, { frequency: hz });
  o.connect(g);
  o.start(t);
  o.stop(t + 0.06);
}

export type Signal = 'knock';

/** «Твій хід»: два короткі тони. Сигнатура play(sig) лишилась від шести сигналів v1, тож виклики не змінюються. */
export function play(_sig: Signal) {
  if (!ctx || muted || ctx.state !== 'running') return;
  const t = ctx.currentTime, r = 1 + (Math.random() * 2 - 1) * 0.04; // ±4%
  tone(ctx, t, 660 * r);
  tone(ctx, t + 0.12, 880 * r);
}
