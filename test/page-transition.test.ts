// Перехід між сторінками вхід ↔ кімната (@view-transition): правила в CSS, вбудовані згода й скрипт, CSP, монтування кімнати.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../src/server/main.ts';
import { VT_HUSH, VT_OPT_IN } from '../src/server/vt-hush.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const base = read('src/styles/base.css');

test('згода на перехід вбудована, reduced-motion його вимикає в base.css (далі в каскаді)', () => {
  assert.equal(VT_OPT_IN, '@view-transition{navigation:auto}');
  for (const css of ['src/styles/entry.css', 'src/styles/room.css']) assert.match(read(css), /@import "\.\/base\.css"/);
  assert.match(base, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*@view-transition\s*\{\s*navigation:\s*none\s*\}/);
});

test('імена: летить лише коло (.door__table без тла панелі, не .ring); корінь без імені, тож натиски доходять посеред переходу', () => {
  assert.match(base, /\.is-nav-vt \.door__table\s*\{\s*view-transition-name:\s*table\s*\}/);
  assert.match(VT_HUSH, /pageswap.*is-nav-vt.*pagereveal.*is-nav-vt.*finally/);
  assert.match(base, /:root\s*\{\s*view-transition-name:\s*none\s*\}/);
  assert.match(base, /::view-transition\s*\{\s*pointer-events:\s*none/);
  // home/rules/logo лише між головною й правилами (html.vt-rules і сторінка правил): там корінь з іменем, бо їде вся сторінка
  assert.deepEqual([...new Set([...base.matchAll(/view-transition-name:\s*([\w-]+)/g)].map((m) => m[1]))].sort(), ['home', 'logo', 'none', 'rules', 'table']);
  assert.match(base, /html\.vt-rules\.is-nav-vt\s*\{\s*view-transition-name:\s*home\s*\}/);
  // коробка кола однакових пропорцій на всіх сторінках (em від --u), тож група масштабує одне коло, а не двоїть два
  assert.match(read('src/styles/door.css'), /\.door__table\{position:absolute;left:50%;top:50%;width:80em;height:47\.5em;margin:-23\.75em 0 0 -40em;font-size:var\(--u\)\}/);
  assert.doesNotMatch(read('vite.config.ts'), /blocking/);   // блок першого кадру подвоював FCP на холодному вході
});

test('<!--vt--> у <head> кожної сторінки з base.css, до зовнішнього CSS; модулі quietPageTransitions не кличуть', () => {
  for (const p of ['index.html', 'room.html', 'rules/codenames.html', 'rules/detective.html']) {
    const html = read(p), at = html.indexOf('<!--vt-->');
    assert.ok(at > 0 && at < html.indexOf('<link rel="stylesheet"'), `${p}: <!--vt--> до CSS`);
  }
  assert.match(VT_HUSH, /pagereveal/);
  assert.match(VT_HUSH, /unhandledrejection/);
  for (const p of ['src/entry/main.ts', 'src/room/main.tsx']) assert.doesNotMatch(read(p), /quietPageTransitions/);
});

// Справжні байти: зібраний HTML, як його віддає сервер, і його заголовок CSP. Потрібен dist (npm run check збирає його першим)
test('віддані сторінки: згода й скрипт до CSS, у CSP хеш саме відданого скрипта', { skip: !existsSync(new URL('../dist/room.html', import.meta.url)) }, async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-vt-'));
  const srv = await start({ port: 0, dataDir });
  try {
    const root = `http://localhost:${srv.port}`;
    const { code } = await (await fetch(`${root}/api/rooms`, { method: 'POST', headers: { origin: root } })).json() as { code: string };
    for (const path of ['/', `/r/${code}`, '/rules/codenames', '/rules/detective']) {
      const res = await fetch(root + path), html = await res.text(), csp = res.headers.get('content-security-policy') ?? '';
      const m = html.match(/<style>([^<]*)<\/style><script>([^<]*)<\/script>/);
      assert.ok(m, `${path}: вбудовані згода й скрипт`);
      assert.equal(m[1], VT_OPT_IN, path);
      assert.ok(html.indexOf(m[0]) < html.indexOf('<link rel="stylesheet"'), `${path}: до зовнішнього CSS`);
      const hash = `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`;
      assert.ok(csp.includes(`script-src 'self' ${hash};`), `${path}: CSP дозволяє віддані байти`);
    }
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('кімната монтується синхронно: перший кадр уже з React', () => {
  assert.match(read('src/room/main.tsx'), /flushSync\(\(\) => root\.render\(<App \/>\)\)/);
});
