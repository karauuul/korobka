// коробка · дизайн v6 · спільний кіт: токени, база, іконки, фішки, плитки, кнопки.
// Усе локальне: шрифти з ./fonts, графіка CSS/SVG. Жодних radial-gradient, text-shadow, кольорових тіней.

/* ---------- люди (канон v2: колір × форма × візерунок) ---------- */
export const P = {
  ivan: { n: 'Іван', c: '#8db2ff', g: 'leaf', w: 12 },
  olya: { n: 'Оля', c: '#ff8a73', g: 'ring', pat: 'dots', w: 9 },
  marko: { n: 'Марко', c: '#ffc24a', g: 'tri', w: 7 },
  denys: { n: 'Денис', c: '#6fd8ae', g: 'plus', pat: 'split', w: 4 },
  katia: { n: 'Катя', c: '#b7a6ff', g: 'rhomb', pat: 'stripes', w: 3 },
  taras: { n: 'Тарас', c: '#cfe86a', g: 'arch' },
  lesia: { n: 'Леся', c: '#ff9ccc', g: 'drop' },
  solia: { n: 'Соля', c: '#ece5d6', g: 'clover', pat: 'stripes' },
  yulia: { n: 'Юля', c: '#ffc24a', g: 'ring', pat: 'split' },
  ostap: { n: 'Остап', c: '#6fd8ae', g: 'rhomb' },
};

const GLYPH = {
  leaf: '<path d="M6 94V52A46 46 0 0 1 52 6h42v42a46 46 0 0 1-46 46z"/>',
  ring: '<path fill-rule="evenodd" d="M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92zm0 28a18 18 0 1 1 0 36a18 18 0 1 1 0-36z"/>',
  tri: '<path d="M41.3 10.5a10 10 0 0 1 17.4 0l38 66.5A10 10 0 0 1 88 92H12a10 10 0 0 1-8.7-15z"/>',
  plus: '<path d="M40 6h20a5 5 0 0 1 5 5v24h24a5 5 0 0 1 5 5v20a5 5 0 0 1-5 5H65v24a5 5 0 0 1-5 5H40a5 5 0 0 1-5-5V65H11a5 5 0 0 1-5-5V40a5 5 0 0 1 5-5h24V11a5 5 0 0 1 5-5z"/>',
  rhomb: '<path d="M42.2 5.8a11 11 0 0 1 15.6 0l36.4 36.4a11 11 0 0 1 0 15.6L57.8 94.2a11 11 0 0 1-15.6 0L5.8 57.8a11 11 0 0 1 0-15.6z"/>',
  arch: '<path d="M6 94V50a44 44 0 0 1 88 0v44H69V50a19 19 0 0 0-38 0v44z"/>',
  drop: '<path d="M50 4C62 22 86 42 86 62a36 36 0 0 1-72 0C14 42 38 22 50 4z"/>',
  clover: '<circle cx="50" cy="27" r="23"/><circle cx="73" cy="50" r="23"/><circle cx="50" cy="73" r="23"/><circle cx="27" cy="50" r="23"/><rect x="30" y="30" width="40" height="40"/>',
};

/* ---------- іконки: сітка 24, лінія 2 ---------- */
const ICONS = {
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.500 6.500 0 0 1 13 0M16 4.600a3.500 3.500 0 0 1 0 6.800M18 14.200a6.500 6.500 0 0 1 3.500 5.800"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="3"/><path d="M15.500 8.500V6A2.500 2.500 0 0 0 13 3.500H6A2.500 2.500 0 0 0 3.500 6v7A2.500 2.500 0 0 0 6 15.500h2.500"/>',
  crown: '<path d="M4.500 17.500 3 7.500l5 4 4-6 4 6 5-4-1.500 10zM5 21h14"/>',
  cup: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.500a3 3 0 0 0 3 3M16 6h3v1.500a3 3 0 0 1-3 3M12 13v4M8.500 20h7"/>',
  play: '<path d="M7 4.900v14.200a1.200 1.200 0 0 0 1.800 1l11.600-7.100a1.200 1.200 0 0 0 0-2L8.800 3.900A1.200 1.200 0 0 0 7 4.900z" fill="currentColor" stroke="none"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  rules: '<path d="M12 6.500C10.500 5 8 4.500 4 4.500v13c4 0 6.500.500 8 2 1.500-1.500 4-2 8-2v-13c-4 0-6.500.500-8 2zM12 6.500v13"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  swap: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sound: '<path d="M3.500 9.500v5h3.600l4.900 4v-13l-4.900 4z"/><path d="M15.600 9.200a4 4 0 0 1 0 5.600M18.400 6.400a8 8 0 0 1 0 11.200"/>',
  shuffle: '<path d="M3 7h3.200c2 0 3.300 1 4.300 2.700l2.600 4.600c1 1.700 2.300 2.700 4.300 2.700H21M18 14l3 3-3 3M21 7h-3.600c-1.300 0-2.300.400-3.100 1.200M3 17h3.200c1.300 0 2.300-.400 3.100-1.200M18 4l3 3-3 3"/>',
  timer: '<circle cx="12" cy="13.500" r="7.500"/><path d="M12 9.500v4l2.500 1.500M9.500 3h5"/>',
  words: '<path d="M4 6h12M4 11h12M4 16h7M18 13v6M15 16h6"/>',
  send: '<path d="M20.500 3.500 10.500 13.500M20.500 3.500l-6.500 17-3.500-7-7-3.500z"/>',
  flag: '<path d="M6 21V4M6 5h11l-2.500 4L17 13H6"/>',
  down: '<path d="M6 9.500l6 6 6-6"/>',
  inf: '<path d="M12 12c-2-2.700-3.600-4-5.600-4a4 4 0 0 0 0 8c2 0 3.600-1.300 5.600-4zm0 0c2 2.700 3.600 4 5.600 4a4 4 0 0 0 0-8c-2 0-3.600 1.300-5.600 4z"/>',
  more: '<circle cx="5.500" cy="12" r="1.700" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.700" fill="currentColor" stroke="none"/><circle cx="18.500" cy="12" r="1.700" fill="currentColor" stroke="none"/>',
  seat: '<path d="M5 12h14M12 5v14"/>',
};
export const ic = (name, size = 20, sw) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw ?? (size <= 16 ? 2.2 : 2)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const EYE = '<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M5 30C19 11 34 5 50 5s31 6 45 25C81 49 66 55 50 55S19 49 5 30z" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round"/><circle cx="50" cy="30" r="14" fill="currentColor"/></svg>';
export const SPARK_D = 'M98 19C106 5 121 9 125 24L130 49C132 57 138 60 145 57L169 47C184 41 194 55 184 67L168 89C163 96 165 101 173 105L189 113C204 121 199 138 181 138L154 139C145 139 142 144 144 152L149 174C153 191 137 198 127 184L111 164C106 157 100 157 94 164L77 186C66 199 50 190 56 174L63 151C65 144 61 139 53 139L26 141C8 142 4 126 19 117L40 105C47 101 48 95 42 89L24 70C12 57 23 43 39 49L65 59C72 62 78 59 81 51ZM97 82C86 82 78 91 79 103C80 115 90 122 102 120C114 118 121 108 118 97C116 88 108 81 97 82Z';
export const spark = (size = 28) => `<svg class="spark" width="${size}" height="${size}" viewBox="0 0 210 210" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${SPARK_D}"/></svg>`;
export const logo = () => `<span class="logo">${spark(26)}<b>коробка</b></span>`;

/* ---------- фішка: лице + грань + коротка нейтральна тінь ---------- */
// size: розмір лиця; товщина грані рахується з розміру і однакова в межах одного розміру
export const edgeOf = (s) => (s >= 80 ? 7 : s >= 64 ? 6 : s >= 48 ? 5 : s >= 36 ? 4 : s >= 28 ? 3 : 2);
export function chip(id, { size = 64, me = false, off = false, eye = '', crown = false, cls = '' } = {}) {
  const p = P[id];
  const h = edgeOf(size);
  const bs = size >= 64 ? 26 : size >= 48 ? 22 : size >= 36 ? 18 : 14; // розмір бейджа
  return `<span class="pc${me ? ' is-me' : ''}${off ? ' is-off' : ''}${cls ? ' ' + cls : ''}" style="--c:${p.c};--s:${size}px;--h:${h}px;--bs:${bs}px" role="img" aria-label="${p.n}"><span class="pc-f"${p.pat ? ` data-pat="${p.pat}"` : ''}><svg viewBox="0 0 100 100" aria-hidden="true">${GLYPH[p.g]}</svg></span>${eye ? `<i class="pc-eye t-${eye}">${EYE}</i>` : ''}${crown ? `<i class="pc-crown">${ic('crown', Math.round(bs * 0.62), 2.4)}</i>` : ''}</span>`;
}

/* ---------- плитки Кодових імен ---------- */
export const WORDS = ['ДИНОЗАВР', 'ЦИРК', 'НЕБО', 'ПЕРО', 'ГРИБ', 'ЛИМОН', 'КЛІТКА', 'ВОВК', 'КРИЛО', 'ЯКІР', 'ПІСОК', 'ШАХИ', 'ГНІЗДО', 'КІТ', 'ПОТЯГ', 'СОКИРА', 'БЛИСКАВКА', 'ПІДВОДНИК', 'КОРОНА', 'МІСТ', 'ВЕРТОЛІТ', 'ВІКНО', 'ПАЛАЦ', 'РАКЕТА', 'ПАРАШУТ'];
// ключ: b сині (9), a помаранчеві (8), n нейтральні (7), k чорна
export const KEY = { НЕБО: 'b', ПЕРО: 'b', ЛИМОН: 'b', КРИЛО: 'b', ГНІЗДО: 'b', ПОТЯГ: 'b', ПІДВОДНИК: 'b', МІСТ: 'b', ПАРАШУТ: 'b', ЦИРК: 'a', КЛІТКА: 'a', ВОВК: 'a', ШАХИ: 'a', СОКИРА: 'a', КОРОНА: 'a', ВЕРТОЛІТ: 'a', РАКЕТА: 'a', КІТ: 'k' };
const MARK = {
  b: '<circle cx="8" cy="8" r="5.500" fill="currentColor"/>',
  a: '<path d="M8 1.500 14.500 8 8 14.500 1.500 8z" fill="currentColor"/>',
  n: '<circle cx="8" cy="8" r="4.400" fill="none" stroke="currentColor" stroke-width="2.200"/>',
  k: '<path d="M3.500 3.500l9 9M12.500 3.500l-9 9" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/>',
};
const mark = (k) => `<svg class="mk" viewBox="0 0 16 16" aria-hidden="true">${MARK[k]}</svg>`;
const cap = (w) => w[0] + w.slice(1).toLocaleLowerCase('uk');

/**
 * Дошка 5×5.
 * view: 'guess' (ключ прихований) або 'key' (капітан бачить ключ)
 * open: відкриті слова; props: { СЛОВО: [id, ...] } пропозиції; mine: моя пропозиція; want: задумані капітаном
 * lower: слова з великої літери (телефон), інакше великими
 */
export function board({ view = 'guess', open = [], props = {}, mine = '', want = [], lower = false, chipSize = 24 } = {}) {
  const tiles = WORDS.map((w) => {
    const k = KEY[w] || 'n';
    const isOpen = open.includes(w);
    const showKey = isOpen || view === 'key';
    const cls = ['tl', showKey ? `k-${k}` : '', isOpen ? 'is-open' : '', mine === w ? 'is-mine' : '', want.includes(w) ? 'is-want' : '', props[w] && mine !== w ? 'is-prop' : ''].filter(Boolean).join(' ');
    const who = props[w] ? `<span class="tl-props">${props[w].map((id) => chip(id, { size: chipSize })).join('')}</span>` : '';
    const pin = want.includes(w) ? `<i class="tl-pin">${ic('check', 12, 3)}</i>` : '';
    return `<div class="${cls}"><div class="tl-f">${showKey ? mark(k) : ''}<span class="w">${lower ? cap(w) : w}</span>${who}${pin}</div></div>`;
  }).join('');
  return `<div class="board${lower ? ' board--lower' : ''}" data-fit>${tiles}</div>`;
}

/* ---------- дошка, що лежить (кімната, вхід, арт гри) ---------- */
// colors: 25 символів b/a/n/k/. для арту гри; без нього плитки порожні (гру ще не роздано)
export function tilt({ colors = '', cls = '' } = {}) {
  const cells = Array.from({ length: 25 }, (_, i) => `<div class="tl${colors && colors[i] !== '.' ? ' c-' + colors[i] : ''}"><div class="tl-f"><i></i></div></div>`).join('');
  return `<div class="tilt${cls ? ' ' + cls : ''}" aria-hidden="true"><div class="board">${cells}</div></div>`;
}
export const ART_KEY = '.b...' + 'a..b.' + '..k.a' + '.ab..' + '.a..b';

// арт майбутніх ігор: пласкі форми, без світла й плям
export const artDetective = (vb = '0 24 288 176') => `<svg class="art" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<rect x="-300" width="900" height="240" fill="#1b0a11"/>
<g fill="#30121d" stroke="#5a2236" stroke-width="1.500">
<rect x="108" y="80" width="72" height="104" rx="10" transform="rotate(-30 144 240)"/>
<rect x="108" y="80" width="72" height="104" rx="10" transform="rotate(30 144 240)"/>
<rect x="108" y="76" width="72" height="104" rx="10" transform="rotate(-15 144 240)"/>
<rect x="108" y="76" width="72" height="104" rx="10" transform="rotate(15 144 240)"/>
</g>
<rect x="106" y="64" width="76" height="108" rx="11" fill="#a8661a"/>
<rect x="106" y="58" width="76" height="108" rx="11" fill="#ffb547"/>
<path d="M121 112c7-10 15-15 23-15s16 5 23 15c-7 10-15 15-23 15s-16-5-23-15z" fill="none" stroke="#1d1005" stroke-width="4.500" stroke-linejoin="round"/>
<circle cx="144" cy="112" r="7" fill="#1d1005"/>
</svg>`;
export const artAridnyk = (vb = '0 24 288 176') => `<svg class="art" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<rect x="-300" width="900" height="240" fill="#0b1512"/>
<circle cx="144" cy="126" r="54" fill="#c2482a"/>
<path d="M-300 240v-40l44-30 34 24 30-22 28 20 32-24 28 22 34-26 40 32 30-38 30-30 28 26 24-20 30 34h64l30-34 24 20 28-26 30 30 30 38 40-32 34 26 28-22 32 24 28-20 30 22 34-24 44 30v40z" fill="#16291f"/>
<path d="M-300 240v-22l40-20 36 16 30-20 34 22 30-18 36 20 30-22 28 16 36-24 30 22 30-20 24 22h48l24-22 30 20 30-22 36 24 28-16 30 22 36-20 30 18 34-22 30 20 36-16 40 20v22z" fill="#0f1d18"/>
<g fill="#070b0a">
<path d="M128 118C100 112 86 88 92 58c9 22 23 34 44 40z"/>
<path d="M160 118c28-6 42-30 36-60-9 22-23 34-44 40z"/>
<path d="M120 104h48l6 32-30 42-30-42z"/>
</g>
<path d="M126 128l15 7-14 2zM162 128l-15 7 14 2z" fill="#cfe86a"/>
</svg>`;

/* ---------- кнопки ---------- */
// головна дія: лице + грань кольору дії
export const btnP = (label, { icon = '', after = '', cls = '' } = {}) => `<button class="bp${cls ? ' ' + cls : ''}"><span class="bp-f">${icon ? ic(icon, 20) : ''}<span>${label}</span>${after ? ic(after, 20, 2.4) : ''}</span></button>`;
export const btn = (label, { icon = '', cls = '', size = 18 } = {}) => `<button class="bt${cls ? ' ' + cls : ''}">${icon ? ic(icon, size) : ''}${label ? `<span>${label}</span>` : ''}</button>`;

/* ---------- CSS ---------- */
export const CSS = `
@font-face{font-family:"Onest";src:url(fonts/onest.v1.woff2) format("woff2");font-weight:400 700;font-display:block}
@font-face{font-family:"Unbounded";src:url(fonts/unbounded.v1.woff2) format("woff2");font-weight:500 700;font-display:block}
:root{
  color-scheme:dark;
  /* поверхні: тло найтемніше, кожен рівень вище трохи світліший */
  --bg:#0b0b0f; --s1:#121218; --s2:#1a1a22; --s3:#24242e;
  --line:rgb(255 255 255/.07); --line2:rgb(255 255 255/.12);
  --t1:#f3f1ec; --t2:#a9a8b4; --t3:#84838f; --ink:#101114;
  /* дія: поза грою іскра, у грі колір моєї команди */
  --act:#ff6b3d; --act-edge:#a83c17; --on-act:#1c0b04;
  /* команди */
  --ta:#ff6b3d; --ta-t:#ff9a75; --ta-key:#b93f17; --ta-key-edge:#74260c; --ta-open:#35180e; --ta-open-t:#cf8e74;
  --tb:#5b82ff; --tb-t:#9db4ff; --tb-key:#3553d4; --tb-key-edge:#1f3185; --tb-open:#161d40; --tb-open-t:#8697da;
  /* плитка */
  --tile:#2d2e3b; --tile-edge:#1a1b24; --tile-open:#15151b; --tile-open-t:#84838f;
  --fd:"Unbounded",system-ui,sans-serif; --fb:"Onest",system-ui,sans-serif;
}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{background:var(--bg);color:var(--t1);font:500 15px/1.35 var(--fb);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;-webkit-text-size-adjust:100%}
body{min-height:100vh}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;text-align:inherit}
input{font:inherit;color:inherit}
svg{display:block;flex:none}
b{font-weight:600}
.num{font-variant-numeric:tabular-nums}
.ta{--tc:var(--ta);--tc-t:var(--ta-t)} .tb{--tc:var(--tb);--tc-t:var(--tb-t)}
.is-blue{--act:#5b82ff;--act-edge:#2f4bb8;--on-act:#070a1c}

/* знак */
.logo{display:inline-flex;align-items:center;gap:8px;color:var(--t1)}
.logo b{font:600 20px/1 var(--fd);letter-spacing:-.04em}
.spark{color:var(--ta)}

/* фішка */
.pc{--r:calc(var(--s)*.3);position:relative;display:inline-block;flex:none;width:var(--s);height:calc(var(--s) + var(--h));border-radius:var(--r)}
.pc{--e:color-mix(in oklab,var(--c) 54%,#000);--e2:color-mix(in oklab,var(--c) 40%,#000)}
.pc::before{content:"";position:absolute;inset:var(--h) 0 0 0;border-radius:var(--r);background:linear-gradient(90deg,var(--e2),var(--e) 12%,var(--e) 88%,var(--e2));box-shadow:0 1px 0 rgb(0 0 0/.55),0 3px 3px rgb(0 0 0/.3)}
.pc-f{position:absolute;inset:0 0 var(--h) 0;border-radius:var(--r);background:var(--c);display:grid;place-items:center;overflow:hidden;box-shadow:inset 0 1px 0 rgb(255 255 255/.5)}
.pc-f svg{position:relative;width:58%;height:58%;fill:var(--ink)}
.pc-f[data-pat]::before{content:"";position:absolute;inset:0}
.pc-f[data-pat="stripes"]::before{background:repeating-linear-gradient(-45deg,rgb(16 17 20/.15) 0 9%,transparent 0 18%)}
.pc-f[data-pat="split"]::before{background:linear-gradient(135deg,transparent 50%,rgb(16 17 20/.17) 50%)}
.pc-f[data-pat="dots"]::before{background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'><circle cx='4' cy='4' r='1.150' fill='%23101114' fill-opacity='.2'/></svg>") 0 0/25% 25%}
.pc.is-me{outline:2px solid var(--t1);outline-offset:3px}
/* офлайн: фішка лягла (без грані й тіні) і вицвіла */
.pc.is-off::before{display:none}
.pc.is-off .pc-f{inset:var(--h) 0 0 0;background:color-mix(in oklab,var(--c) 22%,#1c1c24);box-shadow:none}
.pc.is-off .pc-f svg{fill:var(--bg);opacity:.75}
.pc.is-off .pc-f[data-pat]::before{opacity:.5}
/* бейджі: око того, хто підказує (колір команди), корона ведучого (нейтральна) */
.pc-eye,.pc-crown{position:absolute;width:var(--bs);height:var(--bs);display:grid;place-items:center;border:2px solid var(--on,var(--bg));box-sizing:content-box}
.pc-eye{left:calc(var(--bs)*-.36);bottom:calc(var(--bs)*-.16);border-radius:50%;color:var(--ink)}
.pc-eye.t-a{background:var(--ta)} .pc-eye.t-b{background:var(--tb)}
.pc-eye svg{width:66%}
.pc-crown{right:calc(var(--bs)*-.36);top:calc(var(--bs)*-.36);border-radius:32%;background:var(--t1);color:var(--ink)}

/* головна кнопка: лице над гранню */
.bp{--h:4px;--bh:56px;position:relative;display:inline-flex;align-items:flex-start;flex:none;height:calc(var(--bh) + var(--h));border-radius:16px;color:var(--on-act)}
.bp::before{content:"";position:absolute;inset:var(--h) 0 0 0;border-radius:16px;background:linear-gradient(90deg,color-mix(in oklab,var(--act-edge) 74%,#000),var(--act-edge) 6%,var(--act-edge) 94%,color-mix(in oklab,var(--act-edge) 74%,#000));box-shadow:0 1px 0 rgb(0 0 0/.55),0 3px 3px rgb(0 0 0/.3)}
.bp-f{position:relative;flex:1;height:var(--bh);padding:0 28px;border-radius:16px;background:var(--act);display:flex;align-items:center;justify-content:center;gap:10px;font:700 20px/1 var(--fb);letter-spacing:-.01em;white-space:nowrap;box-shadow:inset 0 1px 0 rgb(255 255 255/.32)}
/* другорядна: пласка, межа й тон */
.bt{height:48px;padding:0 18px;border-radius:12px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:center;justify-content:center;gap:8px;font:600 15px/1 var(--fb);color:var(--t1);white-space:nowrap;flex:none}
.bt .ic{color:var(--t2)}
.bt--sm{height:40px;padding:0 14px;border-radius:10px}
.bt--icon{width:48px;padding:0}
.bt--icon.bt--sm{width:40px}
.bt--ghost{background:none;border-color:transparent;color:var(--t2)}

/* плитки */
.board{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));grid-template-rows:repeat(5,minmax(0,1fr));gap:var(--tg,12px)}
.tl{--h:6px;--tr:14px;position:relative;border-radius:var(--tr);min-width:0}
.tl{--e:var(--tile-edge)}
.tl::before{content:"";position:absolute;inset:var(--h) 0 0 0;border-radius:var(--tr);background:linear-gradient(90deg,color-mix(in oklab,var(--e) 74%,#000),var(--e) 8%,var(--e) 92%,color-mix(in oklab,var(--e) 74%,#000));box-shadow:0 1px 0 rgb(0 0 0/.55),0 3px 3px rgb(0 0 0/.3)}
.tl-f{position:absolute;inset:0 0 var(--h) 0;border-radius:var(--tr);background:var(--tile);color:var(--t1);display:grid;place-items:center;box-shadow:inset 0 1px 0 rgb(255 255 255/.08)}
.tl .w{font:600 var(--fs,17px)/1 var(--fd);letter-spacing:0;white-space:nowrap;hyphens:none;text-transform:uppercase}
.board--lower .w{font:600 var(--fs,12px)/1 var(--fb);text-transform:none}
.mk{position:absolute;left:var(--mi,12px);top:var(--mi,12px);width:var(--ms,12px);height:var(--ms,12px)}
/* ключ капітана: своє й чуже повним тоном, нейтральне відступає, чорна з рамкою */
.tl.k-b{--e:var(--tb-key-edge)} .tl.k-b .tl-f{background:var(--tb-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.22)}
.tl.k-a{--e:var(--ta-key-edge)} .tl.k-a .tl-f{background:var(--ta-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.22)}
.tl.k-n .mk{color:var(--t3)}
.tl.k-k{--e:#000} .tl.k-k .tl-f{background:#050507;outline:2px solid rgb(243 241 236/.9);outline-offset:-2px;box-shadow:none}
/* відкрита: осіла на рівень столу, без грані, тихим тоном своєї масті */
.tl.is-open::before{display:none}
.tl.is-open .tl-f{inset:var(--h) 0 0 0;box-shadow:none;background:var(--tile-open);color:var(--tile-open-t)}
.tl.is-open.k-b .tl-f{background:var(--tb-open);color:var(--tb-open-t)}
.tl.is-open.k-a .tl-f{background:var(--ta-open);color:var(--ta-open-t)}
.tl.is-open .mk{color:currentColor;opacity:.85}
/* пропозиції: фішки гравців у куті плитки; моя плитка в світлому кільці */
.tl-props{position:absolute;right:var(--pi,8px);top:var(--pi,8px);display:flex;gap:4px}
.tl.is-mine,.tl.is-want{outline:2px solid var(--t1);outline-offset:3px}
.tl.is-mine .tl-f{background:#363746}
/* дошка лежить: та сама плитка в перспективі, гру ще не роздано */
.tilt{position:relative;perspective:var(--pp,1600px);perspective-origin:50% 0}
.tilt .board{position:absolute;left:0;right:0;bottom:0;height:var(--bh);transform:rotateX(var(--rx,56deg));transform-origin:50% 100%}
.tilt .tl-f{background:#262733;box-shadow:inset 0 1px 0 rgb(255 255 255/.07)}
.tilt .tl-f i{width:38%;height:9%;min-height:3px;border-radius:999px;background:rgb(255 255 255/.1)}
.tilt .tl.c-b .tl-f i,.tilt .tl.c-a .tl-f i{background:rgb(255 255 255/.5)}
.tilt .tl.c-k .tl-f i{background:rgb(243 241 236/.85)}
.tilt .tl.c-b{--e:var(--tb-key-edge)} .tilt .tl.c-b .tl-f{background:var(--tb-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.2)}
.tilt .tl.c-a{--e:var(--ta-key-edge)} .tilt .tl.c-a .tl-f{background:var(--ta-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.2)}
.tilt .tl.c-k{--e:#000} .tilt .tl.c-k .tl-f{background:#050507;outline:2px solid rgb(243 241 236/.9);outline-offset:-2px;box-shadow:none}
.art{position:absolute;inset:0;width:100%;height:100%}
/* сегмент: обране піднято тоном */
.seg{height:40px;padding:4px;border-radius:10px;background:var(--s1);border:1px solid var(--line);display:inline-flex;align-items:center;gap:2px;font:600 15px/1 var(--fb);flex:none}
.seg>.ic{color:var(--t3);margin:0 6px 0 8px}
.seg button{height:30px;padding:0 10px;border-radius:7px;color:var(--t2);white-space:nowrap}
.seg button.is-on{background:var(--s3);color:var(--t1)}
/* пігулки стану */
.pill{height:20px;padding:0 7px;border-radius:999px;display:inline-flex;align-items:center;font:600 13px/1 var(--fb);white-space:nowrap;flex:none}
.pill--me{background:var(--t1);color:var(--ink)}
.pill--tag{height:24px;padding:0 9px;background:var(--s2);border:1px solid var(--line);color:var(--t2);font-weight:500}
.pill--team{height:24px;padding:0 9px;border:1px solid color-mix(in oklab,var(--tc) 45%,transparent);color:var(--tc-t);font-weight:500}
.tl-pin{position:absolute;right:var(--pi,8px);top:var(--pi,8px);width:20px;height:20px;border-radius:50%;background:var(--t1);color:var(--ink);display:grid;place-items:center}
`;

/* ---------- сторінка ---------- */
// Скрипт підгону: один кегль на дошку з найширшого слова (аналог maxEm), без переносів.
const FIT = `<script>
(async()=>{await document.fonts.ready;
for(const b of document.querySelectorAll('.board[data-fit]')){
  const ws=[...b.querySelectorAll('.w')];if(!ws.length)continue;
  b.style.setProperty('--fs','100px');
  const maxEm=Math.max(...ws.map(w=>w.getBoundingClientRect().width))/100;
  const f=b.querySelector('.tl-f');const cs=getComputedStyle(b);
  const pad=parseFloat(cs.getPropertyValue('--wp'))||8;const capPx=parseFloat(cs.getPropertyValue('--fs-cap'))||18;
  const inner=f.clientWidth-2*pad;
  b.style.setProperty('--fs',Math.min(capPx,Math.floor(inner/maxEm*10)/10)+'px');
}
document.documentElement.dataset.ready='1';})();
</script>`;

export const page = (title, cls, css, body) => `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>${CSS}${css}</style>
</head>
<body class="${cls}">
${body}
${FIT}
</body>
</html>
`;
