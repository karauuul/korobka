// Фішки й іконки головної: фішка це .av з base.css (лице над гранню), значок плити людини це великий контур знака.
import type { Avatar, AvatarShape } from '../shared/avatar.ts';
import { GLYPH } from '../shared/glyph.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Фішка розміру size (лице, px). label: для скрінрідера (інакше декоративна); key: щоб відрізнити нову від тієї, що вже стояла. */
export function chip(a: Avatar, size: number, o: { me?: boolean; label?: string; key?: string } = {}) {
  return `<span class="av${o.me ? ' is-me' : ''}" data-c="${a.c}" data-shape="${a.s}"${a.p === 'solid' ? '' : ` data-pat="${a.p}"`}` +
    `${o.key ? ` data-key="${esc(o.key)}"` : ''} style="--size:${size}px"${o.label ? ` role="img" aria-label="${esc(o.label)}"` : ' aria-hidden="true"'}></span>`;
}
export const plateGlyph = (s: AvatarShape) => GLYPH[s];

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
  vib: '<rect x="7.5" y="3.5" width="9" height="17" rx="2.5"/><path d="M3.5 9v6M20.5 9v6"/>',
} as const;
export type IconName = keyof typeof ICONS;
export const ic = (n: IconName, size = 20, sw?: number) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw ?? (size <= 16 ? 2.2 : 2)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
