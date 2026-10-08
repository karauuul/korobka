// Профіль: нік, аватар (system.md «Аватар»), звук, вихід з кімнати.
import type { AvatarColor, AvatarPattern, AvatarShape } from '../avatar.ts';

export const profile = {
  profile: 'Профіль',
  nick: 'Нік',
  dice: 'Випадковий профіль',
  avColor: 'Колір',
  avShape: 'Форма',
  avPattern: 'Візерунок',
  colorNames: { 1: 'Сонце', 2: 'Корал', 3: 'Фламінго', 4: 'Бузок', 5: 'Небо', 6: 'М’ята', 7: 'Лайм', 8: 'Крейда' } as Record<AvatarColor, string>,
  shapeNames: {
    leaf: 'Лист', ring: 'Кільце', tri: 'Трикутник', plus: 'Хрест', rhomb: 'Ромб', arch: 'Арка', drop: 'Крапля', clover: 'Конюшина',
  } as Record<AvatarShape, string>,
  patternNames: { solid: 'Суцільний', stripes: 'Смуги', dots: 'Горох', split: 'Навпіл' } as Record<AvatarPattern, string>,
  saveFailed: 'Не вийшло зберегти',
} as const;
