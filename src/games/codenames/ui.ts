// Чисті помічники екрана Кодових імен: лише з View, без DOM. Тести в ui.test.ts.
import type { UserId } from '../../shared/protocol.ts';
import { GAMES } from '../meta.ts';
import type { Blocker, Clue, Team, View } from './types.ts';

export const TEAMS: readonly Team[] = ['a', 'b'];
export const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');
/** Місць у команді на запуску (05: «2 / 6»). Сервер обмежує лише стіл (12), тож лобі само не садить сьому людину. */
export const TEAM_MAX = GAMES.codenames.max / 2;

/** Гравці команди: хто підказує першим, далі за порядком посадки. */
export function teamOf(v: View, t: Team): UserId[] {
  const cap = (p: UserId) => Number(v.seats[p]?.role === 'captain');
  return v.order.filter((p) => v.seats[p]?.team === t).sort((x, y) => cap(y) - cap(x));
}

export const captainOf = (v: View, t: Team): UserId | undefined =>
  v.order.find((p) => v.seats[p]?.team === t && v.seats[p]?.role === 'captain');

/** Скільки за столом; з `online` лише ті, хто на зв’язку. */
export const seatedCount = (v: View, online: (p: UserId) => boolean = () => true) =>
  Object.entries(v.seats).filter(([p, s]) => s !== null && online(p)).length;

/** Чого бракує команді для старту (spec 5.4), з причин blockers: місце підсвічується. */
export const needs = (blocks: readonly Blocker[], t: Team) => ({
  captain: blocks.includes(t === 'a' ? 'NEED_CAPTAIN_A' : 'NEED_CAPTAIN_B'),
  guesser: blocks.includes(t === 'a' ? 'NEED_GUESSER_A' : 'NEED_GUESSER_B'),
});
/** Команда причини старту; NEED_PLAYERS нічия. */
export const blockerTeam = (b: Blocker): Team | null => (b === 'NEED_PLAYERS' ? null : b.endsWith('_A') ? 'a' : 'b');

/** Куди садити того, хто дивиться: у меншу команду, при рівності в сині (як join на сервері). */
export const smallerTeam = (v: View): Team => (teamOf(v, 'a').length < teamOf(v, 'b').length ? 'a' : 'b');

/** Остання відкрита плитка: вона одна має повну заливку й світло. */
export const lastReveal = (v: View): number | null => v.log.findLast((e) => e.kind === 'reveal')?.card ?? null;

/** Класи світіння смуги за імпульсом useGlow: парні й непарні мають різні @keyframes, тож зміна імені анімації
 *  запускає її знову на тому самому елементі (поле підказки не перемонтовується й фокусу не губить). */
export const callClass = (pulse: number) => (!pulse ? '' : pulse % 2 ? ' is-call' : ' is-call is-call2');

/** Подія зі знімків для руху (system.md «Рух»). key: що стежимо; era: партія, у якій події мають сенс (null: подій немає, як у підсумках);
 *  epoch: номер сокета (attention.ts). n монотонний лічильник подій, on: рух іде. */
export type Beat = { key: string | number; era: string | null; epoch: number; n: number; on: boolean };
export const beatAt = (key: Beat['key'], era: Beat['era'], epoch: number): Beat => ({ key, era, epoch, n: 0, on: false });
/** Наступний крок: подія, коли key змінився в тій самій партії й на тому самому сокеті. Перший знімок нового сокета, кінець
 *  партії чи нова партія лише запам’ятовуються й гасять рух, що ще йшов (його клас інакше дістався б першому знімку). */
export function beatStep(b: Beat, key: Beat['key'], era: Beat['era'], epoch: number): Beat {
  if (b.key === key && b.era === era && b.epoch === epoch) return b;
  const same = b.era !== null && b.era === era && b.epoch === epoch;
  const fire = same && b.key !== key;
  return { key, era, epoch, n: b.n + Number(fire), on: fire || (same && b.on) };
}
/** Партія для beatStep: нова партія тасує поле, тож слова поля її й позначають. */
export const matchOf = (v: View) => v.board.map((t) => t.word).join();

/** Вирішальний хід для підсумків: останнє відкриття партії, хто відкрив і підказка, під яку відкривали. Після over ключ відкритий
 *  усім, тож key є; партія, завершена без переможця, вирішального ходу не має. */
export function decisive(v: View): { card: number; by: UserId; clue: View['clues'][number] | null } | null {
  if (v.phase !== 'over' || !v.over?.winner) return null;
  const e = v.log.findLast((x) => x.kind === 'reveal');
  if (!e || e.kind !== 'reveal' || v.board[e.card]?.key == null) return null;
  const i = v.board[e.card].clue;
  return { card: e.card, by: e.by, clue: i === null ? null : v.clues[i] ?? null };
}

/** Поточна підказка: лише у guess. */
export const currentClue = (v: View): View['clues'][number] | null => (v.phase === 'guess' ? v.clues.at(-1) ?? null : null);

export type Past = { i: number; team: Team; word: string; number: Clue['number']; similar: string | null; cards: number[] };
/** Попередні підказки (поточну показує смуга) з відкритими під ними словами в порядку відкриття. */
export function history(v: View): Past[] {
  const reveals = v.log.flatMap((e) => (e.kind === 'reveal' ? [e.card] : []));
  const done = v.phase === 'guess' ? v.clues.length - 1 : v.clues.length;
  return v.clues.slice(0, done).map((c, i) => ({ i, team: c.team, word: c.word, number: c.number, similar: c.similar ?? null, cards: reveals.filter((k) => v.board[k].clue === i) }));
}

/** Спроби поточного ходу: лишилось і з скількох; null означає без ліміту (0 і ∞). */
export function tries(v: View): { left: number; total: number } | null {
  const c = currentClue(v);
  if (!c || v.guessesLeft === null || c.number === 'inf') return null;
  return { left: v.guessesLeft, total: c.number + 1 };
}

/** Хто з гравців поставив чип на плитку; я першим. */
export function marksOn(v: View, card: number, me: UserId): UserId[] {
  const ids = Object.keys(v.marks).filter((p) => v.marks[p] === card);
  return ids.sort((x, y) => Number(y === me) - Number(x === me));
}

/** Чип з тапу (pend) сервер наздогнав: знімок має ту саму мітку або плитку вже відкрито. Знімок попереднього тапу не рахується. */
export const pendSettled = (v: View, me: UserId, pend: number | null) => (v.marks[me] ?? null) === pend || (pend !== null && v.board[pend].by !== null);

/** Згода: чипи всіх, хто на зв’язку й відгадує в команді, чий хід (від двох), стоять на одній невідкритій плитці. marks: з моїм чипом з тапу. */
export function agreedOn(v: View, guessers: readonly UserId[], marks: Record<UserId, number> = v.marks): number | null {
  if (v.phase !== 'guess' || guessers.length < 2) return null;
  const card = marks[guessers[0]];
  if (card === undefined || v.board[card]?.by !== null) return null;
  return guessers.every((p) => marks[p] === card) ? card : null;
}

/** Плитка, що перевертається, лише поки вона відкрита: реванш до кінця перевороту дає нову закриту плитку з тим самим індексом. */
export const flipOn = (v: View, card: number | null): number | null => (card !== null && v.board[card]?.by != null ? card : null);

/** Стрілка по сітці 5×5: сусідня плитка або null на краю. */
export function gridStep(i: number, key: string): number | null {
  const [r, c] = [Math.floor(i / 5), i % 5];
  const [dr, dc] = key === 'ArrowUp' ? [-1, 0] : key === 'ArrowDown' ? [1, 0] : key === 'ArrowLeft' ? [0, -1] : key === 'ArrowRight' ? [0, 1] : [0, 0];
  if (dr === 0 && dc === 0) return null;
  const [nr, nc] = [r + dr, c + dc];
  return nr < 0 || nr > 4 || nc < 0 || nc > 4 ? null : nr * 5 + nc;
}

/** Що щойно сталося, для скрінрідера: відкрита плитка і чий тепер хід, якщо він змінився (відкриттям чи «Завершити хід»). */
export function news(v: View): { card: number | null; turn: Team | null } {
  const e = v.log.at(-1), prev = v.log.at(-2);
  if (e?.kind === 'reveal') return { card: e.card, turn: null };
  if (e?.kind === 'turn') return { card: prev?.kind === 'reveal' ? prev.card : null, turn: e.team };
  return { card: null, turn: null };
}

/** Відкриття, яке цей екран бачив наживо, коли плитка лягла: плитка й останній хід після неї, хоч би що лог мав далі
 *  (за переворот могла прийти нова підказка, і news її вже не бачить). */
export function revealNews(v: View, card: number): { card: number; turn: Team | null } {
  const at = v.log.findLast((e) => e.kind === 'reveal' && e.card === card)?.n ?? Infinity;
  let turn: Team | null = null;
  for (const e of v.log) if (e.kind === 'turn' && e.n > at) turn = e.team;
  return { card, turn };
}

/** Класи плитки: відкрита (is-*), ключ капітана чи кінця (k-*), чипи (is-pick, is-mine), задумана капітаном (is-target), згода команди (is-all). */
export function tileClass(v: View, card: number, me: UserId, o: { mine: number | null; targets: readonly number[]; last: number | null; all?: number | null }): string {
  const t = v.board[card];
  const c = ['tile'];
  if (t.by !== null) {
    c.push(`is-${t.key}`);
    if (card === o.last) c.push('is-last');
    return c.join(' ');
  }
  if (t.key) c.push(`k-${t.key}`);
  if (card === o.mine) c.push('is-mine');
  else if (marksOn(v, card, me).length) c.push('is-pick');
  if (card === o.all) c.push('is-all');
  if (o.targets.includes(card)) c.push('is-target');
  return c.join(' ');
}

/** Задуманих плиток не більше, ніж приймає дія clue (targets.max(9) у types.ts). */
export const MAX_TARGETS = 9;

export type Num = number | 'inf';
const NUMS: Num[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'inf'];
/** Число підказки кроком: 0…9, далі ∞. З порожнього + дає 1, − дає 0. */
export function step(n: Num | null, d: 1 | -1): Num {
  if (n === null) return d > 0 ? 1 : 0;
  return NUMS[Math.min(NUMS.length - 1, Math.max(0, NUMS.indexOf(n) + d))];
}
/** Число дорівнює кількості задуманих плиток, поки капітан не змінив його сам. */
export const clueNumber = (manual: Num | null, targets: readonly number[]): Num | null => manual ?? (targets.length || null);

/** Слово на плитці: перша велика, решта як у словнику (так рахує wordEm). */
export const tileWord = (w: string) => w.charAt(0).toLocaleUpperCase('uk') + w.slice(1);
