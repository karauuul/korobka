// Lint словника Кодових імен (spec 4.6, 5.9): підгонка на 360 px і чисті символи. Ті самі правила сервер ставить словам компанії (words.ts).
import { wordEm } from '../src/shared/fit.ts';
import { MAX_EM, TILE_PX, TWINS, WORDS as words, tileError } from '../src/games/codenames/words.ts';

const bad: string[] = [];
const seen = new Set<string>();
for (const w of words) {
  const code = tileError(w);
  if (code === 'WORD_FORMAT') bad.push(`${w}: символи поза абеткою, пробіл, дефіс або не той апостроф`);
  else if (code === 'WORD_WIDE') bad.push(`${w}: ${wordEm(w).toFixed(3)} em > ${MAX_EM.toFixed(3)} (${(TILE_PX / wordEm(w)).toFixed(1)} px)`);
  if (seen.has(w)) bad.push(`${w}: повтор`);
  seen.add(w);
}
for (const w of TWINS.flat()) if (!seen.has(w)) bad.push(`${w}: двійник із TWINS, якого немає в словнику`);

const longest = words.reduce((a, b) => (wordEm(b) > wordEm(a) ? b : a), words[0] ?? '');
console.log(`lint-words: ${words.length} слів, плитка ${TILE_PX.toFixed(1)} px, межа ${MAX_EM.toFixed(3)} em, найширше «${longest}» ${wordEm(longest).toFixed(3)} em`);
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
