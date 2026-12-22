// Стенд фікстур «Хто я?» (лише dev, у rolldownOptions.input його немає): Game.tsx з готовими View і шапкою кімнати.
// ?f=lobby-host | lobby-guest | lobby-ten | write | write-done | play | play-asker | play-ten | play-long | play-spect | over | over-guest | over-none
// Голоси на стенді справді рахуються: window.answer('yes') закриває питання, window.got() вгадує за того, хто питає.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AvatarColor, AvatarPattern, AvatarShape } from '../../shared/avatar.ts';
import type { MemberView, RoomView, UserId } from '../../shared/protocol.ts';
import { useTurnSignal } from '../../shared/attention.ts';
import { Bar, MBar } from '../../room/Capsule.tsx';
import { init } from '../../room/store.ts';
import Game from './Game.tsx';
import { turn } from './signal.ts';
import type { Action, Answer, CardView, LogEntry, LogEvent, Out, View } from './types.ts';

init({ me: null, arrived: [] } as unknown as Parameters<typeof init>[0]);   // підсумки питають стор, чи я акаунт (room/Friends.tsx)

const M = (id: string, name: string, c: AvatarColor, s: AvatarShape, p: AvatarPattern, wins: number): MemberView =>
  ({ id, name, avatar: { c, s, p }, online: true, live: true, wins, plays: wins + 4 });
const ALL = [
  M('ivan', 'Іван', 5, 'leaf', 'solid', 12), M('olia', 'Оля', 2, 'ring', 'dots', 9), M('marko', 'Марко', 1, 'tri', 'solid', 7),
  M('denys', 'Денис', 6, 'plus', 'split', 4), M('katia', 'Катя', 4, 'rhomb', 'stripes', 3), M('nv', 'Наталія-Вікторія', 3, 'drop', 'stripes', 21),
  M('hk', 'Христофор', 7, 'arch', 'solid', 0), M('sh', 'Ш', 8, 'clover', 'dots', 1), M('mx', 'Максиміліан', 4, 'ring', 'split', 5), M('an', 'Анастасія', 1, 'clover', 'stripes', 2),
];
const WORDS = ['Шрек', 'Пінгвін', 'Григорій Квітка-Основ’яненко', 'Леся Українка', 'Чеширський кіт', 'Кіт', 'Пилосос', 'Барон Мюнгхаузен', 'Губка Боб', 'Ведмедик Паддінгтон'];
const room = (n: number, hostId = 'ivan'): RoomView =>
  ({ id: 'Ab3dE9xY2q', code: '4821', rev: 1, now: 0, hostId, ownerId: hostId, pick: 'whoami', members: ALL.slice(0, n), ready: n, session: null, evening: [] } as unknown as RoomView);

const card = (word: string, asked = 0, status: CardView['status'] = 'in'): CardView => ({ word, by: null, asked, status });
function play(n: number, me: UserId, opts: Partial<View> = {}): View {
  const seats = ALL.slice(0, n).map((m) => m.id);
  const cards = Object.fromEntries(seats.map((p, i) => [p, card(WORDS[i], [3, 5, 2, 7, 1, 4, 6, 2, 8, 0][i])]));
  if (seats.includes(me)) cards[me] = { ...cards[me], word: null };
  return { phase: 'play', deck: 'world', seats, me: seats.includes(me), cards, limit: n <= 5 ? 20 : n <= 7 ? 15 : 12, asker: seats[1], turn: 3, q: 7,
    votes: {}, last: null, write: null, over: null, log: [{ n: 1, kind: 'turn', by: seats[1] }], ...opts };
}
function over(n: number, me: UserId, none = false): View {
  const v = play(n, me);
  const seats = v.seats;
  const cards = Object.fromEntries(seats.map((p, i) => [p, card(WORDS[i], [6, 4, 9, 12, 3][i] ?? 5, none ? 'out' : i === 3 ? 'gave' : i === 2 ? 'out' : 'got')]));
  const places = none ? [] : [[seats[4]], [seats[1]], [seats[0]], [seats[2], seats[3]]].filter((g) => g.every(Boolean));
  return { ...v, phase: 'over', cards, asker: null, over: { players: seats, places } };
}
const setup = (n: number): View => ({ phase: 'setup', deck: 'world', seats: ALL.slice(0, n).map((m) => m.id), me: true, cards: {}, limit: 20, asker: null, turn: 0, q: 0, votes: {}, last: null, write: null, over: null, log: [] });
const write = (done: boolean): View => ({ ...setup(4), phase: 'write', deck: 'own',
  write: { to: 'olia', word: done ? 'Кіт Леопольд' : null, wrote: done ? ['ivan', 'marko'] : ['marko'], authors: ['ivan', 'olia', 'marko', 'denys'] } });

type F = { view: View; room: RoomView; me: UserId };
const FIXTURES: Record<string, () => F> = {
  'lobby-host': () => ({ view: setup(4), room: room(4), me: 'ivan' }),
  'lobby-guest': () => ({ view: { ...setup(5), deck: 'animals' }, room: room(5), me: 'olia' }),
  'lobby-ten': () => ({ view: setup(10), room: room(10), me: 'ivan' }),
  'lobby-two': () => ({ view: setup(2), room: room(2), me: 'ivan' }),
  write: () => ({ view: write(false), room: room(4), me: 'ivan' }),
  'write-done': () => ({ view: write(true), room: room(4), me: 'ivan' }),
  play: () => ({ view: play(5, 'ivan', { votes: { marko: 'yes', denys: 'yes' } }), room: room(5), me: 'ivan' }),
  'play-asker': () => ({ view: play(5, 'olia', { votes: { marko: 'yes', denys: 'no', ivan: 'yes' } }), room: room(5), me: 'olia' }),
  'play-nick': () => { const r = room(5); return { view: play(5, 'ivan'), room: { ...r, members: r.members.map((m) => (m.id === 'olia' ? { ...m, name: 'Максиміліана' } : m)) }, me: 'ivan' }; },
  'play-ten': () => ({ view: play(10, 'ivan', { votes: { marko: 'no' } }), room: room(10), me: 'ivan' }),
  'play-three': () => ({ view: play(3, 'ivan'), room: room(3), me: 'ivan' }),
  'play-spect': () => ({ view: play(4, 'zz'), room: room(5), me: 'katia' }),
  over: () => ({ view: over(5, 'ivan'), room: room(5), me: 'ivan' }),
  'over-guest': () => ({ view: over(5, 'olia'), room: room(5), me: 'olia' }),
  'over-none': () => ({ view: over(4, 'ivan', true), room: room(4), me: 'ivan' }),
};
const key = new URLSearchParams(location.search).get('f') ?? '';
const f: F | null = FIXTURES[key]?.() ?? null;

function Top({ room: r, me, view }: { room: RoomView; me: UserId; view: View }) {
  const mine = r.members.find((m) => m.id === me)!;
  const no = () => {};
  const playing = view.phase !== 'setup';
  const p = { room: r, me: { id: me, name: mine.name, avatar: mine.avatar }, online: r.members.filter((m) => m.online), inGame: playing, offline: false, restarting: false, regained: false,
    back: no, openProfile: no, fresh: [], ret: no, crown: r.hostId === me && playing ? no : undefined };
  return matchMedia('(max-width: 767px)').matches ? <MBar {...p} /> : <Bar {...p} />;
}
function Shell({ view, children }: { view: View; children: ReactNode }) {
  useTurnSignal('fixture', turn(view));
  return children;
}
const root = createRoot(document.getElementById('root')!);
function draw() {
  root.render(f
    ? <div className={f.view.phase === 'setup' ? 'app app--room' : 'app app--game'}><Top room={f.room} me={f.me} view={f.view} /><Shell view={f.view}>
        <Game view={f.view} room={f.room} me={f.me} pick={f.room.hostId === f.me ? (id) => console.log('pick', id) : undefined}
          send={async (a) => { console.log('send', a); apply(a); return { ok: true }; }} backToRoom={() => {}} endSession={() => console.log('endSession')} /></Shell></div>
    : <ul style={{ padding: 24 }}>{Object.keys(FIXTURES).map((k) => <li key={k}><a href={`?f=${k}`}>{k}</a></li>)}</ul>);
}
const log = (v: View, e: LogEvent) => [...v.log, { n: (v.log.at(-1)?.n ?? 0) + 1, ...e } as LogEntry];
/** Підсумок питання так само, як на сервері (resolve): штамп, лічильник, перехід ходу, відкриття вгаданої картки. */
function close(out: Out) {
  if (!f || !f.view.asker) return;
  let v = f.view;
  const by = v.asker!, c = { ...v.cards[by] };
  v = { ...v, votes: {}, q: v.q + 1, last: { q: v.q, by, out }, log: log(v, { kind: 'answer', by, out }) };
  if (out !== 'idk' && out !== 'split') c.asked++;
  if (out === 'got') {
    c.status = 'got';
    c.word = c.word ?? WORDS[v.seats.indexOf(by)];
    v = { ...v, log: log(v, { kind: 'open', by, word: c.word, status: 'got', asked: c.asked }) };
  }
  v = { ...v, cards: { ...v.cards, [by]: c } };
  if (out === 'no' || out === 'got') {
    const i = v.seats.indexOf(by), next = [...v.seats.slice(i + 1), ...v.seats.slice(0, i)].find((p) => v.cards[p].status === 'in') ?? null;
    v = { ...v, asker: next, turn: v.turn + 1, log: next ? log(v, { kind: 'turn', by: next }) : v.log };
  }
  f.view = v;
  draw();
}
function apply(a: Action) {
  if (!f) return;
  if (a.type === 'vote') {
    f.view = { ...f.view, votes: { ...f.view.votes, [f.me]: a.answer } };
    draw();
    setTimeout(() => close(a.answer), 500);
  }
  if (a.type === 'next') close('yes');
  if (a.type === 'deck') { f.view = { ...f.view, deck: a.deck }; draw(); }
  if (a.type === 'write' && f.view.write) { f.view = { ...f.view, write: { ...f.view.write, word: a.word, wrote: [...f.view.write.wrote, f.me] } }; draw(); }
}
Object.assign(window, { answer: (a: Answer) => close(a), got: () => close('got'), redraw: draw });
draw();
