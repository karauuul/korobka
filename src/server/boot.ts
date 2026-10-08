// Boot JSON і ін’єкція в HTML (spec 2.4, 3.8). Без побічних ефектів, тож його імпортує і vite.config.ts.
import { readFileSync } from 'node:fs';
import { GAMES, type GameId } from '../games/meta.ts';
import { wordEm } from '../shared/fit.ts';
import { S } from '../shared/strings/index.ts';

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

/** Квиток повернення (spec 2.6): лежить під квитком коду. Корінець у темній фарбі гри, 4 цифри, решта в aria-label.
 *  Рендерить сервер, тож квиток не з’являється після завантаження. code це 4 цифри, game з реєстру, count число: екранувати нічого. */
const backTicket = ({ code, game, count }: LastRoom) =>
  `<a class="obj ticket ticket--back" data-game="${game}" data-h="1" href="/r/${code}" aria-label="${S.backAria(code, game, count)}">` +
  `<span class="sh" aria-hidden="true"><span class="cast"></span></span><span class="contact"></span>` +
  `<span class="body ticket__paper inked"><span class="ticket__stub" aria-hidden="true">№</span><span class="ticket__digits">${code}</span></span></a>`;

/** GET /: квиток повернення і boot JSON. Сесійне cookie kb_dealt: роздача вже була в цій сесії,
 *  тож data-intro (світло клацає, ігри виїжджають з-під кришки) стоїть уже в HTML лише на першому завантаженні сесії. */
export function renderIndex(html: string, cookie = '', data = boot()) {
  const dealt = /(?:^|;\s*)kb_dealt=1(?:;|$)/.test(cookie);
  let page = dealt ? html : html.replace(/<html\b[^>]*/, (m) => m + ' data-intro');
  page = page.replace('<!--back-->', () => (data.lastRoom ? backTicket(data.lastRoom) : ''));
  return injectBoot(page, data);
}

/** GET /r/:code: гра, її назва й цифри вже в HTML. Перехід сторінок знімає нову сторінку на першому кадрі, до модуля,
 *  тож коробка гри мусить бути намальована без JS. */
export function renderRoom(html: string, code: string, game: GameId) {
  return injectBoot(html.replace(/<html\b[^>]*/, (m) => `${m} data-game="${game}"`)
    .replaceAll('<!--title-->', GAMES[game].title).replaceAll('<!--code-->', code)
    .replace(/<title>[^<]*<\/title>/, `<title>${S.roomTitle(code)}</title>`), { me: null, code, game, phase: 'setup', members: [] });
}
