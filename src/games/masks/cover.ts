// Обкладинка гри: три маски. Джерело для scripts/covers.py (src/assets/cover-<id>.svg), на сторінки не йде.
import { cardSvg } from './art.ts';

export const cover = () => cardSvg('fox', 'transform:translate(-56px,6px) rotate(-13deg)') + cardSvg('cat', 'transform:translate(54px,2px) rotate(11deg)') +
  cardSvg('lion', 'transform:translate(0,-14px) rotate(-2deg)');
