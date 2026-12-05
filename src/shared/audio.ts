// Звуки столу (spec v1 1.7): сухі, близькі, тихі. Папір, картон, дерево, штамп; без музики, біпів і реверберації.
// Синтез у рантаймі без аудіофайлів: кожен сигнал один раз рахується семплами (sfx.ts, лінивий чанк з першим жестом; той
// самий код рендерить WAV для перевірки) в AudioBuffer і грає через AudioBufferSourceNode з playbackRate ±4%. Майстер-гучність .35,
// не частіше одного звуку на 120 мс (knock проходить завжди), у прихованій вкладці грає лише knock.
//
// Який сигнал на яку подію (нова гра бере звідси, а не вигадує свій):
//   whff     аркуш виїхав: велика шторка відкрилась (правила, профіль, список), нова підказка лягла на смугу
//   thup     аркуш ліг назад: велика шторка закрилась
//   snap     картку чи плитку перевернуто (відкриття слова, роль показано)
//   wood     дерев’яний предмет: натиск на плиту гри, голос чи жетон ліг на місце
//   tick     легкий дотик фішкою: своя мітка, реакція, вибір без наслідків
//   stamp    вердикт: правильний код кімнати, чорна картка, вирок
//   knock    твій хід (єдиний, що грає в прихованій вкладці)
//   tuk      хтось прийшов, нове повідомлення в чаті
//   shuffle  картон: кришка коробки, запуск гри
//   end      кінець партії, усім однаково: три дерев’яні удари вгору
// Приклад гри зі своїми точками звуку: src/games/masks/sfx.ts (кілька подій однієї пачки логу розведено на 140 мс).
// Сигнали однакові для всіх ролей. Виклик: play('snap'); тихіше: play('tick', .5). Жодних звуків на hover і звичайних кнопках.
const KEY = 'kb_sound';
let ctx: AudioContext | null = null;
let out: GainNode;
let waking: Promise<void> | null = null;
let kit: typeof import('./sfx.ts') | null = null, loading: Promise<void> | null = null;
let muted = (() => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } })();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(KEY, m ? 'off' : 'on'); } catch { /* сторінка працює і без сховища */ }
  if (!m) void unlock();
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

/** AudioContext уже грає й синтез приїхав: жести більше не потрібні. */
export const unlocked = () => ctx?.state === 'running' && !!kit;

function ensureCtx(): boolean {
  if (ctx) return true;
  // Без Web Audio (старий Safari, вимкнено приватністю) сайт мовчить
  try {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.35;
    out.connect(ctx.destination);
    return true;
  } catch {
    ctx = null;
    return false;
  }
}

/** Створює AudioContext наперед у простої (він стоїть suspended до жесту), щоб перший тап не чекав синхронного запуску аудіосистеми. */
export function warmAudio() {
  if (!muted && !ctx) ensureCtx();
}

/** Викликати синхронно в обробнику жесту (тап чи клавіша): створює, якщо ще немає, і розблоковує AudioContext (Safari дозволяє лише з жесту). */
export function unlock(): Promise<void> {
  if (!ensureCtx()) return Promise.resolve();
  const c = ctx!;
  // синтез окремим чанком: головна до першого жесту його не вантажує
  loading ??= import('./sfx.ts').then((m) => { kit = m; warm(0); }, () => { loading = null; });
  if (c.state !== 'suspended') return Promise.resolve();
  // resume() у кожному жесті, поки контекст не грає: жест без активації (модифікатор, Safari) лишає попередній завислим
  const w: Promise<void> = waking = c.resume().catch(() => {}).finally(() => { if (waking === w) waking = null; });
  return w;
}

/** Перший жест на сторінці розблоковує звук; слухач живе, доки контекст не запрацює (перший жест міг не розблокувати).
 *  Capture і синхронно: обробник тапу, що грає звук, іде вже після unlock(). */
export function wakeOnGesture() {
  const ts = ['pointerdown', 'keydown'];
  const wake = (e: Event) => {
    if (e.isTrusted) void unlock().then(() => { if (unlocked()) for (const t of ts) removeEventListener(t, wake, true); });
  };
  for (const t of ts) addEventListener(t, wake, true);
}

// ---------- відтворення ----------
export const SIGNALS = ['whff', 'thup', 'snap', 'wood', 'tick', 'stamp', 'knock', 'tuk', 'shuffle', 'end'] as const;
export type Signal = typeof SIGNALS[number];
const bufs = new Map<Signal, AudioBuffer>();
let last = -1e9;
const now = () => performance.now();

function bufOf(sig: Signal): AudioBuffer {
  const c = ctx!;
  let buf = bufs.get(sig);
  if (!buf) {
    const s = kit!.synth(sig, c.sampleRate);
    buf = c.createBuffer(1, s.length, c.sampleRate);
    buf.getChannelData(0).set(s);
    bufs.set(sig, buf);
  }
  return buf;
}
/** Буфери наперед, по одному між кадрами: синтез не стоїть посеред обробника події чи перевороту плитки. */
function warm(i: number) {
  if (i < SIGNALS.length) setTimeout(() => { bufOf(SIGNALS[i]); warm(i + 1); }, 16);
}

function fire(sig: Signal, vol: number) {
  const c = ctx!, buf = bufOf(sig);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * 0.04;   // ±4%: той самий звук двічі не однаковий
  let to: AudioNode = out;
  if (vol < 1) {
    const g = c.createGain();
    g.gain.value = vol;
    g.connect(out);
    to = g;
  }
  src.connect(to);
  src.start();
}

/** Звук події. Мовчить без розблокованого контексту, з вимкненим звуком, у прихованій вкладці (крім knock) і частіше 120 мс.
 *  Сигнал з першого ж тапу (контекст прокидається, синтез ще в дорозі) грає, щойно обидва готові, якщо встигли за 300 мс. */
export function play(sig: Signal, vol = 1) {
  (globalThis as { __sfx?: string[] }).__sfx?.push(sig);   // e2e-шпигун
  if (!ctx || muted || (sig !== 'knock' && typeof document !== 'undefined' && document.hidden)) return;
  const t = now();
  if (sig !== 'knock' && t - last < 120) return;
  last = t;
  if (ctx.state === 'running' && kit) return fire(sig, vol);
  void Promise.all([waking, loading]).then(() => { if (ctx?.state === 'running' && kit && now() - t < 300 && !muted) fire(sig, vol); });
}
