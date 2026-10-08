// Boot JSON, OG і ін’єкція в HTML (spec v2 4.3). Без побічних ефектів і без БД: його імпортує і vite.config.ts.
import type { IndexBoot, RoomBoot } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';

/** JSON у <script> з екрануванням кожного «<», тож вміст не закриє тег. */
export const bootTag = (data: unknown) =>
  `<script type="application/json" id="boot">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

/** Підставляє boot замість <!--boot-->. Функція-заміна, бо рядок-заміна розгорнув би $& з даних. */
export const injectBoot = (html: string, data: unknown) => html.replace('<!--boot-->', () => bootTag(data));

/** GET /. Без data (Vite dev віддає HTML сам, cookie тут лише для сумісності виклику) boot не вставляється,
 *  і клієнт бере його з GET /api/boot. */
export const renderIndex = (html: string, _cookie?: string, data?: IndexBoot) => (data ? injectBoot(html, data) : html);

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** GET /r/:code: boot і OG. Ніки задають люди, тож усе в атрибутах екранується. image абсолютний URL або порожній. */
export function renderRoom(html: string, boot: RoomBoot, image: string) {
  const title = S.roomTitle(boot.code);
  const og = `<meta property="og:title" content="${title}">` +
    (boot.present.length ? `<meta property="og:description" content="${esc(boot.present.map((p) => p.name).join(', '))}">` : '') +
    (image ? `<meta property="og:image" content="${esc(image)}">` : '');
  return injectBoot(html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`).replace('<!--og-->', () => og), boot);
}
