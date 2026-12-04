// Обличчя гри на головній (клієнт): обкладинка, значок і, за бажанням, прев’ю-хід. Дані гри (назва, гравці, хвилини, статус) у
// маніфесті meta.ts; цей файл лише збирає src/games/<id>/home.ts. Нова гра додає свій home.ts, головна підхоплює його без змін.
// Прев’ю не знає про жанр головної: йому дають корінь і кілька функцій, він малює себе сам (DOM без React, як головна).
import type { GameId } from './meta.ts';

export type PreviewCtx = {
  phone: () => boolean;
  /** HTML моєї фішки заданого розміру (лице, px). */
  meChip: (size: number) => string;
  /** Хід зіграно (true) чи прев’ю почалось знову (false): плита показує або ховає «Грати з друзями». */
  done: (finished: boolean) => void;
};
export type Preview = {
  /** Віконце з прев’ю; плита ставить його між обкладинкою й низом. */
  el: HTMLElement;
  /** Після зміни розкладки: скільки рядів видно, висота плиток. */
  fit(): void;
  /** «Ще раз»: нова підказка, поле знову закрите. */
  reset(): void;
  /** Моя фішка змінилась: перемалювати її на відкритих словах. */
  repaintMe(): void;
};
export type HomeGame = {
  /** Значок у куті плити (SVG у сітці 24, stroke = currentColor). */
  icon: string;
  /** Обкладинка: стос карток чи сцена, HTML з inline SVG, без тексту інтерфейсу. */
  cover: () => string;
  preview?: (ctx: PreviewCtx) => Preview;
};

/** Висота віконця прев’ю: планка зверху, два ряди й зріз третього (0.45 ряду). Одна формула на всі ігри, тож віконця сусідніх плит
 *  стоять на одних лініях. r: висота ряду, gap: проміжок між рядами. */
export function wellSize(el: HTMLElement, head: HTMLElement, phone: boolean, gap: number) {
  const cs = getComputedStyle(el), r = phone ? (innerWidth < 360 ? 42 : 46) : 52;
  return { r, h: parseFloat(cs.paddingTop) + head.offsetHeight + (parseFloat(cs.rowGap) || 10) + 2 * (r + gap) + 0.45 * r };
}

const MODS = import.meta.glob<HomeGame>('./*/home.ts', { eager: true, import: 'home' });
export const homeOf = (id: GameId): HomeGame | null => MODS[`./${id}/home.ts`] ?? null;
