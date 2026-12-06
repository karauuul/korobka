// Lint стилів (agent/design/v6/brief.md «Жорсткі заборони»): жодного світіння, радіальних плям, text-shadow, розмиття й кольорових тіней.
// Тінь лише нейтральна (чорний чи білий з альфою або токен --sh-vol, --sh-pop, --hi, --up, --lo, --sock), зовнішнє розмиття до 8 px, без spread з розмиттям.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const walk = (dir: string): string[] => (!existsSync(dir) ? [] : readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : ['.css', '.html', '.tsx', '.ts'].includes(extname(n)) ? [p] : [];
}));
const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'rules')), join(ROOT, 'index.html'), join(ROOT, 'room.html')].filter((f) => !f.endsWith('.test.ts'));

const BANNED: [RegExp, string][] = [
  [/radial-gradient|conic-gradient/, 'radial/conic-gradient'],
  [/text-shadow/, 'text-shadow'],
  [/drop-shadow/, 'drop-shadow'],
  [/blur\(/, 'blur()'],
  [/backdrop-filter/, 'backdrop-filter'],
  [/feTurbulence/, 'зерно'],
];
const TOKENS = /^var\(--(sh-vol|sh-pop|hi|up|lo|sock)\)$/;
const errors: string[] = [];

/** Шар тіні: нейтральний колір, без ореола. */
function shadow(layer: string): string | null {
  const l = layer.trim();
  if (l === 'none' || TOKENS.test(l)) return null;
  if (/var\(/.test(l.replace(/var\(--(line|line-2|line-3)\)/g, ''))) return 'колір чи розмір тіні зі змінної';
  const color = l.match(/rgb\(([^)]+)\)|#[0-9a-f]{3,8}\b|var\(--line(?:-[23])?\)/i);
  if (!color) return 'тінь без явного нейтрального кольору';
  if (color[1]) {
    const [r, g, b] = color[1].split(/[\s,/]+/).map(Number);
    if (Math.max(r, g, b) - Math.min(r, g, b) > 10) return 'кольорова тінь';
  } else if (color[0].startsWith('#') && !/^#(000|000000|fff|ffffff)$/i.test(color[0])) return 'кольорова тінь';
  const nums = l.replace(/rgb\([^)]+\)|#[0-9a-f]+|var\([^)]+\)/gi, '').match(/-?[\d.]+(?:px)?/g)?.map(parseFloat) ?? [];
  const inset = /inset/.test(l), blur = nums[2] ?? 0, spread = nums[3] ?? 0;
  if (!inset && blur > 8) return `розмазана тінь (blur ${blur})`;
  if (!inset && blur > 0 && spread !== 0) return 'ореол (blur і spread)';
  if (inset && blur > 2) return 'внутрішнє світіння';
  return null;
}

for (const f of files) {
  const rel = relative(ROOT, f), css = extname(f) === '.css';
  // коментарі CSS (і багаторядкові) не рахуються: у них заборони лише називають
  const text = css ? readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')) : readFileSync(f, 'utf8');
  text.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\/?\*)/.test(line) && !css) return;
    const code = css ? line.replace(/\/\*.*?\*\//g, '') : line;
    if (css || extname(f) === '.html') for (const [re, what] of BANNED) if (re.test(code)) errors.push(`${rel}:${i + 1}: ${what}`);
    if (css && /(^|[;{\s])filter\s*:/.test(code)) errors.push(`${rel}:${i + 1}: filter`);
    for (const m of code.matchAll(/box-shadow\s*:\s*([^;}]+)/g)) {
      for (const layer of m[1].split(/,(?![^(]*\))/)) {
        const bad = shadow(layer);
        if (bad) errors.push(`${rel}:${i + 1}: ${bad}: ${layer.trim()}`);
      }
    }
  });
}

console.log(`lint-css: ${files.length} файлів`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
