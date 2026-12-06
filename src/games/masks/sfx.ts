// Точки звуку Балу масок: екран кличе їх на подіях логу (лише нові записи, не на першому знімку), звуки столу з shared/audio.ts.
// reveal: заявники відкрили маски (переворот); end: кінець партії. Обміни, оголошення, дукати й своє підглядання мовчать: вони часті
// або видні під пальцем. «Твій хід» стукає оболонка (signal.ts).
import { play, type Signal } from '../../shared/audio.ts';

export type Sfx = { reveal(): void; end(): void };

// відкриття й кінець можуть прийти однією пачкою логу: розводимо їх на 140 мс, інакше тротлінг 120 мс з’їв би другий
let next = 0;
function cue(sig: Signal, vol = 1, after = 0) {
  const now = performance.now(), at = Math.max(now + after, next);
  next = at + 140;
  if (at <= now) play(sig, vol);
  else setTimeout(() => play(sig, vol), at - now);
}

export const sfx: Sfx = {
  reveal: () => cue('snap'),
  end: () => cue('end', 1, 200),
};
