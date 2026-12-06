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

export function shown(v: View): Shown | null {
  if (v.phase === 'word' && v.last && !v.plays.length) {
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

/** Голоси проти кожного в розіграному раунді. */
/** Ритм вердикту (spec 6.5, «барабанний дріб»): жетони падають по одному в порядку місць, пауза, тоді штамп і звук.
 *  step: крок жетона (від 6 голосів коротший), at: мить штампа від знімка, order: хто голосував, у порядку місць. */
export function verdictBeat(r: Recap, seats: PlayerId[]) {
  const order = Object.keys(r.votes).filter((by) => r.votes[by]).sort((a, b) => seats.indexOf(a) - seats.indexOf(b));
  const step = order.length >= 6 ? 220 : 320;
  return { order, step, at: 300 + order.length * step + 600 };
}

export function tally(r: Recap): Record<PlayerId, PlayerId[]> {
  const out: Record<PlayerId, PlayerId[]> = {};
  for (const [by, t] of Object.entries(r.votes)) if (t) (out[t] ??= []).push(by);
  return out;
}
