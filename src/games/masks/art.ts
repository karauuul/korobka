// Маски балу: плоскі SVG у сітці 100×100 (палітра сайту, без світіння й градієнтів). Одні дані на два входи: рядок для головної
// (DOM без React) і вузли для React (екран гри), бо вставка сирого HTML у React у src заборонена (lint-text).
import type { Mask } from './types.ts';

type El = [tag: 'path' | 'circle' | 'ellipse' | 'rect' | 'g', attrs: Record<string, string | number>, kids?: El[]];

const INK = '#101114';
/** Півмаска балу: лоб, вилиці, виріз над носом. Однаковий абрис у всіх, звір читається з того, що навколо. */
const FACE = 'M8 46C8 30 27 23 50 31C73 23 92 30 92 46C92 64 76 74 63 70C56 68 55 61 50 61C45 61 44 68 37 70C24 74 8 64 8 46Z';
const EYES = (c = INK): El => ['g', { fill: c }, [
  ['path', { d: 'M20 47C22 41 30 39 38 44C34 51 25 52 20 47Z' }],
  ['path', { d: 'M80 47C78 41 70 39 62 44C66 51 75 52 80 47Z' }],
]];
const ring = (n: number, r: number, cx: number, cy: number, el: (x: number, y: number, a: number) => El): El[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return el(Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cy + r * Math.sin(a)) * 10) / 10, (a * 180) / Math.PI);
  });

/** Тло картки й малюнок маски. */
export const ART: Record<Mask, { bg: string; edge: string; els: El[] }> = {
  lion: { bg: '#3a2608', edge: '#1f1404', els: [
    ...ring(14, 33, 50, 48, (x, y) => ['circle', { cx: x, cy: y, r: 12, fill: '#d98a2b' }]),
    ['circle', { cx: 50, cy: 48, r: 33, fill: '#d98a2b' }],
    ['path', { d: FACE, fill: '#ffc24a' }], EYES(),
    ['path', { d: 'M44 60h12l-6 7z', fill: '#7a3f0c' }],
  ] },
  sun: { bg: '#3d1a10', edge: '#210c06', els: [
    ...ring(12, 40, 50, 48, (x, y, a) => ['path', { d: 'M-7 0L0 -13L7 0Z', fill: '#ff8a73', transform: `translate(${x} ${y}) rotate(${a + 90})` }]),
    ['circle', { cx: 50, cy: 48, r: 34, fill: '#ff8a73' }],
    ['circle', { cx: 50, cy: 48, r: 30, fill: '#ffc24a' }],
    ['path', { d: FACE, fill: '#ffe39a' }], EYES(),
    ['path', { d: 'M40 63c6 5 14 5 20 0', fill: 'none', stroke: '#b9531e', 'stroke-width': 3.5, 'stroke-linecap': 'round' }],
  ] },
  peacock: { bg: '#0d2a2c', edge: '#061617', els: [
    ...[-50, -25, 0, 25, 50].map((a): El => ['g', { transform: `rotate(${a} 50 52)` }, [
      ['ellipse', { cx: 50, cy: 18, rx: 9, ry: 16, fill: '#6fd8ae' }],
      ['circle', { cx: 50, cy: 13, r: 5.5, fill: '#2a43c4' }],
      ['circle', { cx: 50, cy: 13, r: 2.4, fill: '#ffc24a' }],
    ]]),
    ['path', { d: FACE, fill: '#5b82ff' }], EYES(),
    ['path', { d: 'M30 36c6-4 14-4 20 1c6-5 14-5 20-1', fill: 'none', stroke: '#6fd8ae', 'stroke-width': 3.5, 'stroke-linecap': 'round' }],
  ] },
  cat: { bg: '#261f4a', edge: '#0f0b20', els: [
    ['path', { d: 'M12 40L18 12L38 30Z', fill: '#b7a6ff' }],
    ['path', { d: 'M88 40L82 12L62 30Z', fill: '#b7a6ff' }],
    ['path', { d: 'M18 34L21 20L31 30Z', fill: '#ff9ccc' }],
    ['path', { d: 'M82 34L79 20L69 30Z', fill: '#ff9ccc' }],
    ['path', { d: FACE, fill: '#b7a6ff' }], EYES(),
    ['path', { d: 'M46 59h8l-4 5z', fill: '#ff9ccc' }],
    ['path', { d: 'M8 58l16-3M8 66l16-6M92 58l-16-3M92 66l-16-6', fill: 'none', stroke: '#ece5d6', 'stroke-width': 2.4, 'stroke-linecap': 'round' }],
  ] },
  raven: { bg: '#8db2ff', edge: '#3a54a6', els: [
    ['path', { d: 'M30 32L36 12L44 28L50 6L56 28L64 12L70 32Z', fill: '#2b2d3b' }],
    ['path', { d: FACE, fill: '#2b2d3b' }],
    ['path', { d: 'M42 50C44 46 56 46 58 50L52 92C51 95 49 95 48 92Z', fill: '#ece5d6' }],
    ['path', { d: 'M50 50V90', stroke: '#84838f', 'stroke-width': 2 }],
    EYES('#8db2ff'),
  ] },
  fox: { bg: '#2e1208', edge: '#180803', els: [
    ['path', { d: 'M10 42L16 8L40 30Z', fill: '#ff6b3d' }],
    ['path', { d: 'M90 42L84 8L60 30Z', fill: '#ff6b3d' }],
    ['path', { d: 'M17 32L20 17L31 28Z', fill: INK }],
    ['path', { d: 'M83 32L80 17L69 28Z', fill: INK }],
    ['path', { d: FACE, fill: '#ff6b3d' }],
    ['path', { d: 'M8 46C14 60 30 70 50 88C70 70 86 60 92 46C80 58 64 58 50 60C36 58 20 58 8 46Z', fill: '#f3f1ec' }],
    EYES(),
    ['circle', { cx: 50, cy: 85, r: 4.5, fill: INK }],
  ] },
  owl: { bg: '#2a2016', edge: '#15100a', els: [
    ['path', { d: 'M14 30L22 10L34 26Z', fill: '#a87c4f' }],
    ['path', { d: 'M86 30L78 10L66 26Z', fill: '#a87c4f' }],
    ['path', { d: FACE, fill: '#a87c4f' }],
    ['circle', { cx: 31, cy: 46, r: 15, fill: '#ece5d6' }],
    ['circle', { cx: 69, cy: 46, r: 15, fill: '#ece5d6' }],
    ['circle', { cx: 31, cy: 46, r: 8, fill: INK }],
    ['circle', { cx: 69, cy: 46, r: 8, fill: INK }],
    ['path', { d: 'M44 56h12l-6 12z', fill: '#ffc24a' }],
  ] },
  parrot: { bg: '#1c2a0c', edge: '#0e1606', els: [
    ...[-28, -12, 6].map((a): El => ['ellipse', { cx: 50, cy: 16, rx: 6, ry: 15, fill: a === -12 ? '#ff6b3d' : '#cfe86a', transform: `rotate(${a} 50 40)` }]),
    ['path', { d: FACE, fill: '#cfe86a' }],
    ['path', { d: 'M30 50c4-4 10-4 14 0M56 50c4-4 10-4 14 0', fill: 'none', stroke: '#6fd8ae', 'stroke-width': 3 }],
    EYES(),
    ['path', { d: 'M40 52C42 44 60 42 64 54C66 64 60 76 50 80C54 72 54 64 48 60C45 58 41 57 40 52Z', fill: '#ff6b3d' }],
  ] },
  hare: { bg: '#2a1c2a', edge: '#150d15', els: [
    ['ellipse', { cx: 34, cy: 18, rx: 8.5, ry: 22, fill: '#ece5d6', transform: 'rotate(-14 34 36)' }],
    ['ellipse', { cx: 66, cy: 18, rx: 8.5, ry: 22, fill: '#ece5d6', transform: 'rotate(14 66 36)' }],
    ['ellipse', { cx: 34, cy: 18, rx: 4, ry: 16, fill: '#ff9ccc', transform: 'rotate(-14 34 36)' }],
    ['ellipse', { cx: 66, cy: 18, rx: 4, ry: 16, fill: '#ff9ccc', transform: 'rotate(14 66 36)' }],
    ['path', { d: FACE, fill: '#ece5d6' }], EYES(),
    ['path', { d: 'M45 60h10l-5 5z', fill: '#ff9ccc' }],
  ] },
  moth: { bg: '#2b1022', edge: '#160711', els: [
    ['path', { d: 'M50 40C36 14 8 10 4 28C2 42 20 50 38 48Z', fill: '#ff9ccc' }],
    ['path', { d: 'M50 40C64 14 92 10 96 28C98 42 80 50 62 48Z', fill: '#ff9ccc' }],
    ['path', { d: 'M40 56C24 60 12 76 22 86C32 92 44 76 46 62Z', fill: '#ff9ccc' }],
    ['path', { d: 'M60 56C76 60 88 76 78 86C68 92 56 76 54 62Z', fill: '#ff9ccc' }],
    ['circle', { cx: 18, cy: 28, r: 5, fill: '#b7a6ff' }], ['circle', { cx: 82, cy: 28, r: 5, fill: '#b7a6ff' }],
    ['circle', { cx: 26, cy: 78, r: 3.5, fill: '#b7a6ff' }], ['circle', { cx: 74, cy: 78, r: 3.5, fill: '#b7a6ff' }],
    ['path', { d: 'M44 34C42 24 36 18 32 16M56 34C58 24 64 18 68 16', fill: 'none', stroke: '#ece5d6', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['path', { d: 'M24 46C24 36 36 32 50 37C64 32 76 36 76 46C76 58 66 62 58 60C54 59 53 55 50 55C47 55 46 59 42 60C34 62 24 58 24 46Z', fill: '#ece5d6' }],
    ['g', { fill: INK }, [['ellipse', { cx: 38, cy: 46, rx: 6, ry: 4 }], ['ellipse', { cx: 62, cy: 46, rx: 6, ry: 4 }]]],
  ] },
};

/** Сорочка: ромбова сітка арлекіна й мала маска посередині. */
export const BACK: El[] = [
  ['rect', { width: 100, height: 100, fill: '#36275c' }],
  ['path', { d: 'M-20 0L50 70L120 0M-20 40L50 110L120 40M-20 -40L50 30L120 -40M-20 80L50 150L120 80', fill: 'none', stroke: '#4d3a7d', 'stroke-width': 3 }],
  ['path', { d: 'M-20 0L50 -70M-20 40L50 -30L120 40M-20 80L50 10L120 80M-20 120L50 50L120 120', fill: 'none', stroke: '#4d3a7d', 'stroke-width': 3 }],
  ['g', { transform: 'translate(25 26) scale(.5)' }, [['path', { d: FACE, fill: '#ffc24a' }], EYES('#36275c')]],
];

const attrs = (a: Record<string, string | number>) => Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('');
const str = (e: El): string => `<${e[0]}${attrs(e[1])}>${(e[2] ?? []).map(str).join('')}</${e[0]}>`;
/** Рядок SVG маски (головна). bg: з тлом картки. */
export function maskSvg(m: Mask | 'back', bg = true, cls = ''): string {
  const els = m === 'back' ? BACK : [...(bg ? [['rect', { width: 100, height: 100, fill: ART[m].bg }] as El] : []), ...ART[m].els];
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 100 100" aria-hidden="true">${els.map(str).join('')}</svg>`;
}
export type { El };

/** Картка 3:4 (головна: обкладинка й прев’ю): тло, маска по центру трохи вище середини. style: положення в стосі. */
export function cardSvg(m: Mask | 'back', style = ''): string {
  const inner = m === 'back'
    ? `<rect width="100" height="134" fill="#2a1f45"/><g transform="translate(0 17)">${BACK.slice(1).map(str).join('')}</g>`
    : `<rect width="100" height="134" fill="${ART[m].bg}"/><g transform="translate(-6 18) scale(1.12)">${ART[m].els.map(str).join('')}</g>`;
  return `<svg viewBox="0 0 100 134" preserveAspectRatio="xMidYMid slice"${style ? ` style="${style}"` : ''} aria-hidden="true">${inner}</svg>`;
}
