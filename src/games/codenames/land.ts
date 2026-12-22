// Плитка лягла (Game.tsx LAND_AT): до цієї миті замах однаковий, а відповідь столу різна. Своя: сусіди підстрибують. Чорна б’є об стіл,
// і від неї кільцем розходиться хвиля по всіх плитках; далі тиша. Чужа й нейтральна просто сідають. Анімації ставимо лише тут, у мить
// удару: готові наперед видали б колір ще в повітрі. Лише transform поверх плиток, розкладка стоїть.
import { A, EO, off } from '../../shared/motion.ts';

const RING = 34, JUMP = 260;
export function land(tiles: HTMLElement[], card: number, kind: 'own' | 'black' | 'other') {
  if (off() || kind === 'other') return [];
  const [r, c] = [Math.floor(card / 5), card % 5];
  return tiles.flatMap((el, i) => {
    const dr = Math.abs(Math.floor(i / 5) - r), dc = Math.abs(i % 5 - c), far = Math.hypot(dr, dc);
    if (kind === 'own') return far && Math.max(dr, dc) === 1 ? A(el, [{ translate: '0 0' }, { translate: '0 -3px', offset: 0.35 }, { translate: '0 0' }], { duration: 180, easing: EO }) ?? [] : [];
    return A(el, far ? [{ translate: '0 0' }, { translate: '0 -7px', offset: 0.35 }, { translate: '0 0' }] : [{ scale: '1.1 .88' }, { scale: '1 1' }], { duration: JUMP, delay: far * RING, easing: EO }) ?? [];
  });
}
