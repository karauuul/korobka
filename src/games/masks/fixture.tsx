// Стенд Балу масок (лише Vite dev): справжні правила локально, решта гравців боти. /src/games/masks/fixture.html?f=turn&n=5
// ?f=lobby | show | turn | turn-other | under | under-other | claim | claim-mine | reveal | power | over
// ?n=4..8 гравців, ?m=hare: маска для f=power, ?me=ivan, ?seed=1, ?all: заперечують усі, ?still: боти не ходять самі (кадр для знімка). window.bot(): один хід бота.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AvatarColor, AvatarPattern, AvatarShape } from '../../shared/avatar.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useTurnSignal } from '../../shared/attention.ts';
import { Bar, MBar } from '../../room/Capsule.tsx';
import { init } from '../../room/store.ts';
import { GameError } from '../types.ts';
import Game from './Game.tsx';
import { botMove, ctxOf, seeded, type Mind } from './bots.ts';
import { masks as def } from './rules.ts';
import { turn } from './signal.ts';
import type { Action, Mask, State, View } from './types.ts';

const M = (id: string, name: string, c: AvatarColor, s: AvatarShape, p: AvatarPattern, wins: number): MemberView =>
  ({ id, name, avatar: { c, s, p }, online: true, live: true, wins, plays: wins + 4 });
const ALL = [
  M('ivan', 'Іван', 5, 'leaf', 'solid', 12), M('olia', 'Оля', 2, 'ring', 'dots', 9), M('marko', 'Марко', 1, 'tri', 'solid', 7),
  M('denys', 'Денис', 6, 'plus', 'split', 4), M('katia', 'Катя', 4, 'rhomb', 'stripes', 3), M('nv', 'Наталія-Вікторія', 3, 'drop', 'stripes', 21),
  M('hk', 'Христофор', 7, 'arch', 'solid', 0), M('sv', 'Святослав', 8, 'clover', 'dots', 8), M('ya', 'Ярослав', 1, 'clover', 'stripes', 1),
];

const q = new URLSearchParams(location.search);
const preset = q.get('f') ?? '';
const n = Math.min(8, Math.max(4, Number(q.get('n') ?? 5)));
const me: UserId = q.get('me') ?? 'ivan';
const live = !q.has('still');
const rng = seeded(Number(q.get('seed') ?? 1));
const ids = ALL.slice(0, n).map((m) => m.id);
const watchers = q.has('watch') ? [ALL[8]] : [];
const members = [...ALL.slice(0, n), ...watchers];
// час сервера стенду: справжній плюс зсув; перемотка до кінця вікна лише зсуває, тож таймери показують решту як на сервері
let off = 0;
const cx = () => ctxOf(ids, rng, Date.now() + off, 'ivan');
const minds: Record<UserId, Mind> = Object.fromEntries(ids.map((p) => [p, { seen: {} }]));
let s: State = def.init(ids, cx());

function act(by: UserId, a: Action): string | null {
  const c = structuredClone(s);
  try {
    def.act(c, by, a, cx());
  } catch (e) {
    if (e instanceof GameError) return e.message;
    throw e;
  }
  s = c;
  return null;
}
/** Кого зараз чекають (як сервер). */
const waiting = (): UserId[] =>
  s.phase === 'show' ? s.seats.filter((p) => !s.ready.includes(p))
  : s.phase === 'turn' ? [s.seats[s.active]]
  : s.phase === 'under' ? [s.under!.by]
  : s.phase === 'power' ? [s.power!.owner]
  : s.phase === 'claim' ? s.seats.filter((p) => p !== s.claim!.by && s.claim!.answers[p] === undefined) : [];
/** Один хід бота (не мій). Якщо чекають лише мене, нічого; якщо нікого, вікно чи показ закривається часом. */
function bot(withMe = false): boolean {
  if (s.phase === 'setup' || s.phase === 'over') return false;
  const who = waiting().filter((p) => withMe || p !== me);
  for (const p of who) {
    const a = botMove(def.view(s, p), p, minds[p], rng);
    if (a && !act(p, a)) return true;
  }
  // перемотка: ніхто з ботів не відповів, вікно чи показ закривається часом
  if (withMe && (s.phase === 'claim' || s.phase === 'show')) {
    const dl = s.phase === 'claim' ? s.claim!.deadline : s.deadline!;
    off = Math.max(off, dl - Date.now());
    return !act('ivan', s.phase === 'claim' ? { type: 'close', turn: s.turn } : { type: 'flip', turn: s.turn });
  }
  return false;
}
function until(pred: () => boolean, withMe = true) {
  for (let i = 0; i < 4000 && !pred(); i++) if (!bot(withMe) && !pred()) break;
}
/** Дати гравцю p маску m (стенд хитрує: міняє місцями з тим, у кого вона). */
function give(p: UserId, m: Mask) {
  const from = Object.keys(s.at).find((x) => s.at[x] === m);
  if (!from || from === p) return;
  [s.at[from], s.at[p]] = [s.at[p], s.at[from]];
}
const mine = () => s.phase === 'turn' && s.seats[s.active] === me;
const other = () => s.phase === 'turn' && s.seats[s.active] !== me;
const late = () => s.step >= s.seats.length;

function build() {
  if (preset === 'lobby' || !preset) return;
  act('ivan', { type: 'start' });
  if (preset === 'show') return;
  until(() => s.phase === 'turn');
  if (preset === 'turn') return until(() => mine() && late());
  if (preset === 'turn-other') return until(() => other() && late());
  if (preset === 'under') { until(() => mine()); act(me, { type: 'under', turn: s.turn, target: s.seats[(s.seats.indexOf(me) + 1) % n] }); return; }
  if (preset === 'under-other') { until(() => other()); const by = s.seats[s.active]; act(by, { type: 'under', turn: s.turn, target: s.seats.find((p) => p !== by && p !== me)! }); return; }
  if (preset === 'claim' || preset === 'reveal') {
    until(() => other() && late());
    const by = s.seats[s.active], rival = s.seats.find((p) => p !== by && p !== me)!;
    give(me, 'lion');
    act(by, { type: 'claim', turn: s.turn, mask: 'lion' });
    for (const p of q.has('all') ? s.seats.filter((x) => x !== by && x !== me) : [rival]) act(p, { type: 'answer', turn: s.turn, contest: true });
    if (preset === 'claim') return;
    act(me, { type: 'answer', turn: s.turn, contest: true });
    until(() => s.phase !== 'claim', false);
    return;
  }
  if (preset === 'claim-mine') { until(() => mine() && late()); act(me, { type: 'claim', turn: s.turn, mask: 'cat' }); return; }
  if (preset === 'power') {
    until(() => mine() && late());
    const want = q.get('m') as Mask | null, m: Mask = want && s.masks.includes(want) ? want : s.masks.includes('owl') ? 'owl' : 'raven';
    give(me, m);
    act(me, { type: 'claim', turn: s.turn, mask: m });
    for (const p of s.seats) if (p !== me && s.phase === 'claim') act(p, { type: 'answer', turn: s.turn, contest: false });
    return;
  }
  if (preset === 'over') return until(() => s.phase === 'over');
}
build();

/* шапка та сама, що в кімнаті (Capsule.tsx), лише без дій */
function Top({ room: r }: { room: RoomView }) {
  const m = r.members.find((x) => x.id === me)!;
  const no = () => {};
  const p = { room: r, me: { id: me, name: m.name, avatar: m.avatar }, online: r.members.filter((x) => x.online), inGame: s.phase !== 'setup', offline: false, restarting: false, regained: false,
    back: no, openProfile: no, fresh: [], ret: no, crown: r.hostId === me && s.phase !== 'setup' && s.phase !== 'over' ? no : undefined };
  return matchMedia('(max-width: 767px)').matches ? <MBar {...p} /> : <Bar {...p} />;
}
function Shell({ view, children }: { view: View; children: ReactNode }) {
  useTurnSignal('fixture', turn(view));
  return children;
}
init({ me: { id: me, name: '', avatar: ALL[0].avatar }, arrived: [] } as unknown as Parameters<typeof init>[0]);   // рейка наліпок (Throw.tsx) бере мене зі стору
const root = createRoot(document.getElementById('root')!);
function draw() {
  if (!preset && !q.has('play')) {
    root.render(<ul style={{ padding: 24 }}>{['lobby', 'show', 'turn', 'turn-other', 'under', 'under-other', 'claim', 'claim-mine', 'reveal', 'power', 'over']
      .map((k) => <li key={k}><a href={`?f=${k}`}>{k}</a></li>)}</ul>);
    return;
  }
  const view = def.view(s, me);
  const room = { id: 'Ab3dE9xY2q', code: '4821', rev: 1, now: 0, hostId: 'ivan', ownerId: 'ivan', pick: 'masks', members, ready: members.length,
    session: s.phase === 'setup' ? null : { id: 's1', game: 'masks', view }, evening: [] } as unknown as RoomView;
  root.render(
    <div className={s.phase === 'setup' ? 'app app--room' : 'app app--game'}>
      <Top room={room} />
      <Shell view={view}>
        <Game view={view} room={room} me={me} skew={-off} pick={me === 'ivan' ? (id) => console.log('pick', id) : undefined}
          send={async (a) => { const code = act(me, a); draw(); return code ? { ok: false, code } : { ok: true }; }}
          backToRoom={() => console.log('backToRoom')} endSession={() => console.log('endSession')} />
      </Shell>
    </div>,
  );
}
draw();
if (live) setInterval(() => { if (bot()) draw(); }, 1300);
Object.assign(window, { bot: () => { bot(); draw(); }, state: () => s, redraw: draw });
