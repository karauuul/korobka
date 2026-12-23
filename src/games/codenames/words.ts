// Словник плиток (spec 5.9) і перевірка слова компанії на сервері: own.ts плюс дублі зі словником. Спільне для lint-words і сервера.
import { readFileSync } from 'node:fs';
import { TILE, ownCheck, type OwnCode } from './own.ts';

export { ALPHABET, MAX_EM, OWN_MAX, TILE_PX, tileError } from './own.ts';

const src = new URL('../../', import.meta.url);

export const WORDS = readFileSync(new URL('games/codenames/words.uk.txt', src), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// Геометрія плитки з own.ts мусить збігатися з tokens.css (= agent/design/v2/06-codenames.css, @media max-width:767px).
// Перший збіг: базові значення :root для телефона, а не перевизначення в @media.
const tokens = readFileSync(new URL('styles/tokens.css', src), 'utf8');
const px = (name: string) => {
  const m = tokens.match(new RegExp(`${name}:\\s*([\\d.]+)px`));
  if (!m) throw new Error(`немає ${name} у tokens.css`);
  return Number(m[1]);
};
for (const [name, v] of [['--board-gutter', TILE.gutter], ['--board-gap', TILE.gap], ['--tile-pad', TILE.pad]] as const) {
  if (px(name) !== v) throw new Error(`${name}: у tokens.css ${px(name)} px, в own.ts TILE ${v} px`);
}

/** Двійники словника, яких не ловить спільний початок (twins у rules.ts): на одне поле разом не лягають. lint-words звіряє їх зі словником. */
export const TWINS: readonly (readonly [string, string])[] = [
  ['гора', 'гірка'], ['рука', 'ручка'], ['ялиця', 'ялинка'], ['цукор', 'цукерка'], ['вітер', 'вітрило'], ['коло', 'кільце'],
  ['учитель', 'учень'], ['кухня', 'кухар'], ['ніс', 'носоріг'], ['око', 'окуляри'],
];

const DICT = new Set(WORDS);

/** Слово компанії: нормалізоване слово або код відмови. `own`: слова, що вже є в кімнаті. */
export function ownWord(raw: string, own: readonly string[]): { word: string } | { code: OwnCode } {
  return ownCheck(raw, own, (w) => DICT.has(w));
}
