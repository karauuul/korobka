// Звуки столу (spec v1 1.7): записані семпли CC0 з паків Kenney (Casino Audio, Impact Sounds), public/sfx/<сигнал>.v1.m4a, ліцензія
// поруч. Моно AAC, пік кожного файлу -16 dBFS, тиша на початку обрізана (і ще раз на декодованому буфері: затримка енкодера).
// Вантажаться всі разом з першим жестом (fetch + decodeAudioData), кешуються назавжди (версія в імені). Майстер MASTER, поверх нього
// множник сигналу VOL (≤1), playbackRate ±4%, не частіше одного звуку на 120 мс (knock проходить завжди), у прихованій вкладці лише knock.
// Правило: краще тихо й рідко, ніж часто. Жодних звуків на шторках, hover, звичайних кнопках, своїх мітках, голосах і реакціях.
//
// Який сигнал на яку подію (нова гра бере звідси, а не вигадує свій):
//   knock    твій хід: два легкі удари по дереву (attention.ts; єдиний, що грає в прихованій вкладці)
//   snap     карту відкрито: слово в Кодових іменах, маски в Балу, усі картки Змовника, роль у «Хто я?» без вгадування
//   stamp    вердикт: фішку поставлено (чорна картка, вирок Змовника, «Хто я?» вгадано, правильний код кімнати на головній)
//   end      кінець партії, усім однаково: три легкі удари вгору
//   shuffle  роздача: партія почалась (віяло карт)
//   tuk      чуже повідомлення в чаті, тихо (картку підсунули); своє мовчить
//   wood     натиск на плиту гри на головній (один легкий тук)
// Виклик: play('snap'); тихіше: play('snap', .5); з вібрацією: feel('snap'). Точки звуку ігор: src/games/*/sfx.ts, sound.ts.
const KEY = 'kb_sound';
let ctx: AudioContext | null = null;
let out: GainNode;
let waking: Promise<void> | null = null;
let loading: Promise<void> | null = null;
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
/** Вібрація в мс або візерунком [удар, пауза, удар]; мовчить з вимкненим kb_vibrate і там, де її немає (iPhone). */
export function buzz(ms: number | number[]) { if (!still) navigator.vibrate?.(ms); }

/** AudioContext уже грає й усі семпли декодовано: жести більше не потрібні. */
export const unlocked = () => ctx?.state === 'running' && bufs.size === SIGNALS.length;

function ensureCtx(): boolean {
  if (ctx) return true;
  // Без Web Audio (старий Safari, вимкнено приватністю) сайт мовчить
  try {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = MASTER;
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
export function unlock(after?: Promise<unknown>): Promise<void> {
  if (!ensureCtx()) return Promise.resolve();
  const c = ctx!;
  // семпли з першим жестом: головна до нього їх не вантажує; якщо щось не приїхало, наступний жест довантажить
  // Жест одразу дає Safari активацію. На запрошенні сім файлів чекають на модуль столу, щоб не затримувати вхід.
  loading ??= (after ? after.then(() => fetchAll(c)) : fetchAll(c)).then((ok) => { if (!ok) loading = null; });
  if (c.state === 'running' || c.state === 'closed') return Promise.resolve();   // на iPhone після блокування чи дзвінка це 'interrupted'
  // resume() у кожному жесті, поки контекст не грає: жест без активації (модифікатор, Safari) лишає попередній завислим
  const w: Promise<void> = waking = c.resume().catch(() => {}).finally(() => { if (waking === w) waking = null; });
  return w;
}

/** Перший жест на сторінці розблоковує звук; слухач живе весь вечір: перший жест міг не розблокувати, а блокування екрана чи дзвінок
 *  на iPhone зупиняють контекст, і сам він не вертається. Capture і синхронно: обробник тапу, що грає звук, іде вже після unlock(). */
export function wakeOnGesture(after?: Promise<unknown>) {
  const ts = ['pointerdown', 'keydown'];
  const wake = (e: Event) => {
    if (e.isTrusted && !muted && !unlocked()) void unlock(after);
  };
  for (const t of ts) addEventListener(t, wake, true);
}

// ---------- відтворення ----------
export const SIGNALS = ['knock', 'snap', 'stamp', 'end', 'shuffle', 'tuk', 'wood'] as const;
export type Signal = typeof SIGNALS[number];
/** Майстер-гучність: файли мають пік -16 dBFS, тож пік на виході теж -16 (запас від кліпінгу й на накладання), а за RMS приблизно на 6 дБ
 *  тихіше за синтез, що був до семплів. .3 давало «твій хід» близько -44 dBFS RMS: у гомоні його не чути. Уся гучність сайту тут. */
export const MASTER = 1;
/** Множник сигналу поверх майстра: «твій хід» і вердикт найчутніші, чат найтихіший. */
export const VOL: Record<Signal, number> = { knock: 1, stamp: 1, end: 0.9, snap: 0.8, shuffle: 0.7, wood: 0.6, tuk: 0.5 };
/** Шлях семпла: версія в імені, сервер віддає його immutable (src/server/main.ts); новий звук це нова версія. */
export const sfxUrl = (sig: Signal) => `/sfx/${sig}.v1.m4a`;

type Buf = { buf: AudioBuffer; at: number };
const bufs = new Map<Signal, Buf>();
let last = -1e9;
const now = () => performance.now();

/** Перший семпл над -40 дБ від піку мінус 1 мс: MP3 і AAC додають тишу енкодера, і декодери прибирають її по-різному. */
function lead(b: AudioBuffer): number {
  const d = b.getChannelData(0);
  let pk = 0;
  for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  const thr = pk * 0.01;
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > thr) return Math.max(0, i / b.sampleRate - 0.001);
  return 0;
}
/** Усі семпли паралельно; true, якщо декодовано всі (інакше наступний жест довантажить відсутні). */
async function fetchAll(c: AudioContext): Promise<boolean> {
  const got = await Promise.all(SIGNALS.map(async (sig) => {
    if (bufs.has(sig)) return true;
    try {
      const r = await fetch(sfxUrl(sig));
      if (!r.ok) return false;
      const buf = await c.decodeAudioData(await r.arrayBuffer());
      bufs.set(sig, { buf, at: lead(buf) });
      return true;
    } catch { return false; }
  }));
  return got.every(Boolean);
}

function fire(sig: Signal, vol: number, rate: number) {
  const c = ctx!, b = bufs.get(sig);
  if (!b) return;
  const src = c.createBufferSource();
  src.buffer = b.buf;
  src.playbackRate.value = rate === 1 ? 1 + (Math.random() * 2 - 1) * 0.04 : rate;   // ±4%: той самий звук двічі не однаковий; висоту серії не збиваємо
  const g = c.createGain();
  g.gain.value = Math.min(1, VOL[sig] * vol);
  g.connect(out);
  src.connect(g);
  src.start(0, b.at);
}

/** Звук події. Мовчить без розблокованого контексту, з вимкненим звуком, у прихованій вкладці (крім knock) і частіше 120 мс.
 *  rate: висота (серія влучань 1, 1.06, 1.12, 1.19).
 *  Сигнал з першого ж тапу (контекст прокидається, семпли ще в дорозі) грає, щойно обидва готові, якщо встигли за 300 мс. */
export function play(sig: Signal, vol = 1, rate = 1) {
  (globalThis as { __sfx?: string[] }).__sfx?.push(sig);   // e2e-шпигун
  if (!ctx || muted || (sig !== 'knock' && typeof document !== 'undefined' && document.hidden)) return;
  const t = now();
  if (sig !== 'knock' && t - last < 120) return;
  last = t;
  if (ctx.state === 'running' && bufs.has(sig)) return fire(sig, vol, rate);
  void Promise.all([waking, loading]).then(() => { if (ctx?.state === 'running' && now() - t < 300 && !muted) fire(sig, vol, rate); });
}

const HAPTIC: Partial<Record<Signal, number | number[]>> = { snap: 8, stamp: [18, 40, 30], end: [14, 40, 14] };
/** Подія, яку чути й відчути: play і вібрація цього сигналу одним викликом (вимкнений звук її не глушить, схована вкладка так). */
export function feel(sig: Signal, vol = 1, rate = 1) {
  play(sig, vol, rate);
  const h = HAPTIC[sig];
  if (h && !document.hidden) buzz(h);
}
