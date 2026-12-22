// Boot JSON, OG і ін’єкція в HTML (spec v2 4.3). Без побічних ефектів і без БД: його імпортує і vite.config.ts.
import type { IndexBoot, RoomBoot } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';

/** JSON у <script> з екрануванням кожного «<», тож вміст не закриє тег. */
export const bootTag = (data: unknown, attrs = '') =>
  `<script type="application/json" id="boot"${attrs}>${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

/** Підставляє boot замість <!--boot-->. Функція-заміна, бо рядок-заміна розгорнув би $& з даних. */
export const injectBoot = (html: string, data: unknown, attrs = '') => html.replace('<!--boot-->', () => bootTag(data, attrs));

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

export type Preload = { js: string[]; css: string[] };

/** Чого головній ще бракує для кімнати й кожної гри: шляхи з хешами, які вона дотягує за наміром (entry/main.ts, warm). Атрибут тегу boot на GET /. */
export function warmAttr(index: string, room: string, p: { entry?: Record<string, Preload>; games?: Record<string, Preload | undefined> }) {
  const seen = new Set<string>();
  const fresh = (all: string[]) => all.filter((f) => !seen.has(f) && !index.includes(`"${f}"`));
  const list = (x?: Preload) => fresh([...x?.js ?? [], ...x?.css ?? []]);
  const base = [...new Set([...fresh([...room.matchAll(/"(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1])), ...list(p.entry?.main)])];
  for (const f of base) seen.add(f);
  if (!base.length) return '';
  return ` data-warm="${esc(JSON.stringify({ room: base, ...Object.fromEntries(Object.entries(p.games ?? {}).map(([id, x]) => [id, list(x)])) }))}"`;
}

/** GET /r/:code: boot і OG. Ніки задають люди, тож усе в атрибутах екранується. image абсолютний URL або порожній.
 *  preload: чанки обраної гри (JS/CSS) для учасника одразу, для гостя після появи форми. */
export function renderRoom(html: string, boot: RoomBoot, image: string, preload?: Preload, pick?: string, entry?: Preload) {
  // Гостеві з’єднання лише після успішного POST, коли браузер уже отримав cookie.
  html = html.replace('<html ', () => `<html data-socket="${boot.me ? esc(boot.id) : ''}" `);
  const description = roomDescription(boot);
  const og = `<meta property="og:site_name" content="коробка"><meta property="og:title" content="${esc(S.ogTitle(boot.code, boot.game))}">` +
    (description ? `<meta property="og:description" content="${esc(description)}">` : '') +
    (image ? `<meta property="og:image" content="${esc(image)}">` : '');
  const linked = new Set<string>();
  const fresh = (src: string) => {
    if (linked.has(src) || html.includes(`"${src}"`)) return false;
    linked.add(src);
    return true;
  };
  const hints = (p?: Preload) => !p ? '' : [
    ...p.css.filter(fresh).map(c => `<link rel="preload" href="${c}" as="style" crossorigin>`),
    ...p.js.filter(fresh).map(j => `<link rel="modulepreload" crossorigin href="${j}">`),
  ].join('');
  const attrs = pick && /^\w+$/.test(pick) ? ` data-pick="${pick}"` : '';
  const first = hints(entry), game = hints(preload);
  const links = first + (!boot.me && game ? `<template id="kb-game">${game}</template>` : game);
  return injectBoot(html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(S.roomTitle(boot.code))}</title>`).replace('<!--og-->', () => og + links), boot, attrs);
}
