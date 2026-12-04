// Контури знаків фішки (ті самі, що в base.css [data-shape]): для великого знака на плиті людини, де маска не дає кольору чорнила.
import type { AvatarShape } from './avatar.ts';

export const GLYPH: Record<AvatarShape, string> = {
  leaf: '<path d="M6 94V52A46 46 0 0 1 52 6h42v42a46 46 0 0 1-46 46z"/>',
  ring: '<path fill-rule="evenodd" d="M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92zm0 28a18 18 0 1 1 0 36a18 18 0 1 1 0-36z"/>',
  tri: '<path d="M41.3 10.5a10 10 0 0 1 17.4 0l38 66.5A10 10 0 0 1 88 92H12a10 10 0 0 1-8.7-15z"/>',
  plus: '<path d="M40 6h20a5 5 0 0 1 5 5v24h24a5 5 0 0 1 5 5v20a5 5 0 0 1-5 5H65v24a5 5 0 0 1-5 5H40a5 5 0 0 1-5-5V65H11a5 5 0 0 1-5-5V40a5 5 0 0 1 5-5h24V11a5 5 0 0 1 5-5z"/>',
  rhomb: '<path d="M42.2 5.8a11 11 0 0 1 15.6 0l36.4 36.4a11 11 0 0 1 0 15.6L57.8 94.2a11 11 0 0 1-15.6 0L5.8 57.8a11 11 0 0 1 0-15.6z"/>',
  arch: '<path d="M6 94V50a44 44 0 0 1 88 0v44H69V50a19 19 0 0 0-38 0v44z"/>',
  drop: '<path d="M50 4C62 22 86 42 86 62a36 36 0 0 1-72 0C14 42 38 22 50 4z"/>',
  clover: '<circle cx="50" cy="27" r="23"/><circle cx="73" cy="50" r="23"/><circle cx="50" cy="73" r="23"/><circle cx="27" cy="50" r="23"/><rect x="30" y="30" width="40" height="40"/>',
};
