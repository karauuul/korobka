// Реакції столу власними наліпками (decisions-log 2026-12-06): плоскі SVG у сітці 100×100 у палітрі фішок, лице над гранню
// (та сама форма нижче й темніша), чорнило --ink. Системні емодзі на різних ОС різні, а на Linux частина чорно-біла.
// Порядок той самий, що в REACTIONS (shared/chat.ts): у мережі йде індекс.
export type El = [tag: 'path' | 'circle' | 'ellipse' | 'rect' | 'g', attrs: Record<string, string | number>, kids?: El[]];

const INK = '#101114';
const ink = { fill: 'none', stroke: INK, 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
/** Лице як фішка гравця (скруглений квадрат, радіус 30%) з гранню: face зверху, edge на 7 нижче. */
const head = (face: string, edge: string): El[] => [
  ['rect', { x: 9, y: 14, width: 82, height: 80, rx: 25, fill: edge }],
  ['rect', { x: 9, y: 7, width: 82, height: 80, rx: 25, fill: face }],
];
const dot = (cx: number, cy: number, r = 6): El => ['circle', { cx, cy, r, fill: INK }];

export const STICKERS: { els: El[] }[] = [
  // клас: лайм, усмішка й підморгування
  { els: [
    ...head('#cfe86a', '#7f9426'),
    dot(36, 42),
    ['path', { d: 'M58 43q7-6 14 0', ...ink }],
    ['path', { d: 'M30 58q20 20 40 0', ...ink }],
  ] },
  // регіт: сонце, очі дужками, широкий рот, дві сльози
  { els: [
    ...head('#ffc24a', '#a8661a'),
    ['path', { d: 'M27 42q8-9 16 0M57 42q8-9 16 0', ...ink }],
    ['path', { d: 'M28 55h44q0 22-22 22q-22 0-22-22z', fill: INK }],
    ['path', { d: 'M37 69q13 10 26 0q-4 8-13 8q-9 0-13-8z', fill: '#ff8a73' }],
    ['path', { d: 'M15 44q-6 10 0 14q6-4 0-14z', fill: '#8db2ff' }],
    ['path', { d: 'M85 44q-6 10 0 14q6-4 0-14z', fill: '#8db2ff' }],
  ] },
  // ого: бузок, круглі очі, рот колом
  { els: [
    ...head('#b7a6ff', '#5b4aa8'),
    ['circle', { cx: 36, cy: 42, r: 9, fill: '#fff' }], ['circle', { cx: 64, cy: 42, r: 9, fill: '#fff' }],
    dot(36, 43, 5), dot(64, 43, 5),
    ['path', { d: 'M28 27q8-6 15-2M57 25q7-4 15 2', ...ink, 'stroke-width': 5 }],
    ['ellipse', { cx: 50, cy: 67, rx: 8, ry: 10, fill: INK }],
  ] },
  // вогонь: полум’я з гранню й оченятами
  { els: [
    ['path', { d: 'M50 100C27 100 14 84 16 64C18 47 30 40 32 24C42 32 44 42 44 48C50 38 52 22 48 6C68 16 86 38 84 64C82 86 70 100 50 100Z', fill: '#b93f17' }],
    ['path', { d: 'M50 94C27 94 14 78 16 58C18 41 30 34 32 18C42 26 44 36 44 42C50 32 52 16 48 0C68 10 86 32 84 58C82 80 70 94 50 94Z', fill: '#ff6b3d' }],
    ['path', { d: 'M50 94C36 94 28 85 29 72C30 61 38 56 40 46C46 52 46 58 46 62C52 56 56 46 54 36C66 46 72 58 71 72C70 85 63 94 50 94Z', fill: '#ffc24a' }],
    dot(43, 72, 4.5), dot(57, 72, 4.5),
  ] },
  // браво: знак-іскра сайту
  { els: [
    ['path', { d: 'M47 9C51 2 58 4 60 11L62 23C63 27 66 29 69 27L81 22C88 19 93 26 88 32L80 42C78 46 79 48 83 50L90 54C97 58 95 66 86 66L74 67C69 67 68 69 69 73L71 83C73 92 65 95 61 88L53 79C51 75 48 75 45 79L37 89C32 95 24 91 27 83L30 72C31 69 29 67 25 67L13 68C4 68 2 61 9 56L19 50C22 48 23 46 20 42L12 33C6 27 11 20 19 23L31 28C34 30 37 28 39 24Z', fill: '#b93f17', transform: 'translate(0 5)' }],
    ['path', { d: 'M47 9C51 2 58 4 60 11L62 23C63 27 66 29 69 27L81 22C88 19 93 26 88 32L80 42C78 46 79 48 83 50L90 54C97 58 95 66 86 66L74 67C69 67 68 69 69 73L71 83C73 92 65 95 61 88L53 79C51 75 48 75 45 79L37 89C32 95 24 91 27 83L30 72C31 69 29 67 25 67L13 68C4 68 2 61 9 56L19 50C22 48 23 46 20 42L12 33C6 27 11 20 19 23L31 28C34 30 37 28 39 24Z', fill: '#ff6b3d' }],
    ['path', { d: 'M37 44q5-6 10 0M53 44q5-6 10 0', ...ink, 'stroke-width': 5 }],
    ['path', { d: 'M40 54q10 9 20 0', ...ink, 'stroke-width': 5 }],
  ] },
  // ой: м’ята, зуби стиснуті, брови домиком
  { els: [
    ...head('#6fd8ae', '#2f8a66'),
    dot(36, 44, 5.5), dot(64, 44, 5.5),
    ['path', { d: 'M26 33l12-5M74 33l-12-5', ...ink, 'stroke-width': 5 }],
    ['rect', { x: 26, y: 56, width: 48, height: 18, rx: 7, fill: '#fff', stroke: INK, 'stroke-width': 5 }],
    ['path', { d: 'M26 65h48M38 56v18M50 56v18M62 56v18', stroke: INK, 'stroke-width': 4 }],
  ] },
  // хм: небо, брова вгору, рот навскоси, погляд убік
  { els: [
    ...head('#8db2ff', '#3553d4'),
    ['circle', { cx: 36, cy: 45, r: 8, fill: '#fff' }], ['circle', { cx: 64, cy: 45, r: 8, fill: '#fff' }],
    dot(40, 46, 4.5), dot(68, 46, 4.5),
    ['path', { d: 'M27 32l17-2M56 26q8-6 18 0', ...ink, 'stroke-width': 5 }],
    ['path', { d: 'M38 68l26-5', ...ink }],
  ] },
  // любов: серце-фламінго з гранню й рум’янцем
  { els: [
    ['path', { d: 'M50 96C28 80 8 64 8 42C8 26 20 16 33 16C41 16 47 21 50 27C53 21 59 16 67 16C80 16 92 26 92 42C92 64 72 80 50 96Z', fill: '#b8336a' }],
    ['path', { d: 'M50 90C28 74 8 58 8 36C8 20 20 10 33 10C41 10 47 15 50 21C53 15 59 10 67 10C80 10 92 20 92 36C92 58 72 74 50 90Z', fill: '#ff9ccc' }],
    ['path', { d: 'M33 40q5-6 10 0M57 40q5-6 10 0', ...ink, 'stroke-width': 5 }],
    ['path', { d: 'M41 52q9 8 18 0', ...ink, 'stroke-width': 5 }],
    ['ellipse', { cx: 28, cy: 50, rx: 6, ry: 4, fill: '#ff6b9a' }], ['ellipse', { cx: 72, cy: 50, rx: 6, ry: 4, fill: '#ff6b9a' }],
  ] },
];

const attrs = (a: Record<string, string | number>) => Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ');
const str = (e: El): string => `<${e[0]} ${attrs(e[1])}>${(e[2] ?? []).map(str).join('')}</${e[0]}>`;
/** Рядок SVG для DOM без React і для прев’ю. */
export const stickerSvg = (i: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${STICKERS[i].els.map(str).join('')}</svg>`;
