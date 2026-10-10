// «Твій хід» (spec v1 4.7 п. 15, 4.8, 5.6; v2 В13): стук і вібрація раз на хід, мітка прихованої вкладки, екран не гасне під час сесії.
// Стежить оболонка кімнати за знімком сесії, а не екран гри: «← Кімната» посеред партії гру демонтує, а хід іде далі.
// Гра дає лише чисту функцію з view (реєстр у room/games.ts); заголовок і favicon пише один ефект Room.tsx (useTab).
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { play } from './audio.ts';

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

/** Ворота стуку: поки екран гри їх тримає (плитка перевертається), стук чекає й лунає, коли їх відпустять; інакше вібрація
 *  й світіння випередили б колір плитки. Прихована вкладка не чекає: перевороту не видно, а таймери там гальмують. */
export function cueGate(hidden: () => boolean) {
  let held = false, owed: (() => void) | null = null;
  return {
    hold(on: boolean) {
      held = on;
      if (on || !owed) return;
      const f = owed;
      owed = null;
      f();
    },
    ring(f: () => void) {
      if (held && !hidden()) owed = f;
      else f();
    },
  };
}
const gate = cueGate(() => document.hidden);
/** Для екрана гри: поки on, стук оболонки чекає; on=false чи демонтаж екрана його відпускають. Layout-ефект дитини
 *  спрацьовує раніше за ефект оболонки в тому самому коміті, тож знімок, що почав переворот, уже стукає в зачинені ворота. */
export function useCueHold(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    gate.hold(true);
    return () => gate.hold(false);
  }, [on]);
}

/** Для оболонки: стук, вібрація, мітка й світіння за знімком живої сесії, що б не було на екрані. */
export function useTurnSignal(sid: string | null, t: Turn | null) {
  const e = epoch;
  useEffect(() => {
    const live = sid !== null && t !== null;
    if (live) {
      const r = cue(seen, { ...t, sid, epoch: e });
      seen = r.seen;
      if (r.knock) {
        gate.ring(() => {
          play('knock');
          navigator.vibrate?.(30);
          glowN++;
          if (document.hidden) setFlag('turn');
          emit();
        });
      } else if (r.ended && document.hidden) setFlag('over');
    }
    setFlag(keep(flag, live ? t : null));
  }, [sid, t?.turn, t?.mine, t?.over, e]);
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
