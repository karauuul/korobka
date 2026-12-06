// Фішки й іконки головної: фішка це .av з base.css (лице над гранню), значок плити людини це великий контур знака.
import type { Avatar, AvatarShape } from '../shared/avatar.ts';
import { GLYPH } from '../shared/glyph.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Фішка розміру size (лице, px). label: для скрінрідера (інакше декоративна); key: щоб відрізнити нову від тієї, що вже стояла. */
export function chip(a: Avatar, size: number, o: { me?: boolean; label?: string; key?: string } = {}) {
  return `<span class="av${o.me ? ' is-me' : ''}" data-c="${a.c}" data-shape="${a.s}"${a.p === 'solid' ? '' : ` data-pat="${a.p}"`}` +
    `${o.key ? ` data-key="${esc(o.key)}"` : ''} style="--size:${size}px"${o.label ? ` role="img" aria-label="${esc(o.label)}"` : ' aria-hidden="true"'}></span>`;
}
/** Знак на плиті людини вдавлений: під чорнилом світла кромка нижнього краю (світло згори, як у всіх вдавлених місць). */
export const plateGlyph = (s: AvatarShape) => `<g class="lip" transform="translate(0 .9)">${GLYPH[s]}</g>${GLYPH[s]}`;

const ICONS = {
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  redo: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/>',
  cn: '<g fill="currentColor" stroke="none"><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><rect x="13" y="13" width="7.5" height="7.5" rx="2" opacity=".45"/></g>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M14.5 6 8.5 12l6 6"/>',
  vib: '<rect x="7.5" y="3.5" width="9" height="17" rx="2.5"/><path d="M3.5 9v6M20.5 9v6"/>',
} as const;
export type IconName = keyof typeof ICONS;
/** Знак Google (кольори з його гайдлайнів), інлайн SVG: conic-gradient прототипу лінт не пускає. */
export const googleMark = (size = 18) => `<svg class="gl" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">` +
  '<path fill="#ea4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"/>' +
  '<path fill="#4285f4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 7.2-10.4 7.2-17.6z"/>' +
  '<path fill="#fbbc05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z"/>' +
  '<path fill="#34a853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z"/></svg>';
export const ic = (n: IconName, size = 20, sw?: number) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw ?? (size <= 16 ? 2.2 : 2)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
