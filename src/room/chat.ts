// Чат і реакції столу на клієнті: свій маленький стор, окремо від store.ts (його set() під час переходу між екранами притримує
// рендер, а кожна зміна перемальовує гру). Рядки й непрочитане це стан; реакції й бульбашки це події для шару над столом.
import { useSyncExternalStore } from 'react';
import { play } from '../shared/audio.ts';
import { CHAT_KEEP, RATE, allow, cleanChat, type Status } from '../shared/chat.ts';
import type { GameId } from '../games/meta.ts';
import type { ChatLine, UserId } from '../shared/protocol.ts';
import { send } from './net.ts';
import { get } from './store.ts';

/** Рядок стрічки. k: ключ вузла, той самий від «надсилаю» до відповіді сервера, тож бульбашка не з’являється вдруге. live: прийшов
 *  на очах, а не з історії (лише такі в’їжджають). st: мій рядок, якого сервер ще не підтвердив або не взяв. */
export type Row = ChatLine & { k: string; live?: boolean; st?: 'wait' | 'fail' };
/** lines: стрічка сервера; mine: мої непідтверджені, завжди під нею. */
export type Chat = { lines: Row[]; mine: Row[]; unread: number; open: boolean };
let state: Chat = { lines: [], mine: [], unread: 0, open: false };
let seen = -1;   // n останнього прочитаного рядка; -1: історії ще не було
const subs = new Set<() => void>();
const set = (p: Partial<Chat>) => { state = { ...state, ...p }; for (const f of subs) f(); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useChat = () => useSyncExternalStore(subscribe, () => state);
/** Лише відкритість: бульбашкам столу не треба перемальовуватись на кожен рядок. */
export const useChatOpen = () => useSyncExternalStore(subscribe, () => state.open);
export const chatState = () => state;

/** to: у кого кинуто; from: звідки летить моя наліпка (місце під пальцем), в інших вона летить від моєї фішки. */
export type Thrown = { t: 'react'; by: UserId; e: number; to?: UserId; from?: DOMRect };
export type Fx = Thrown | { t: 'line'; line: ChatLine };
const fx = new Set<(x: Fx) => void>();
export const onFx = (f: (x: Fx) => void) => { fx.add(f); return () => { fx.delete(f); }; };

const row = (l: ChatLine): Row => ({ ...l, k: `n${l.n}` });
/** Мій рядок без підтвердження, якому відповідає рядок сервера: спершу той, що в дорозі, а тоді «не пішло», яке таки дійшло. */
const match = (rows: Row[], l: ChatLine) => {
  const i = rows.findIndex((x) => x.st === 'wait' && x.text === l.text);
  return i < 0 ? rows.findIndex((x) => x.text === l.text) : i;
};
const mine = (l: ChatLine) => l.by === get().me?.id;

/** chat.history після кожного welcome: заміна списку. Перша історія сторінки вся прочитана; після перепідключення непрочитане те,
 *  що прийшло, поки зв’язку не було, але не більше, ніж чужих рядків у списку: рестарт сервера чат стирає. Бульбашок з історії немає. */
export function history(lines: ChatLine[]) {
  const fresh = seen < 0 || state.open ? 0 : lines.filter((l) => l.n > seen && !mine(l)).length;
  // рядок, чия відповідь загубилась в обриві, міг дійти: тоді він уже в історії, і копія «не надіслано» зайва
  const old = new Map(state.lines.map((l) => [l.n, l])), left = [...state.mine];
  const rows = lines.map((l) => {
    const was = old.get(l.n);
    if (was) return { ...was, ...l };   // вміст сервера головний: після входу в акаунт автор рядка вже інший (rooms.ts)
    const i = mine(l) ? match(left, l) : -1;
    return i < 0 ? row(l) : { ...row(l), k: left.splice(i, 1)[0].k };
  });
  seen = Math.max(seen, lines.at(-1)?.n ?? 0);   // усе до останнього або прочитане, або вже в лічильнику
  set({ lines: rows, mine: left, unread: Math.min(state.unread + fresh, lines.filter((l) => !mine(l)).length) });
}
export function line(l: ChatLine) {
  seen = Math.max(seen, l.n);
  const i = mine(l) ? match(state.mine, l) : -1;
  const next: Row = i < 0 ? { ...row(l), live: true } : { ...row(l), k: state.mine[i].k, live: true };
  set({ lines: [...state.lines.slice(-(CHAT_KEEP - 1)), next], mine: i < 0 ? state.mine : state.mine.filter((_, j) => j !== i), unread: state.open || mine(l) ? state.unread : state.unread + 1 });
  if (!mine(l)) play('tuk');   // чуже повідомлення (audio.ts: tuk, тихо); своє не звучить, його й так видно під пальцем
  for (const f of fx) f({ t: 'line', line: l });
}
const show = (x: Thrown) => { for (const f of fx) f(x); };
/** Свої реакції, які вже намальовано під пальцем: перше таке саме відлуння пропускаємо. Інша моя вкладка їх не має, тож малює. */
const drawn: { e: number; to?: UserId }[] = [];
export function react(by: UserId, e: number, to?: UserId) {
  const i = by === get().me?.id ? drawn.findIndex((d) => d.e === e) : -1;
  if (i < 0) show({ t: 'react', by, e, to });
  else drawn.splice(i, 1);
}

// Голоси гостей у підсумках (room.want): окремий маленький стор, лише аркуш підсумків його читає
/** Голос людини: AGAIN («Хочу ще») або інша гра. */
export type Vote = GameId | typeof AGAIN;
export const AGAIN = 'again';
type Votes = Readonly<Record<UserId, Vote>>;
const NONE: Votes = {};
let want: { key: string; votes: Votes } = { key: '', votes: NONE };
const wantSubs = new Set<() => void>();
const putWant = (key: string, votes: Votes) => { want = { key, votes }; for (const f of wantSubs) f(); };
export const setWant = (key: string, all: UserId[], games: [UserId, GameId][] = []) =>
  putWant(key, Object.fromEntries([...all.map((id) => [id, AGAIN] as const), ...games]));
const wantSub = (f: () => void) => { wantSubs.add(f); return () => { wantSubs.delete(f); }; };
const votesOf = (key: string) => (want.key === key ? want.votes : NONE);
/** Хто за що в підсумках партії key («сесія:партія»); чужі підсумки дають порожньо. */
export const useWant = (key: string) => useSyncExternalStore(wantSub, () => votesOf(key));
const withMe = (votes: Votes, me: UserId, v: Vote | undefined): Votes => {
  const { [me]: _, ...rest } = votes;
  return v ? { ...rest, [me]: v } : rest;
};
/** Мій голос (undefined: зняти): одразу під пальцем, у межах тих самих лімітів, що й реакції (сервер рахує їх разом). Відмова
 *  сервера (тротлінг, обрив, тайм-аут) повертає лише свій голос, а голоси інших, що прийшли тим часом, лишаються. Після обриву
 *  сервер шле список заново. */
export function sendWant(key: string, me: UserId, v: Vote | undefined): boolean {
  if (!allow(sent.react, Date.now(), RATE.react)) return false;
  const was = votesOf(key)[me];
  putWant(key, withMe(votesOf(key), me, v));
  void send({ t: 'room.want', on: !!v, game: v === AGAIN ? undefined : v }).then((a) => {
    if (!a.ok && want.key === key) putWant(key, withMe(want.votes, me, was));
  });
  return true;
}

export function setOpen(open: boolean) {
  if (open) seen = state.lines.at(-1)?.n ?? seen;
  set(open ? { open, unread: 0 } : { open });
}

// тротлінг клієнта тими самими межами, що й сервер: зайвий тап нічого не шле
const sent = { say: [] as number[], react: [] as number[] };
/** Реакція, з to кинута в людину: малюється одразу, не чекаючи сервера. false: зачасто. */
export function sendReact(e: number, to?: UserId | null, from?: DOMRect): boolean {
  const by = get().me?.id;
  if (!by || !allow(sent.react, Date.now(), RATE.react)) return false;
  const d = { e, to: to ?? undefined };
  drawn.push(d);
  show({ t: 'react', by, ...d, from });
  void send({ t: 'chat.react', ...d }).then((a) => { if (!a.ok && drawn.includes(d)) drawn.splice(drawn.indexOf(d), 1); });
  return true;
}
let tmp = 0;
const post = (r: Row) => void send({ t: 'chat.say', text: r.text }).then((a) => {
  // рядок сервера йде тим самим сокетом перед ack, тож за успіху тут зазвичай уже нічого немає
  if (!state.mine.some((x) => x.k === r.k)) return;
  set({ mine: a.ok ? state.mine.filter((x) => x.k !== r.k) : state.mine.map((x) => (x.k === r.k ? { ...x, st: 'fail' } : x)) });
});
/** Повідомлення видно одразу, не чекаючи сервера; відмова лишає його в стрічці з повтором. false: зачасто, нічого не пішло. */
export function say(raw: string): boolean {
  const text = cleanChat(raw), { me, room } = get(), m = room?.members.find((x) => x.id === me?.id);
  if (!text || !m) return true;
  if (!allow(sent.say, Date.now(), RATE.say)) return false;
  const r: Row = { n: 0, k: `m${++tmp}`, by: m.id, name: m.name, avatar: m.avatar, text, at: Date.now() - get().skew, live: true, st: 'wait' };
  set({ mine: [...state.mine, r] });
  post(r);
  return true;
}
/** Ще раз те, що не пішло. */
export function resay(k: string): boolean {
  const r = state.mine.find((x) => x.k === k && x.st === 'fail');
  if (!r) return true;
  if (!allow(sent.say, Date.now(), RATE.say)) return false;
  set({ mine: state.mine.map((x) => (x.k === k ? { ...x, st: 'wait' } : x)) });
  post(r);
  return true;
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
