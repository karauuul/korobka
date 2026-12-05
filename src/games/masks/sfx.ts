// Точки звуку Балу масок: екран кличе їх на подіях логу (лише нові записи, не на першому знімку), звуки столу з shared/audio.ts.
// swap: маски повернулись з-під столу, однаково «міняв» чи ні (той самий запис логу, той самий звук); reveal: заявники відкрили
// маски, серед них завжди самозванець (власник маски один), тож за переворотом вирок; coin: дукати перелетіли (n: скільки);
// claim: оголошення; peek: я підглянув; end: кінець партії. «Твій хід» стукає оболонка (signal.ts).
import { play, type Signal } from '../../shared/audio.ts';

export type Sfx = { swap(): void; reveal(): void; coin(n: number): void; claim(): void; peek(): void; end(): void };

// одна пачка логу дає кілька подій за раз (відкриття, штраф, кінець): розводимо їх на 140 мс, інакше тротлінг 120 мс з’їв би всі, крім першої
let next = 0;
function cue(sig: Signal, vol = 1, after = 0) {
  const now = performance.now(), at = Math.max(now + after, next);
  next = at + 140;
  if (at <= now) play(sig, vol);
  else setTimeout(() => play(sig, vol), at - now);
}

export const sfx: Sfx = {
  swap: () => cue('shuffle', 0.6),
  reveal: () => { cue('snap'); cue('stamp', 1, 280); },
  coin: () => cue('tick', 0.7),
  claim: () => cue('wood'),
  peek: () => cue('snap', 0.5),
  end: () => cue('end', 1, 200),
};
