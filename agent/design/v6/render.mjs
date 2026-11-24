// Збирає, рендерить PNG з file:// і перевіряє макети: node render.mjs [назва ...] [--crops]
// Перевірки: заборонені тіні/ореоли/радіальні плями (текст CSS і обчислені стилі), U+2014, прямі апострофи, емодзі,
// один кегль на дошці, nowrap, вихід за екран на 1440, 390 і 320, локальні шрифти, шкала кеглів.
import { createRequire } from 'node:module';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const dir = fileURLToPath(new URL('.', import.meta.url));
execFileSync(process.execPath, [dir + 'build.mjs'], { stdio: 'inherit' });
const { chromium } = createRequire('/root/projects/korobka/package.json')('@playwright/test');

const SHOTS = [
  ['entry', 1440, 900], ['room', 1440, 900], ['captain', 1440, 900], ['guesser', 1440, 900],
  ['room-m', 390, 844], ['guesser-m', 390, 844],
];
const NARROW = [['room-m', 320, 844], ['guesser-m', 320, 844]]; // лише перевірка, PNG не здається
const args = process.argv.slice(2);
const wantCrops = args.includes('--crops');
const only = args.filter((a) => !a.startsWith('--'));
const BAD_CH = /[—'­]|\p{Extended_Pictographic}/u; // довге тире, прямий апостроф, м’який перенос, емодзі
const MAX_SIZES = 5; // шкала: до 5 кеглів на екран, слово на плитці окремо

let failed = 0;
const fail = (m) => { failed++; console.log('  ✗ ' + m); };

/* ---- 1. текст CSS: заборонені прийоми ---- */
function grepSource(name, html) {
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n') + [...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]).join(';');
  for (const [re, what] of [
    [/radial-gradient|conic-gradient/, 'radial/conic-gradient'],
    [/text-shadow/, 'text-shadow'],
    [/drop-shadow/, 'drop-shadow'],
    [/blur\(/, 'blur()'],
    [/backdrop-filter/, 'backdrop-filter'],
  ]) if (re.test(css)) fail(`${name}: у CSS є ${what}`);
  // box-shadow: лише нейтральний колір, зовнішнє розмиття не більше 6 px (поповер 8), без розтягнутого ореола
  for (const m of css.matchAll(/box-shadow:([^;}]+)/g)) {
    for (const layer of m[1].split(/,(?![^(]*\))/)) {
      const l = layer.trim();
      if (l === 'none') continue;
      const color = l.match(/rgb\(([^)]+)\)|#[0-9a-f]{3,8}\b/i);
      if (!color) { fail(`${name}: тінь без явного нейтрального кольору: ${l}`); continue; }
      if (color[1]) {
        const [r, g, b] = color[1].split(/[\s,/]+/).map(Number);
        if (Math.max(r, g, b) - Math.min(r, g, b) > 10) fail(`${name}: кольорова тінь: ${l}`);
      } else if (!/^#(000|000000|fff|ffffff)$/i.test(color[0])) fail(`${name}: кольорова тінь: ${l}`);
      const nums = l.replace(/rgb\([^)]+\)|#[0-9a-f]+/gi, '').match(/-?[\d.]+(?:px)?/g)?.map(parseFloat) ?? [];
      const inset = /inset/.test(l);
      const blur = nums[2] ?? 0, spread = nums[3] ?? 0;
      if (!inset && blur > 8) fail(`${name}: розмазана тінь (blur ${blur}): ${l}`);
      if (!inset && blur > 0 && spread > 0) fail(`${name}: ореол (blur і spread): ${l}`);
      if (inset && blur > 2) fail(`${name}: внутрішнє світіння: ${l}`);
    }
  }
}

/* ---- 2. обчислені стилі й геометрія (у сторінці) ---- */
const inPage = ({ w, h, shot, maxBlur }) => {
  const out = { errs: [], sizes: {}, tile: [] };
  const de = document.documentElement;
  const chroma = (c) => {
    let m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const [r, g, b] = m[1].split(/[\s,/]+/).map(Number); return Math.max(r, g, b) - Math.min(r, g, b); }
    m = c.match(/color\(srgb ([^)]+)\)/);
    if (m) { const [r, g, b] = m[1].split(/[\s/]+/).map(Number); return (Math.max(r, g, b) - Math.min(r, g, b)) * 255; }
    m = c.match(/okl(?:ab|ch)\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s/]+/).map(Number); return (c.includes('oklch') ? p[1] : Math.hypot(p[1], p[2])) * 600; }
    return 0;
  };
  const label = (el, pe) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${pe || ''}`;
  const checkStyle = (el, pe) => {
    const cs = getComputedStyle(el, pe || undefined);
    if (pe && cs.content === 'none') return;
    if (cs.textShadow !== 'none') out.errs.push(`text-shadow: ${label(el, pe)}`);
    if (cs.filter !== 'none') out.errs.push(`filter ${cs.filter}: ${label(el, pe)}`);
    if (cs.backdropFilter && cs.backdropFilter !== 'none') out.errs.push(`backdrop-filter: ${label(el, pe)}`);
    if (/radial-gradient|conic-gradient/.test(cs.backgroundImage)) out.errs.push(`радіальна пляма: ${label(el, pe)}`);
    if (cs.boxShadow !== 'none') {
      for (const layer of cs.boxShadow.split(/,(?![^(]*\))/)) {
        const col = layer.match(/(rgba?|color|oklab|oklch)\([^)]+\)/);
        const nums = layer.replace(/(rgba?|color|oklab|oklch)\([^)]+\)/, '').match(/-?[\d.]+px/g).map(parseFloat);
        const inset = /inset/.test(layer);
        if (col && chroma(col[0]) > 10) out.errs.push(`кольорова тінь ${layer.trim()}: ${label(el, pe)}`);
        const cap = el.closest(".pop") ? 8 : maxBlur;
        if (!inset && nums[2] > cap) out.errs.push(`розмазана тінь (blur ${nums[2]}): ${label(el, pe)}`);
        if (!inset && nums[2] > 0 && nums[3] > 0) out.errs.push(`ореол: ${label(el, pe)}`);
        if (inset && nums[2] > 2) out.errs.push(`внутрішнє світіння: ${label(el, pe)}`);
      }
    }
  };
  const clipped = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (o.overflowX !== 'visible' || o.overflow !== 'visible') return true; } return false; };
  const all = [...document.body.querySelectorAll('*')].filter((e) => !['SCRIPT', 'STYLE'].includes(e.tagName));
  for (const el of all) {
    checkStyle(el); checkStyle(el, '::before'); checkStyle(el, '::after');
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (!clipped(el) && !el.closest('svg')) {
      if (r.right > w + 0.5 || r.left < -0.5) out.errs.push(`вихід за екран по ширині (${Math.round(r.left)}..${Math.round(r.right)}): ${label(el)}`);
      if (shot && (r.bottom > h + 0.5 || r.top < -0.5)) out.errs.push(`вихід за екран по висоті (${Math.round(r.top)}..${Math.round(r.bottom)}): ${label(el)}`);
    }
    // вміст кнопки не вилазить за її межі
    if (el.matches('button,.bt,.bp-f,.seg,.invite') && el.scrollWidth > el.clientWidth + 1) out.errs.push(`вміст не влазить у кнопку: «${el.textContent.trim().slice(0, 24)}»`);
    // текст: кегль і обрізання
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own) {
      const cs = getComputedStyle(el);
      const fs = parseFloat(cs.fontSize);
      if (!el.closest('.board')) out.sizes[fs] = (out.sizes[fs] || 0) + 1;
      if (el.scrollWidth > el.clientWidth + 1 && cs.display !== 'inline') out.errs.push(`обрізаний текст: «${el.textContent.trim().slice(0, 24)}»`);
      if (fs < 12 && !el.closest('.board')) out.errs.push(`кегль ${fs} менший за 12: «${el.textContent.trim().slice(0, 24)}»`);
    }
  }
  // дошка: один кегль, nowrap, без переносів, слово влазить
  for (const b of document.querySelectorAll('.board[data-fit]')) {
    const ws = [...b.querySelectorAll('.w')];
    const fss = [...new Set(ws.map((x) => getComputedStyle(x).fontSize))];
    out.tile.push(fss.join('/'));
    if (fss.length !== 1) out.errs.push(`різний кегль на дошці: ${fss}`);
    for (const x of ws) {
      const cs = getComputedStyle(x);
      if (cs.whiteSpace !== 'nowrap') out.errs.push(`плитка без nowrap: ${x.textContent}`);
      if (!['none', 'manual'].includes(cs.hyphens)) out.errs.push(`плитка з hyphens ${cs.hyphens}: ${x.textContent}`);
      const face = x.closest('.tl-f');
      if (x.getBoundingClientRect().width > face.clientWidth - 4) out.errs.push(`слово не влазить: ${x.textContent}`);
    }
  }
  if (de.scrollWidth > w) out.errs.push(`горизонтальний скрол ${de.scrollWidth} > ${w}`);
  if (shot && de.scrollHeight > h) out.errs.push(`вертикальний скрол ${de.scrollHeight} > ${h}`);
  out.text = document.body.innerText;
  out.fonts = [...document.fonts].map((f) => `${f.family.replace(/"/g, '')}:${f.status}`);
  return out;
};

const browser = await chromium.launch();
try {
  const run = async (name, w, h, shot) => {
    const file = `${dir}${name}.html`;
    if (!existsSync(file)) return;
    if (shot) grepSource(name, readFileSync(file, 'utf8'));
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const foreign = [];
    page.on('request', (r) => { if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) foreign.push(r.url()); });
    await page.goto('file://' + file);
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
    const r = await page.evaluate(inPage, { w, h, shot, maxBlur: 6 });
    const sizes = Object.keys(r.sizes).map(Number).sort((a, b) => a - b);
    console.log(`${name} ${w}×${h}: кеглі ${sizes.join(', ')}${r.tile.length ? `; плитка ${r.tile.join(', ')}` : ''}`);
    if (foreign.length) fail(`зовнішні запити: ${foreign.join(', ')}`);
    for (const f of ['Onest', 'Unbounded']) if (!r.fonts.includes(`${f}:loaded`)) fail(`шрифт ${f} не завантажено локально (${r.fonts.join(', ')})`);
    if (shot && sizes.length > MAX_SIZES) fail(`шкала: ${sizes.length} кеглів (${sizes.join(', ')}), дозволено ${MAX_SIZES}`);
    for (const e of [...new Set(r.errs)]) fail(e);
    const bad = r.text.split('\n').filter((l) => BAD_CH.test(l));
    if (bad.length) fail(`заборонені символи: ${bad.join(' | ')}`);
    if (shot) await page.screenshot({ path: `${dir}${name}.png`, clip: { x: 0, y: 0, width: w, height: h } });
    await ctx.close();
    // вузький екран: знімок усієї сторінки 2× для самоперевірки (PNG не здається)
    if (!shot && wantCrops) {
      mkdirSync(dir + 'crops', { recursive: true });
      const cn = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      const pn = await cn.newPage();
      await pn.goto('file://' + file);
      await pn.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await pn.screenshot({ path: `${dir}crops/${name}-${w}.png`, fullPage: true });
      await cn.close();
    }
    // кропи 2× для самоперевірки
    if (shot && wantCrops) {
      mkdirSync(dir + 'crops', { recursive: true });
      const c2 = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      const p2 = await c2.newPage();
      await p2.goto('file://' + file);
      await p2.waitForFunction(() => document.documentElement.dataset.ready === '1');
      const zones = w > 500
        ? [['tl', 0, 0, 720, 450], ['tr', 720, 0, 720, 450], ['bl', 0, 450, 720, 450], ['br', 720, 450, 720, 450], ['c', 360, 225, 720, 450]]
        : [['t', 0, 0, w, 422], ['b', 0, 422, w, 422]];
      for (const [z, x, y, cw, ch] of zones) await p2.screenshot({ path: `${dir}crops/${name}-${z}.png`, clip: { x, y, width: cw, height: ch } });
      await c2.close();
    }
  };
  for (const [n, w, h] of SHOTS) if (!only.length || only.includes(n)) await run(n, w, h, true);
  for (const [n, w, h] of NARROW) if (!only.length || only.includes(n)) await run(n, w, h, false);
  for (const md of ['notes.md', 'review.md']) {
    if (!existsSync(dir + md)) continue;
    const lines = readFileSync(dir + md, 'utf8').split('\n');
    const bad = lines.filter((l) => BAD_CH.test(l));
    console.log(`${md}: ${lines.filter((l) => l.trim()).length} рядків`);
    if (bad.length) fail(`${md}: заборонені символи: ${bad.join(' | ')}`);
  }
} finally {
  await browser.close(); // закриваємо лише свій браузер
}
console.log(failed ? `\nпомилок: ${failed}` : '\nусе чисто');
process.exit(failed ? 1 : 0);
