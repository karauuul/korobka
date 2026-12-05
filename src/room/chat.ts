// Чат і реакції столу на клієнті: свій маленький стор, окремо від store.ts (його set() під час переходу між екранами притримує
// рендер, а кожна зміна перемальовує гру). Рядки й непрочитане це стан; реакції й бульбашки це події для шару над столом.
import { useSyncExternalStore } from 'react';
import { play } from '../shared/audio.ts';
import { CHAT_KEEP, RATE, allow } from '../shared/chat.ts';
import type { ChatLine, UserId } from '../shared/protocol.ts';
import { send } from './net.ts';
import { get } from './store.ts';

export type Chat = { lines: ChatLine[]; unread: number; open: boolean };
let state: Chat = { lines: [], unread: 0, open: false };
let seen = -1;   // n останнього прочитаного рядка; -1: історії ще не було
const subs = new Set<() => void>();
const set = (p: Partial<Chat>) => { state = { ...state, ...p }; for (const f of subs) f(); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useChat = () => useSyncExternalStore(subscribe, () => state);
export const chatState = () => state;

export type Fx = { t: 'react'; by: UserId; e: number } | { t: 'line'; line: ChatLine };
const fx = new Set<(x: Fx) => void>();
export const onFx = (f: (x: Fx) => void) => { fx.add(f); return () => { fx.delete(f); }; };

const mine = (l: ChatLine) => l.by === get().me?.id;

/** chat.history після кожного welcome: заміна списку. Перша історія сторінки вся прочитана; після перепідключення непрочитане те,
 *  що прийшло, поки зв’язку не було. Бульбашок з історії немає. */
export function history(lines: ChatLine[]) {
  const fresh = seen < 0 || state.open ? 0 : lines.filter((l) => l.n > seen && !mine(l)).length;
  seen = Math.max(seen, lines.at(-1)?.n ?? 0);   // усе до останнього або прочитане, або вже в лічильнику
  set({ lines, unread: state.unread + fresh });
}
export function line(l: ChatLine) {
  seen = Math.max(seen, l.n);
  set({ lines: [...state.lines.slice(-(CHAT_KEEP - 1)), l], unread: state.open || mine(l) ? state.unread : state.unread + 1 });
  if (!mine(l)) play('tuk', .7);   // чуже повідомлення (audio.ts: tuk); своє не звучить, його й так видно під пальцем
  for (const f of fx) f({ t: 'line', line: l });
}
export function react(by: UserId, e: number) {
  if (by !== get().me?.id) play('tick', .6);   // чужа реакція; своя звучить уже на тапі (sendReact), луна з сервера мовчить
  for (const f of fx) f({ t: 'react', by, e });
}

export function setOpen(open: boolean) {
  if (open) seen = state.lines.at(-1)?.n ?? seen;
  set(open ? { open, unread: 0 } : { open });
}

// тротлінг клієнта тими самими межами, що й сервер: зайвий тап нічого не шле
const sent = { say: [] as number[], react: [] as number[] };
export function sendReact(e: number): boolean {
  if (!allow(sent.react, Date.now(), RATE.react)) return false;
  play('tick', .6);
  void send({ t: 'chat.react', e });
  return true;
}
export async function say(text: string): Promise<'ok' | 'slow' | 'fail'> {
  if (!allow(sent.say, Date.now(), RATE.say)) return 'slow';
  const a = await send({ t: 'chat.say', text });
  return a.ok ? 'ok' : a.code === 'SLOW' ? 'slow' : 'fail';
}
