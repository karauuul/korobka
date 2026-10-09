// Слова плиток (spec 4.6, 5.9): словник, межа ширини на 360 px і перевірка слова. Спільне для lint-words і сервера (слова компанії).
import { readFileSync } from 'node:fs';
import { ownEm, wordEm } from '../../shared/fit.ts';
import { normalizeWord } from '../../shared/text.ts';

const src = new URL('../../', import.meta.url);

export const WORDS = readFileSync(new URL('games/codenames/words.uk.txt', src), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// Геометрія плитки телефона з tokens.css (= agent/design/v2/06-codenames.css, @media max-width:767px).
// Перший збіг: базові значення :root для телефона, а не перевизначення в @media.
const tokens = readFileSync(new URL('styles/tokens.css', src), 'utf8');
const px = (name: string) => {
  const m = tokens.match(new RegExp(`${name}:\\s*([\\d.]+)px`));
  if (!m) throw new Error(`немає ${name} у tokens.css`);
  return Number(m[1]);
};
const VIEWPORT = 360, BORDER = 1;
const MIN_PX = 13;
export const TILE_PX = (VIEWPORT - 2 * px('--board-gutter') - 4 * px('--board-gap')) / 5 - 2 * (BORDER + px('--tile-pad'));
export const MAX_EM = TILE_PX / MIN_PX;
const L = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
/** Літери абетки; апостроф лише одиночний між літерами (сім’я, а не ’ліс, ліс’ чи лі’’с). */
export const ALPHABET = new RegExp(`^[${L}]+(?:’[${L}]+)*$`, 'u');

/** Скільки слів може мати компанія. */
export const OWN_MAX = 200;

/** Чому слово не годиться для плитки: поза абеткою (пробіл, дефіс, латиниця, зайвий апостроф) чи ширше за плитку.
 *  Слово вже нормалізоване. `em`: оцінка ширини, для слів компанії з запасом (ownEm). */
export function tileError(w: string, em: (w: string) => number = wordEm): 'WORD_FORMAT' | 'WORD_WIDE' | null {
  if (!ALPHABET.test(w)) return 'WORD_FORMAT';
  return em(w) > MAX_EM ? 'WORD_WIDE' : null;
}

const DICT = new Set(WORDS);

/** Слово компанії: нормалізоване слово або код відмови. `own`: слова, що вже є в кімнаті. */
export function ownWord(raw: string, own: readonly string[]): { word: string } | { code: 'WORD_FORMAT' | 'WORD_WIDE' | 'WORD_DUP' | 'WORDS_FULL' } {
  const word = normalizeWord(raw);
  const code = tileError(word, ownEm) ?? (DICT.has(word) || own.includes(word) ? 'WORD_DUP' : own.length >= OWN_MAX ? 'WORDS_FULL' : null);
  return code ? { code } : { word };
}
