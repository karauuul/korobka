// Точки звуку «Хто я?»: екран кличе їх на нових записах логу (events.ts, не на першому знімку) і на новому голосі, звуки столу
// з shared/audio.ts. turn: питає наступний (аркуш виїхав); vote: голос ліг (дотик фішкою); answer: більшість сказала «так» чи «ні»
// (переворот), «не знаю» й нічия тихо деревом; open: вгадано це вердикт, здача чи вичерпані питання переворот; end: кінець партії.
// «Твій хід» стукає оболонка (signal.ts).
import { play, type Signal } from '../../shared/audio.ts';
import type { LogEntry } from './types.ts';

// одна пачка логу дає кілька подій за раз (відповідь, відкриття, новий хід, кінець): розводимо на 140 мс, інакше тротлінг 120 мс з’їв би всі, крім першої
let next = 0;
function cue(sig: Signal, vol = 1, after = 0) {
  const now = performance.now(), at = Math.max(now + after, next);
  next = at + 140;
  if (at <= now) play(sig, vol);
  else setTimeout(() => play(sig, vol), at - now);
}

export const vote = () => cue('tick', 0.7);

/** Звук запису логу. «Вгадано» звучить відкриттям (штамп), тож сама відповідь got мовчить. */
export function news(e: LogEntry) {
  switch (e.kind) {
    case 'turn': return cue('whff', 0.7);
    case 'answer': return e.out === 'yes' || e.out === 'no' ? cue('snap') : e.out === 'got' ? undefined : cue('wood', 0.6);
    case 'open': return e.status === 'got' ? cue('stamp') : cue('snap', 0.6);
    case 'over': return cue('end', 1, 200);
  }
}
