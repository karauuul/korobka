// Чат і реакції столу на клієнті: свій маленький стор, окремо від store.ts (його set() під час переходу між екранами притримує
// рендер, а кожна зміна перемальовує гру). Рядки й непрочитане це стан; реакції й бульбашки це події для шару над столом.
import { useSyncExternalStore } from 'react';
import { play } from '../shared/audio.ts';
import { CHAT_KEEP, RATE, allow, type Status } from '../shared/chat.ts';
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
/** Лише відкритість: бульбашкам столу не треба перемальовуватись на кожен рядок. */
export const useChatOpen = () => useSyncExternalStore(subscribe, () => state.open);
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
  if (!mine(l)) play('tuk');   // чуже повідомлення (audio.ts: tuk, тихо); своє не звучить, його й так видно під пальцем
  for (const f of fx) f({ t: 'line', line: l });
}
export function react(by: UserId, e: number) {
  for (const f of fx) f({ t: 'react', by, e });
}

// «Ще раз» гостей у підсумках (room.want): окремий маленький стор, лише аркуш підсумків його читає
let want: { key: string; all: UserId[] } = { key: '', all: [] };
const wantSubs = new Set<() => void>();
export function setWant(key: string, all: UserId[]) {
  want = { key, all };
  for (const f of wantSubs) f();
}
const wantSub = (f: () => void) => { wantSubs.add(f); return () => { wantSubs.delete(f); }; };
/** Хто хоче ще раз у підсумках партії key («сесія:партія»); чужі підсумки дають порожній список. */
export const useWant = (key: string) => useSyncExternalStore(wantSub, () => (want.key === key ? want.all : NONE));
const NONE: UserId[] = [];
const wantOf = (key: string) => (want.key === key ? want.all : NONE);
const withMe = (all: UserId[], me: UserId, on: boolean) => (on ? (all.includes(me) ? all : [...all, me]) : all.filter((id) => id !== me));
/** Голос «Хочу ще»: одразу під пальцем, у межах тих самих лімітів, що й реакції (сервер рахує їх разом). Відмова сервера (тротлінг,
 *  обрив, тайм-аут) повертає лише свій голос, а голоси інших, що прийшли тим часом, лишаються. Після обриву сервер шле список заново. */
export function sendWant(key: string, me: UserId, on: boolean): boolean {
  if (!allow(sent.react, Date.now(), RATE.react)) return false;
  setWant(key, withMe(wantOf(key), me, on));
  void send({ t: 'room.want', on }).then((a) => {
    if (!a.ok && want.key === key) setWant(key, withMe(want.all, me, !on));
  });
  return true;
}

export function setOpen(open: boolean) {
  if (open) seen = state.lines.at(-1)?.n ?? seen;
  set(open ? { open, unread: 0 } : { open });
}

// тротлінг клієнта тими самими межами, що й сервер: зайвий тап нічого не шле
const sent = { say: [] as number[], react: [] as number[] };
export function sendReact(e: number): boolean {
  if (!allow(sent.react, Date.now(), RATE.react)) return false;
  void send({ t: 'chat.react', e });
  return true;
}
export async function say(text: string): Promise<'ok' | 'slow' | 'fail'> {
  if (!allow(sent.say, Date.now(), RATE.say)) return 'slow';
  const a = await send({ t: 'chat.say', text });
  return a.ok ? 'ok' : a.code === 'SLOW' ? 'slow' : 'fail';
}

// ---------- статуси біля фішок (читає правила, пише) ----------
let statuses = new Map<UserId, Status>();
const stSubs = new Set<() => void>();
const stSet = (next: Map<UserId, Status>) => { statuses = next; for (const f of stSubs) f(); };
const stSubscribe = (f: () => void) => { stSubs.add(f); return () => { stSubs.delete(f); }; };
/** Усі статуси столу (крім мого): шар над столом малює наліпки біля фішок. */
export const useStatuses = () => useSyncExternalStore(stSubscribe, () => statuses);
export function statusAll(all: [UserId, Status][]) {
  const me = get().me?.id;
  stSet(new Map(all.filter(([u]) => u !== me)));
  // після перепідключення сервер нашого статусу не пам’ятає (сокет інший): ставимо знову
  if (own) void send({ t: 'chat.status', s: own });
}
export function status(by: UserId, s: Status | null) {
  const next = new Map(statuses);
  if (s) next.set(by, s);
  else next.delete(by);
  stSet(next);
}

let own: Status | null = null, ownReq: Status | null = null, ownT: ReturnType<typeof setTimeout> | undefined;
/** Мій статус: правила важливіші за «пише» (правила закрили, а поле ще з текстом: знову «пише»). Зміни злипаються за 250 мс. */
const wants = { rules: false, typing: false };
export function setMine(k: Status, on: boolean) {
  wants[k] = on;
  const next = wants.rules ? 'rules' : wants.typing ? 'typing' : null;
  if (next === ownReq) return;   // кожна літера каже «пишу» знову: таймер не скидаємо, інакше під час набору статус не йде
  ownReq = next;
  clearTimeout(ownT);
  ownT = setTimeout(() => {
    if (ownReq === own) return;
    own = ownReq;
    void send({ t: 'chat.status', s: own });
  }, 250);
}
