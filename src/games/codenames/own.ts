// Перевірка слова плитки без node-залежностей (spec 4.6, 5.9): клієнт перевіряє слова компанії до надсилання,
// сервер (words.ts) тією самою логікою плюс дублі зі словником, якого клієнт не має.
import { ownEm, wordEm } from '../../shared/fit.ts';
import { normalizeWord } from '../../shared/text.ts';

// Геометрія плитки телефона (tokens.css, @media max-width:767px): words.ts звіряє ці числа з tokens.css на старті сервера й у lint-words
export const TILE = { viewport: 360, gutter: 8, gap: 5, pad: 3, border: 1, minPx: 13 };
export const TILE_PX = (TILE.viewport - 2 * TILE.gutter - 4 * TILE.gap) / 5 - 2 * (TILE.border + TILE.pad);
export const MAX_EM = TILE_PX / TILE.minPx;
const L = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
/** Літери абетки; апостроф лише одиночний між літерами (сім’я, а не ’ліс, ліс’ чи лі’’с). */
export const ALPHABET = new RegExp(`^[${L}]+(?:’[${L}]+)*$`, 'u');

/** Скільки знаків разом бере addWords (zod у types.ts): стільки ж, скільки поле панелі. */
export const ADD_CHARS = 400;
/** Скільки слів може мати компанія. */
export const OWN_MAX = 200;
export type OwnCode = 'WORD_FORMAT' | 'WORD_WIDE' | 'WORD_DUP' | 'WORDS_FULL';

/** Чому слово не годиться для плитки: поза абеткою (пробіл, дефіс, латиниця, зайвий апостроф) чи ширше за плитку.
 *  Слово вже нормалізоване. `em`: оцінка ширини, для слів компанії з запасом (ownEm). */
export function tileError(w: string, em: (w: string) => number = wordEm): 'WORD_FORMAT' | 'WORD_WIDE' | null {
  if (!ALPHABET.test(w)) return 'WORD_FORMAT';
  return em(w) > MAX_EM ? 'WORD_WIDE' : null;
}

/** Слово компанії без словника: нормалізоване слово або код відмови. `own`: слова, що вже є в кімнаті.
 *  `dict`: є в словнику (лише сервер це знає). */
export function ownCheck(raw: string, own: readonly string[], dict: (w: string) => boolean = () => false): { word: string } | { code: OwnCode } {
  const word = normalizeWord(raw);
  const code = tileError(word, ownEm) ?? (dict(word) || own.includes(word) ? 'WORD_DUP' : own.length >= OWN_MAX ? 'WORDS_FULL' : null);
  return code ? { code } : { word };
}
