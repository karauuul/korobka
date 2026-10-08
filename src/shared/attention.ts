// «Твій хід» (spec v1 4.7 п. 15, 4.8, 5.6; v2 В13): стук і вібрація раз на хід, мітка прихованої вкладки, екран не гасне під час сесії.
// Гра каже лише «чекають на мене» і «кінець»; заголовок і favicon пише одна оболонка кімнати (useTab), щоб не перетирати одне одного.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { play } from './audio.ts';

export type Seen = { epoch: number; turn: number; mine: boolean; over: boolean; rang: number | null };
export type Now = Omit<Seen, 'rang'>;

/** Чистий крок сигналу. Перший знімок (і перший після перепідключення: інша epoch) лише запам’ятовується; хід, що вже мій
 *  на ту мить, своє відстукав. Далі стук, коли «чекають на мене» на ході (turn), де ще не стукало: роль, яку хост забрав
 *  і повернув у тому самому ході, і нові знімки того самого ходу вдруге не стукають. Кінець партії лише позначає вкладку, без звуку. */
export function cue(prev: Seen | null, now: Now): { seen: Seen; knock: boolean; ended: boolean } {
  if (!prev || prev.epoch !== now.epoch) return { seen: { ...now, rang: now.mine ? now.turn : null }, knock: false, ended: false };
  const knock = now.mine && prev.rang !== now.turn;
  return { seen: { ...now, rang: knock ? now.turn : prev.rang }, knock, ended: now.over && !prev.over };
}

// ---------- перепідключення: net кличе rebase() перед першим знімком нового сокета ----------
let epoch = 0;
export const rebase = () => void epoch++;

// ---------- мітка вкладки: 'turn' | 'over' ставиться лише в прихованій вкладці, знімається, щойно її видно ----------
export type Flag = 'turn' | 'over' | null;
let flag: Flag = null;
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
// видима вкладка мітки не має: людина вже дивиться
const snap = (): Flag => (document.hidden ? flag : null);

/** Для оболонки: мітка, яку зараз треба показати в заголовку й favicon. Повернення у вкладку її скидає. */
export function useTab(): Flag {
  const f = useSyncExternalStore(subscribe, snap);
  useEffect(() => {
    const vis = () => { if (!document.hidden) setFlag(null); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, []);
  return f;
}

/** Для гри: стук, вібрація й мітка вкладки на свій хід. Повертає true на ~1.5 с після стуку (світіння смуги). */
export function useTurnSignal(turn: number, mine: boolean, over: boolean): boolean {
  const seen = useRef<Seen | null>(null);
  const [glow, setGlow] = useState(0);
  const e = epoch;
  useEffect(() => {
    const r = cue(seen.current, { epoch: e, turn, mine, over });
    seen.current = r.seen;
    if (r.knock) {
      play('knock');
      navigator.vibrate?.(30);
      if (document.hidden) setFlag('turn');
      setGlow((g) => g + 1);
    } else if (r.ended) {
      if (document.hidden) setFlag('over');
    } else if (!mine && flag === 'turn') setFlag(null);   // хід пішов, поки вкладка схована
  }, [e, turn, mine, over]);
  useEffect(() => () => { if (flag === 'turn') setFlag(null); }, []);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!glow) return;
    setLit(true);
    const t = setTimeout(() => setLit(false), 1500);
    return () => clearTimeout(t);
  }, [glow]);
  return lit;
}

/** Екран не гасне, поки йде сесія. Браузер знімає блокування, коли вкладка ховається, тож повертаючись просимо знову.
 *  Без API (старий Safari, Firefox) і на відмову мовчки нічого. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    const wl = navigator.wakeLock;
    if (!on || !wl) return;
    let lock: WakeLockSentinel | null = null, dead = false;
    const ask = () => {
      if (dead || document.hidden || (lock && !lock.released)) return;
      wl.request('screen').then((l) => { if (dead) void l.release().catch(() => {}); else lock = l; }, () => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      dead = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
