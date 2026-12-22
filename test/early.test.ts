// Вбудований скрипт кімнати: місце в HTML, CSP, монтування.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../src/server/main.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Справжні байти: зібраний HTML, як його віддає сервер, і його заголовок CSP. Потрібен dist (npm run check збирає його першим)
test('віддані сторінки: скрипт до CSS, у CSP хеш саме відданого скрипта', { skip: !existsSync(new URL('../dist/room.html', import.meta.url)) }, async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-vt-'));
  const srv = await start({ port: 0, dataDir });
  try {
    const root = `http://localhost:${srv.port}`;
    const { code } = await (await fetch(`${root}/api/rooms`, { method: 'POST', headers: { origin: root } })).json() as { code: string };
    for (const path of [`/r/${code}`]) {
      const res = await fetch(root + path), html = await res.text(), csp = res.headers.get('content-security-policy') ?? '';
      const m = html.match(/<script>([\s\S]+?)<\/script>/);
      assert.ok(m, `${path}: вбудований скрипт`);
      assert.ok(html.indexOf(m[0]) < html.indexOf('<link rel="stylesheet"'), `${path}: до зовнішнього CSS`);
      const hash = `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`;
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
