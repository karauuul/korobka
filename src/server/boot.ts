// Boot JSON і ін’єкція в HTML (spec 2.4, 3.8). Без побічних ефектів, тож його імпортує і vite.config.ts.
import { readFileSync } from 'node:fs';
import { GAMES } from '../games/meta.ts';
import { wordEm } from '../shared/fit.ts';

const WORDS = readFileSync(new URL('../games/codenames/words.uk.txt', import.meta.url), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

/** Boot для головної: me і lastRoom з’являться разом із сесіями (етап 4). */
export function boot() {
  const word = WORDS[Math.floor(Math.random() * WORDS.length)];
  return { me: null, lastRoom: null, stackWord: { word, em: Math.round(wordEm(word) * 1000) / 1000 }, games: GAMES };
}

/** JSON у <script> з екрануванням кожного «<», тож вміст не закриє тег. */
export const bootTag = (data: unknown) =>
  `<script type="application/json" id="boot">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

/** Підставляє boot замість <!--boot-->. Функція-заміна, бо рядок-заміна розгорнув би $& з даних. */
export const injectBoot = (html: string, data: unknown) => html.replace('<!--boot-->', () => bootTag(data));

/** GET /: стан кришки з cookie kb_seen і boot JSON. */
export function renderIndex(html: string, cookie = '') {
  const seen = /(?:^|;\s*)kb_seen=1(?:;|$)/.test(cookie);
  const attrs = seen ? ' data-lid="open"' : ' data-lid="closed" data-intro';
  return injectBoot(html.replace(/<html\b[^>]*/, (m) => m + attrs), boot());
}
