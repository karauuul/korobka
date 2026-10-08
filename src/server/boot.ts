// Boot JSON і ін’єкція в HTML (spec 2.4, 3.8). Без побічних ефектів, тож його імпортує і vite.config.ts.
import { readFileSync } from 'node:fs';
import { GAMES, type GameId } from '../games/meta.ts';
import { wordEm } from '../shared/fit.ts';
import { S } from '../shared/strings.uk.ts';

const WORDS = readFileSync(new URL('../games/codenames/words.uk.txt', import.meta.url), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export type LastRoom = { code: string; game: GameId; count: number };

/** Boot для головної: me і lastRoom з’являться разом із сесіями (етап 4). discord: чи налаштовано вхід через Discord.
 *  stackWords: 6 різних слів словника для стосу на лендінгу (перше лежить згори, решту роздає hover), кожне з em. */
export function boot() {
  const pool = [...WORDS];
  const stackWords = Array.from({ length: 6 }, () => {
    const [word] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    return { word, em: Math.round(wordEm(word) * 1000) / 1000 };
  });
  return {
    me: null,
    lastRoom: null as LastRoom | null,
    stackWords,
    games: GAMES,
    discord: Boolean(process.env.DISCORD_CLIENT_ID),
  };
}

/** JSON у <script> з екрануванням кожного «<», тож вміст не закриє тег. */
export const bootTag = (data: unknown) =>
  `<script type="application/json" id="boot">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

/** Підставляє boot замість <!--boot-->. Функція-заміна, бо рядок-заміна розгорнув би $& з даних. */
export const injectBoot = (html: string, data: unknown) => html.replace('<!--boot-->', () => bootTag(data));

/** Квиток повернення (spec 2.6). Рендерить сервер, тож квиток коду не зсувається після завантаження.
 *  code це 4 цифри, game з реєстру, count число: екранувати нічого. */
const backTicket = ({ code, game, count }: LastRoom) =>
  `<a class="ticket ticket--back" data-game="${game}" href="/r/${code}" aria-label="${S.backAria(code, game, count)}" style="--i:0">` +
  `<span class="ticket__paper"><span class="ticket__stub" aria-hidden="true">№</span><span class="ticket__body">` +
  `<span class="ticket__label">${S.back}</span><span class="ticket__row"><span class="ticket__digits">${code}</span>` +
  `<span class="strip">${S.backMeta(game, count)}</span></span></span></span></a>`;

/** GET /: стан кришки з cookie kb_seen, квиток повернення і boot JSON. Сесійне kb_dealt: роздача вже була в цій сесії.
 *  Відкрита коробка знімає inert з вкладки вже в HTML, щоб клавіатура працювала до JS. */
export function renderIndex(html: string, cookie = '', data = boot()) {
  const has = (name: string) => new RegExp(`(?:^|;\\s*)${name}=1(?:;|$)`).test(cookie);
  const seen = has('kb_seen');
  let page = html.replace(/<html\b[^>]*/, (m) => m + (seen ? ' data-lid="open"' : ' data-lid="closed" data-intro') + (has('kb_dealt') ? ' data-dealt' : ''));
  if (seen) page = page.replace('id="insert" inert', 'id="insert"');
  page = page.replace('<!--back-->', () => (data.lastRoom ? backTicket(data.lastRoom) : ''));
  return injectBoot(page, data);
}
