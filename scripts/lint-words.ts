// Lint словника Кодових імен (spec 4.6, 5.9): підгонка на 360 px і чисті символи.
import { readFileSync } from 'node:fs';
import { wordEm } from '../src/shared/fit.ts';

// Геометрія плитки телефона з agent/design/v2/06-codenames.css (@media max-width:767px):
// поля сторінки 16, дошка .cn-board виходить на 8 за поля, проміжок 5, рамка 1 і padding 3 з кожного боку.
const VIEWPORT = 360, PAGE_PAD = 16, BLEED = 8, GAP = 5, BORDER = 1, PAD = 3;
const MIN_PX = 13;
const textW = (VIEWPORT - 2 * PAGE_PAD + 2 * BLEED - 4 * GAP) / 5 - 2 * (BORDER + PAD);
const maxEm = textW / MIN_PX;
const ALPHABET = /^[абвгґдеєжзиіїйклмнопрстуфхцчшщьюя’]+$/u;

const root = new URL('../', import.meta.url);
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
