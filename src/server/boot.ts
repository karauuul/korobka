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

/** Ніки в розгортці: перші 5, далі «+N». */
const NAMES = 5;

/** og:description: «Грають · 12 хв · 5 онлайн · Іван, Оля, Марко». Лише з RoomBoot, тобто те, що й так бачить будь-хто з посиланням.
 *  Discord кешує розгортку, тож це знімок на мить запиту. Порожня кімната без гри дає порожній рядок. */
export function roomDescription(boot: RoomBoot) {
  const names = boot.present.map((p) => p.name), n = names.length;
  const playing = boot.game && boot.startedAt !== null ? S.ogPlaying(Math.max(1, Math.floor((boot.now - boot.startedAt) / 60_000))) : '';
  const who = n ? `${S.ogOnline(n)} · ${names.slice(0, NAMES).join(', ')}${n > NAMES ? ` +${n - NAMES}` : ''}` : '';
  return [playing, who].filter(Boolean).join(' · ');
}

/** GET /r/:code: boot і OG. Ніки задають люди, тож усе в атрибутах екранується. image абсолютний URL або порожній. */
export function renderRoom(html: string, boot: RoomBoot, image: string) {
  const description = roomDescription(boot);
  const og = `<meta property="og:site_name" content="коробка"><meta property="og:title" content="${esc(S.ogTitle(boot.code, boot.game))}">` +
    (description ? `<meta property="og:description" content="${esc(description)}">` : '') +
    (image ? `<meta property="og:image" content="${esc(image)}">` : '');
  return injectBoot(html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(S.roomTitle(boot.code))}</title>`).replace('<!--og-->', () => og), boot);
}
