// Історія вечора (RoomView.evening, В18): +N за вечір, серії перемог, плитки стрічки «Вечір». Спільне для кімнати, гри й тестів.
import type { MemberView, Played, UserId } from './protocol.ts';

/** +N за вечір: перемоги кожного в партіях вечора. */
export function gains(ev: readonly Played[]): Record<UserId, number> {
  const out: Record<UserId, number> = {};
  for (const p of ev) for (const id of p.winners) out[id] = (out[id] ?? 0) + 1;
  return out;
}

/** Таблиця вечора: хто грав і ще є в кімнаті, за перемогами; рівні в порядку входу. */
export function standings(ev: readonly Played[], members: readonly MemberView[]) {
  const won = gains(ev), played = new Set(ev.flatMap((p) => p.players));
  return members.filter((m) => played.has(m.id)).map((m) => ({ m, wins: won[m.id] ?? 0 })).sort((a, b) => b.wins - a.wins);
}

/** Поточна серія: перемоги поспіль від останньої партії, яку людина грала. Партії без неї й партії без переможця
 *  (той, хто керує, завершив посеред гри) серію не рвуть; спільна поразка (Кодові імена вдвох) рве. */
export function streaks(ev: readonly Played[]): Record<UserId, number> {
  const out: Record<UserId, number> = {}, done = new Set<UserId>();
  for (let i = ev.length - 1; i >= 0; i--) {
    if (!ev[i].winners.length && ev[i].reason !== 'black' && ev[i].reason !== 'miss') continue;
    for (const id of ev[i].players) {
      if (done.has(id)) continue;
      if (ev[i].winners.includes(id)) out[id] = (out[id] ?? 0) + 1;
      else done.add(id);
    }
  }
  return out;
}

/** Тривалість вечора в хвилинах: від початку першої партії до кінця останньої, щонайменше 1. */
export const spanMin = (ev: readonly Played[]) => (ev.length ? Math.max(1, Math.round((ev.at(-1)!.finishedAt - ev[0].startedAt) / 60_000)) : 0);

/** Плитка стрічки: колір команди-переможця, чорна (програш через чорну картку), нейтральна (без переможця) чи переможці без команд. */
export type Pip = { kind: 'a' | 'b' | 'x' | 'n' | 'w'; score: string | null };
export function pip(p: Played): Pip {
  const w = p.team ?? null, o = w === 'a' ? 'b' : 'a';
  // рахунок «переможець:суперник», без переможця «помаранчеві:сині»
  const score = p.found ? (w ? `${p.found[w]}:${p.found[o]}` : `${p.found.a}:${p.found.b}`) : null;
  if (p.reason === 'black') return { kind: 'x', score };
  if (w) return { kind: w, score };
  return { kind: p.winners.length ? 'w' : 'n', score };
}
