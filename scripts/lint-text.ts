// Lint текстів (spec 1.8, 3.10, 3.12): em dash, апострофи, латиниця в src/shared/strings, dangerouslySetInnerHTML.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TEXT = new Set(['.ts', '.tsx', '.js', '.css', '.html', '.svg', '.json', '.txt', '.md', '.webmanifest', '.py', '.sh']);
const EM_DASH = '\u{2014}';
const INVISIBLE = /[\u{AD}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{FEFF}]/u; // trojan source і невидимі символи
const BAD_APOS = /[а-яіїєґ]['`\u{2BC}\u{2018}][а-яіїєґ]/iu;
const LATIN_OK = new Set(['Discord', 'Google']);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : TEXT.has(extname(n)) ? [p] : [];
  });
}

const files = [
  ...['src', 'scripts', 'test', 'rules', 'public', 'docs', 'dist'].flatMap((d) => walk(join(ROOT, d))),
  ...readdirSync(ROOT).filter((n) => TEXT.has(extname(n)) && n !== 'package-lock.json').map((n) => join(ROOT, n)),
];
const errors: string[] = [];

for (const f of files) {
  const rel = relative(ROOT, f);
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (line.includes(EM_DASH)) errors.push(`${at}: em dash U+2014`);
    if (INVISIBLE.test(line)) errors.push(`${at}: невидимий або bidi-символ`);
    if (!/^(dist|docs)/.test(rel) && BAD_APOS.test(line)) errors.push(`${at}: апостроф має бути ’`);
    if (rel.startsWith('src') && line.includes('dangerouslySetInnerHTML')) errors.push(`${at}: dangerouslySetInnerHTML`);
  });
}

// src/shared/strings: латиниця лише з allowlist (дивимося тільки в рядкові літерали, без ${...})
const STRINGS = walk(join(ROOT, 'src/shared/strings'));
if (!STRINGS.length) errors.push('src/shared/strings: немає модулів текстів');
for (const f of STRINGS) {
  const strings = readFileSync(f, 'utf8').replace(/^import .*$/gm, '');
  for (const [lit] of strings.matchAll(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g)) {
    const text = lit.replace(/\$\{[^}]*\}/g, '').replace(/\\u\{[0-9a-f]+\}/gi, '');
    for (const [w] of text.matchAll(/[A-Za-z]+/g)) if (!LATIN_OK.has(w)) errors.push(`${relative(ROOT, f)}: латиниця «${w}» у ${lit}`);
  }
}

console.log(`lint-text: ${files.length} файлів`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
