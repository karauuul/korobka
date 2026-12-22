// «Твій хід» (spec v1 4.7 п. 15, 4.8, 5.6; v2 В13): стук і вібрація раз на хід, мітка прихованої вкладки, екран не гасне під час сесії.
// Стежить оболонка кімнати за знімком сесії, а не екран гри: «← Кімната» посеред партії гру демонтує, а хід іде далі.
// Гра дає лише чисту функцію з view (реєстр у room/games.ts); заголовок і favicon пише один ефект Room.tsx (useTab).
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { buzz, play } from './audio.ts';

/** Що оболонці треба знати про знімок гри: номер ходу (росте в межах сесії), чи чекають на мене, чи партія скінчилась. */
export type Turn = { turn: number; mine: boolean; over: boolean };
export type Now = Turn & { sid: string; epoch: number };
export type Seen = Now & { rang: number | null };

/** Чистий крок сигналу. Перший знімок сесії лише запам’ятовується; хід, що вже мій на ту мить, своє відстукав.
 *  Перший знімок після перепідключення (інша epoch) теж мовчить, але пам’ять про відстуканий хід лишається: роль, яку хост
 *  забрав і повернув у тому самому ході, вдруге не стукає, навіть коли між цим обірвався сокет. Кінець лише позначає вкладку. */
export function cue(prev: Seen | null, now: Now): { seen: Seen; knock: boolean; ended: boolean } {
  const same = prev?.sid === now.sid;
  if (!prev || !same || prev.epoch !== now.epoch) {
    const rang = now.mine ? now.turn : same ? prev!.rang : null;
    return { seen: { ...now, rang }, knock: false, ended: false };
  }
  const knock = now.mine && prev.rang !== now.turn;
  return { seen: { ...now, rang: knock ? now.turn : prev.rang }, knock, ended: now.over && !prev.over };
}

// ---------- перепідключення: net кличе rebase() перед першим знімком нового сокета ----------
let epoch = 0;
export const rebase = () => void epoch++;
/** Номер сокета: екран гри рухається від подій лише між знімками того самого (перший знімок нового без руху). */
export const epochNow = () => epoch;

// ---------- мітка вкладки й світіння: маленький стор модуля ----------
export type Flag = 'turn' | 'over' | null;
let flag: Flag = null, glowN = 0;
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };
function setFlag(f: Flag) {
  if (f === flag) return;
  flag = f;
  emit();
}
const subscribe = (f: () => void) => {
  subs.add(f);
  document.addEventListener('visibilitychange', f);
  return () => { subs.delete(f); document.removeEventListener('visibilitychange', f); };
};

/** Яка мітка лишається після знімка (null: сесії немає). «Твій хід» живе, доки чекають на мене, «Кінець» доки фаза over:
 *  реванш, повернення в лобі чи закриття сесії її знімають, навіть коли вкладка так і лишилась схованою. */
export function keep(f: Flag, t: Turn | null): Flag {
  if (f === 'turn') return t?.mine ? f : null;
  if (f === 'over') return t?.over ? f : null;
  return null;
}

/** Для оболонки: мітка, яку зараз показати в заголовку й favicon. Видима вкладка мітки не має, повернення її скидає. */
export function useTab(): Flag {
  const f = useSyncExternalStore(subscribe, () => (document.hidden ? flag : null));
  useEffect(() => {
    const vis = () => { if (!document.hidden) setFlag(null); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, []);
  return f;
}

// пам’ять сигналу живе поза React: оболонка одна на сторінку, а сесія переживає і «← Кімната», і перепідключення
let seen: Seen | null = null;

/** Стук, що чекає, доки плитка ляже: хід, за який він винен, і чи ще винні звук з вібрацією (чи лише світіння). */
export type Owed = { now: Now; buzz: boolean } | null;
/** Чистий крок воріт стуку. Поки екран гри їх тримає (плитка перевертається), стук чекає, інакше вібрація й світіння
 *  випередили б колір плитки. Борг живе, лише доки знімок той самий хід тієї самої сесії й сокета, мій і не кінчений:
 *  новий знімок інакше його знімає, свіжий стук заміняє. Прихована вкладка звук, вібрацію й мітку не тримає (перевороту
 *  не видно), а світіння чекає: повернення у вкладку посеред перевороту інакше показало б його раніше за колір плитки. */
export function gateStep(owed: Owed, now: Now | null, knock: boolean, gate: { held: boolean; hidden: boolean }): { owed: Owed; buzz: boolean; glow: boolean } {
  let o = owed && now && now.mine && !now.over && owed.now.sid === now.sid && owed.now.epoch === now.epoch && owed.now.turn === now.turn ? owed : null;
  if (knock && now) o = { now, buzz: true };
  if (!o) return { owed: null, buzz: false, glow: false };
  if (!gate.held) return { owed: null, buzz: o.buzz, glow: true };
  if (gate.hidden && o.buzz) return { owed: { ...o, buzz: false }, buzz: true, glow: false };
  return { owed: o, buzz: false, glow: false };
}
let held = false, owed: Owed = null;
function hold(on: boolean) {
  if (held === on) return;
  held = on;
  emit();
}
/** Ворота для оболонки: 0 відчинені, 1 зачинені, 2 зачинені в прихованій вкладці. Зміна перезапускає ефект сигналу. */
const gateNow = () => (!held ? 0 : document.hidden ? 2 : 1);
/** Для екрана гри: поки on, стук оболонки чекає; on=false чи демонтаж екрана його відпускають. Layout-ефект дитини
 *  спрацьовує раніше за ефект оболонки в тому самому коміті, тож знімок, що почав переворот, уже стукає в зачинені ворота.
 *  Відпущені ворота лише будять оболонку: борг перевіряє її ефект уже з останнім знімком. */
export function useCueHold(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    hold(true);
    return () => hold(false);
  }, [on]);
}

/** Для оболонки: value таким, яким його вже показав екран гри: доки той тримає ворота (useCueHold), попереднє. Ворота зачиняє
 *  layout-ефект гри в тому самому коміті, тож новий знімок ще до першого кадру вертається до того, що було видно. */
export function useShown<T>(value: T): T {
  const shut = useSyncExternalStore(subscribe, () => held);
  const [shown, setShown] = useState(value);
  useLayoutEffect(() => { if (!held) setShown(value); }, [value, shut]);
  return shut ? shown : value;
}

/** Для оболонки: стук, вібрація, мітка й світіння за знімком живої сесії, що б не було на екрані. */
export function useTurnSignal(sid: string | null, t: Turn | null) {
  const e = epoch;
  const g = useSyncExternalStore(subscribe, gateNow);
  useEffect(() => {
    const now = sid !== null && t !== null ? { ...t, sid, epoch: e } : null;
    let knock = false;
    if (now) {
      const r = cue(seen, now);   // той самий знімок удруге не стукає, тож ефект можна перезапускати воротами
      seen = r.seen;
      knock = r.knock;
      if (r.ended && document.hidden) setFlag('over');
    }
    const s = gateStep(owed, now, knock, { held, hidden: document.hidden });
    owed = s.owed;
    if (s.buzz) {
      play('knock');
      buzz(30);
      if (document.hidden) setFlag('turn');
    }
    if (s.glow) {
      glowN++;
      emit();
    }
    setFlag(keep(flag, now ? t : null));
  }, [sid, t?.turn, t?.mine, t?.over, e, g]);
}

/** Для екрана гри: номер імпульсу на 1.5 с після стуку (світіння смуги), інакше 0. Номер новий на кожен стук,
 *  тож екран може перезапустити анімацію, не перемонтовуючи смугу. Стук до монтування екрана не світить. */
export function useGlow(): number {
  const n = useSyncExternalStore(subscribe, () => glowN);
  const first = useRef(n);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (n === first.current) return;
    setLit(true);
    const id = setTimeout(() => setLit(false), 1500);
    return () => clearTimeout(id);
  }, [n]);
  return lit ? n : 0;
}

// ---------- Wake Lock ----------
type Sentinel = { released: boolean; release(): Promise<void> };
type Locks = { request(type: 'screen'): Promise<Sentinel> };

/** Тримач екрана: один запит у польоті; виклик під час запиту повторюється після нього; результат після stop() звільняється. */
export function holdScreen(wl: Locks, hidden: () => boolean) {
  let lock: Sentinel | null = null, asking = false, again = false, dead = false;
  const ask = () => {
    if (dead || hidden() || (lock && !lock.released)) return;
    if (asking) return void (again = true);
    asking = true;
    const done = () => {
      asking = false;
      if (again) {
        again = false;
        ask();
      }
    };
    wl.request('screen').then((l) => {
      if (dead) void l.release().catch(() => {});
      else lock = l;
      done();
    }, done);
  };
  const stop = () => {
    dead = true;
    void lock?.release().catch(() => {});
    lock = null;
  };
  return { ask, stop };
}

/** Екран не гасне, поки йде сесія. Браузер знімає блокування, коли вкладка ховається, тож повертаючись просимо знову.
 *  Без API (старий Safari, Firefox) і на відмову мовчки нічого. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    const h = holdScreen(navigator.wakeLock, () => document.hidden);
    h.ask();
    document.addEventListener('visibilitychange', h.ask);
    return () => {
      document.removeEventListener('visibilitychange', h.ask);
      h.stop();
    };
  }, [on]);
}
