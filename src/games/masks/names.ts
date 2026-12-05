// Назви масок окремо від types.ts (там zod): їх бере модуль текстів, який вантажать і головна, і кімната.
import type { Mask } from './types.ts';

export const MASK_NAME: Record<Mask, string> = {
  lion: 'Лев', sun: 'Сонце', peacock: 'Павич', cat: 'Кіт', raven: 'Ворон', fox: 'Лис', owl: 'Сова', parrot: 'Папуга', hare: 'Заєць', moth: 'Метелик',
};
