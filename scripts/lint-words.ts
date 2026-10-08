// Lint словника Кодових імен (spec 4.6, 5.9): підгонка на 360 px і чисті символи.
import { readFileSync } from 'node:fs';
import { wordEm } from '../src/shared/fit.ts';

const root = new URL('../', import.meta.url);
// Геометрія плитки телефона з tokens.css (= agent/design/v2/06-codenames.css, @media max-width:767px).
// Перший збіг: базові значення :root для телефона, а не перевизначення в @media.
const tokens = readFileSync(new URL('src/styles/tokens.css', root), 'utf8');
const px = (name: string) => {
  const m = tokens.match(new RegExp(`${name}:\\s*([\\d.]+)px`));
  if (!m) throw new Error(`немає ${name} у tokens.css`);
  return Number(m[1]);
};
// ROUND: запас на Chrome під Linux і Android, що округлює ширину тексту до цілого пікселя (той самий 1px у codenames.css)
const VIEWPORT = 360, BORDER = 1, ROUND = 1;
const MIN_PX = 13;
const textW = (VIEWPORT - 2 * px('--board-gutter') - 4 * px('--board-gap')) / 5 - 2 * (BORDER + px('--tile-pad')) - ROUND;
const maxEm = textW / MIN_PX;
const ALPHABET = /^[абвгґдеєжзиіїйклмнопрстуфхцчшщьюя’]+$/u;

const lines = readFileSync(new URL('src/games/codenames/words.uk.txt', root), 'utf8').split(/\r?\n/);
const words = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const bad: string[] = [];
const seen = new Set<string>();
for (const w of words) {
  if (!ALPHABET.test(w)) bad.push(`${w}: символи поза абеткою, пробіл, дефіс або не той апостроф`);
  else if (wordEm(w) > maxEm) bad.push(`${w}: ${wordEm(w).toFixed(3)} em > ${maxEm.toFixed(3)} (${(textW / wordEm(w)).toFixed(1)} px)`);
  if (seen.has(w)) bad.push(`${w}: повтор`);
  seen.add(w);
}

const longest = words.reduce((a, b) => (wordEm(b) > wordEm(a) ? b : a), words[0] ?? '');
console.log(`lint-words: ${words.length} слів, плитка ${textW.toFixed(1)} px, межа ${maxEm.toFixed(3)} em, найширше «${longest}» ${wordEm(longest).toFixed(3)} em`);
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
