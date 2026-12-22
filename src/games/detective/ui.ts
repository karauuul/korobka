// Змовник, клієнт: чисті функції з view для екрана (без React), щоб тестувати їх окремо.
import type { PlayerId } from '../types.ts';
import type { PlayView, Recap, View } from './types.ts';

/** URL картки за її id (шлях від /cards/). */
export const cardUrl = (id: string) => `/cards/${id}`;

/** p1..pk: місця після ведучого за годинниковою стрілкою. */
export function after(seats: readonly PlayerId[], ap: PlayerId): PlayerId[] {
  const i = seats.indexOf(ap);
  return i < 0 ? [...seats] : [...seats.slice(i + 1), ...seats.slice(0, i)];
}

/** Що лежить на столі: поточний раунд або минулий (вердикт), поки новий ведучий не поклав картку слова (spec 6.3). */
export type Shown =
  | { kind: 'live'; ap: PlayerId; others: PlayerId[]; plays: PlayView[]; recap: null }
  | { kind: 'recap'; ap: PlayerId; others: PlayerId[]; plays: PlayView[]; recap: Recap };

/** late: партія щойно скінчилась, та стіл ще показує останній вирок. */
export function shown(v: View, late = false): Shown | null {
  if ((v.phase === 'word' || late) && v.last && !v.plays.length) {
    const r = v.last;
    // хто пішов після вердикту, лишається на столі минулого раунду: його картки ще лежать
    const others = [...after(v.seats.includes(r.ap) ? v.seats : [r.ap, ...v.seats], r.ap)];
    for (const p of Object.keys(r.deltas)) if (p !== r.ap && !others.includes(p)) others.push(p);
    return { kind: 'recap', ap: r.ap, others, plays: r.plays, recap: r };
  }
  if (!v.ap) return null;
  return { kind: 'live', ap: v.ap, others: v.speakers.length ? v.speakers.slice(1) : after(v.seats, v.ap), plays: v.plays, recap: null };
}

/** Картки гравця на столі за колами: [коло 1, коло 2], undefined: ще не клав, null у card: лежить сорочкою. */
export function cardsOf(plays: readonly PlayView[], p: PlayerId): [PlayView | undefined, PlayView | undefined] {
  return [plays.find((x) => x.by === p && x.pass === 1), plays.find((x) => x.by === p && x.pass === 2)];
}

/** Хто зараз має щось зробити, щоб гра йшла далі (для статусу й підсвітки місця). */
export function current(v: View): PlayerId | null {
  if (v.phase === 'word') return v.ap;
  if (v.phase === 'play') return v.queue[v.qi] ?? null;
  if (v.phase === 'discuss') return v.speakers[v.speaker] ?? null;
  return null;
}

/** Підсумки від найбільшого рахунку; при рівному рахунку більше раундів з очками вище. tie: той самий рахунок, що й у сусіда. */
export function standings(v: View): { id: PlayerId; score: number; rounds: number; tie: boolean; win: boolean }[] {
  const ids = v.over?.players ?? v.seats;
  const rows = ids.map((id) => ({ id, score: v.scores[id] ?? 0, rounds: v.scoringRounds[id] ?? 0 }))
    .sort((a, b) => b.score - a.score || b.rounds - a.rounds);
  return rows.map((r, i) => ({
    ...r,
    tie: rows.some((x, j) => j !== i && x.score === r.score),
    win: !!v.over?.winners.includes(r.id),
  }));
}

/** Хто голосував, у порядку місць: так падають фішки голосів. */
export const votersOf = (r: Recap, seats: readonly PlayerId[]) =>
  Object.keys(r.votes).filter((by) => r.votes[by]).sort((a, b) => seats.indexOf(a) - seats.indexOf(b));

/** Голоси проти кожного в розіграному раунді. */
export function tally(r: Recap): Record<PlayerId, PlayerId[]> {
  const out: Record<PlayerId, PlayerId[]> = {};
  for (const [by, t] of Object.entries(r.votes)) if (t) (out[t] ??= []).push(by);
  return out;
}

/** Сцена скінчилась (або її й не було): усе на місці. */
export const DONE = 99;
export type Scene = { kind: string | null; epoch: unknown; step: number; live: boolean };
/** Чистий крок сцени: нова kind починається з 0, лише коли попередня їй передує (runs) на тому самому сокеті й у тій самій партії і рух
 *  увімкнено; інакше одразу кінець. live: подія сталась на очах, навіть якщо без руху (тоді звук усе одно лунає). */
export function sceneStep(was: Scene | null, kind: string | null, epoch: unknown, runs: (prev: string | null) => boolean, still: boolean): Scene {
  if (was && was.kind === kind && was.epoch === epoch) return was;
  const live = !!was && was.epoch === epoch && kind !== null && runs(was.kind);
  return { kind, epoch, live, step: live && !still ? 0 : DONE };
}

/** Рука, у якій місця не рухаються: нова картка стає туди, звідки зіграли; інша партія чи інша кількість карток: як роздали. */
export function keepHand(old: readonly string[], hand: string[]): string[] {
  const fresh = hand.filter((c) => !old.includes(c));
  return old.length === hand.length ? old.map((c) => (hand.includes(c) ? c : fresh.shift()!)) : hand;
}
