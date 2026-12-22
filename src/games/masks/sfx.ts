// Точки звуку Балу масок: екран кличе їх на подіях логу (лише нові записи, не на першому знімку), звуки столу з shared/audio.ts.
// open: перевернулась маска заявника, кожна наступна трохи вище; stamp: вердикт, печатка самозванцю, з вібрацією; end: кінець партії.
// Обміни, оголошення, дукати й своє підглядання мовчать: вони часті або видні під пальцем. «Твій хід» стукає оболонка (signal.ts).
import { feel, play } from '../../shared/audio.ts';

export type Sfx = { open(i: number): void; stamp(): void; end(): void };

// відкриття й кінець можуть прийти однією пачкою логу: розводимо їх на 140 мс, інакше тротлінг 120 мс з’їв би другий
let next = 0;
function cue(run: () => void, after = 0) {
  const now = performance.now(), at = Math.max(now + after, next);
  next = at + 140;
  if (at <= now) run();
  else setTimeout(run, at - now);
}

export const sfx: Sfx = {
  open: (i) => cue(() => play('snap', 1, 1 + 0.06 * i)),
  stamp: () => cue(() => feel('stamp')),   // печатка самозванцю після останнього перевороту (вердикт, audio.ts)
  end: () => cue(() => play('end'), 200),
};
