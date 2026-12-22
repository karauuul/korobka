// Точки звуку «Хто я?»: екран кличе їх на нових записах логу (events.ts, не на першому знімку), звуки столу з shared/audio.ts.
// Звучать лише відкриття картки (вгадано це вердикт, здача чи вичерпані питання переворот) і кінець партії; новий хід, голоси й
// відповіді на питання мовчать: вони часті, їх видно. «Твій хід» стукає оболонка (signal.ts).
import { play, type Signal } from '../../shared/audio.ts';
import { END_AT, HOLD } from './beat.ts';
import type { LogEntry } from './types.ts';

// одна пачка логу дає кілька подій за раз (відповідь, відкриття, новий хід, кінець): розводимо на 140 мс, інакше тротлінг 120 мс з’їв би всі, крім першої
let next = 0;
function cue(sig: Signal, vol = 1, after = 0) {
  const now = performance.now(), at = Math.max(now + after, next);
  next = at + 140;
  if (at <= now) play(sig, vol);
  else setTimeout(() => play(sig, vol), at - now);
}

/** Звук запису логу: відкриття картки й кінець партії. held: стіл ще тримає останню картку, тож кінець звучить разом із підсумками. */
export function news(e: LogEntry, held: boolean) {
  switch (e.kind) {
    case 'open': return e.status === 'got' ? cue('stamp', 1, 700) : cue('snap', 0.7);   // печатка падає за 700 мс (Game.tsx GOT_AT)
    case 'over': return cue('end', 1, held ? HOLD.open + END_AT : 200);
  }
}
