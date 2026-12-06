import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { createStaticCache, pickEncoding, scanDist, start, staticCacheSize } from './main.ts';

test('pickEncoding: q=0 забороняє кодування, пріоритет br → gzip → identity, враховує identity;q=0 і *', () => {
  assert.equal(pickEncoding(undefined), null);
  assert.equal(pickEncoding(''), null);
  assert.equal(pickEncoding('   '), null);
  assert.equal(pickEncoding('gzip, deflate, br'), 'br');
  assert.equal(pickEncoding('gzip, br;q=0'), 'gzip', 'br;q=0 забороняє Brotli');
  assert.equal(pickEncoding('gzip, br;q=0.000'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip;q=0'), null, 'обидва заборонені: identity');
  assert.equal(pickEncoding('br;q=0.5, gzip;q=1'), 'gzip', 'вище q перемагає');
  assert.equal(pickEncoding('br;q=0.8, gzip;q=0.8'), 'br', 'рівне q: пріоритет br');
  assert.equal(pickEncoding('identity, br;q=0.5'), null, 'явний identity q=1 вищий за br q=0.5');
  assert.equal(pickEncoding('br, identity'), 'br', 'рівне q=1: пріоритет br над identity');
  assert.equal(pickEncoding('x-gzip'), 'gzip');
  assert.equal(pickEncoding('br;q=invalid, gzip'), 'gzip', 'криве q ігнорується');
  assert.equal(pickEncoding('br;q=1.5, gzip'), 'gzip', 'q > 1 ігнорується');

  // * (wildcard)
  assert.equal(pickEncoding('*'), 'br');
  assert.equal(pickEncoding('*', { br: false, gzip: true }), 'gzip');
  assert.equal(pickEncoding('*', { br: false, gzip: false }), null);
  assert.equal(pickEncoding('*, br;q=0'), 'gzip');
  assert.equal(pickEncoding('*, br;q=0, gzip;q=0'), null);
  assert.equal(pickEncoding('*;q=0'), false, '*;q=0 забороняє все (406)');
  assert.equal(pickEncoding('gzip, *;q=0'), 'gzip');
  assert.equal(pickEncoding('gzip, *;q=0', { br: false, gzip: false }), false);

  // identity;q=0
  assert.equal(pickEncoding('identity;q=0'), false);
  assert.equal(pickEncoding('gzip, identity;q=0'), 'gzip');
  assert.equal(pickEncoding('gzip, identity;q=0', { br: false, gzip: false }), false);
  assert.equal(pickEncoding('br, identity;q=0', { br: false, gzip: true }), false);
  assert.equal(pickEncoding('br, gzip', { br: false, gzip: false }), null, 'без identity;q=0 віддаємо без стиснення');
});

test('createStaticCache: білий список dist не кешує 404 і блокує .html/.br/.gz/preload.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'korobka-static-'));
  try {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    const body = 'console.log("korobka");\n'.repeat(40);
    writeFileSync(join(dir, 'assets', 'app.js'), body);
    writeFileSync(join(dir, 'assets', 'app.js.br'), brotliCompressSync(body));
    writeFileSync(join(dir, 'assets', 'app.js.gz'), gzipSync(body));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    writeFileSync(join(dir, 'preload.json'), '{"games":{}}');
    writeFileSync(join(dir, 'favicon.svg'), '<svg/>');

    const allowed = scanDist(dir);
    assert.ok(allowed.has(join(dir, 'assets', 'app.js')));
    assert.ok(allowed.has(join(dir, 'favicon.svg')));
    assert.ok(!allowed.has(join(dir, 'index.html')));
    assert.ok(!allowed.has(join(dir, 'preload.json')));
    assert.ok(!allowed.has(join(dir, 'assets', 'app.js.br')));
    assert.ok(!allowed.has(join(dir, 'assets', 'app.js.gz')));

    const cache = createStaticCache(dir);
    for (let i = 0; i < 500; i++) {
      assert.equal(cache.get(`/missing-${i}.js`), null);
    }
    assert.equal(cache.get('/../etc/passwd'), null);
    assert.equal(cache.get('/%ZZ'), null);
    assert.equal(cache.get('/index.html'), null);
    assert.equal(cache.get('/preload.json'), null);
    assert.equal(cache.get('/assets/app.js.br'), null);
    assert.equal(cache.get('/assets/app.js.gz'), null);
    assert.equal(cache.size(), 0, 'випадкові 404 і заблоковані шляхи не ростуть у пам’яті');

    const a = cache.get('/assets/app.js');
    assert.ok(a && a.br && a.gz);
    assert.equal(cache.size(), 1);
    assert.equal(cache.get('/assets/app.js'), a, 'повторний запит з кешу');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createStaticCache: семпли звуку (public/sfx) з версією в імені кешуються назавжди, без стиснення, як audio/mp4', () => {
  const dir = mkdtempSync(join(tmpdir(), 'korobka-static-'));
  try {
    mkdirSync(join(dir, 'sfx'), { recursive: true });
    writeFileSync(join(dir, 'sfx', 'knock.v1.m4a'), Buffer.alloc(3000, 7));
    writeFileSync(join(dir, 'sfx', 'License.txt'), 'CC0');
    const cache = createStaticCache(dir);
    const a = cache.get('/sfx/knock.v1.m4a');
    assert.ok(a);
    assert.equal(a.type, 'audio/mp4');
    assert.equal(a.cache, 'public, max-age=31536000, immutable');
    assert.equal(a.br, null);
    assert.equal(a.gz, null);
    assert.equal(cache.get('/sfx/License.txt')?.cache, 'no-cache');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const rawGet = (port: number, path: string, ae?: string) => new Promise<{ status: number; enc: string | undefined }>((resolve, reject) => {
  const req = request({ hostname: '127.0.0.1', port, path, headers: ae === undefined ? {} : { 'accept-encoding': ae } }, (res) => {
    res.resume();
    res.on('end', () => resolve({ status: res.statusCode ?? 0, enc: res.headers['content-encoding'] }));
  });
  req.on('error', reject);
  req.end();
});

test('HTTP-сервер: Accept-Encoding q=0/406 і нуль росту кешу статики на 404', { skip: !existsSync(new URL('../../dist/index.html', import.meta.url)) }, async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'korobka-ae-'));
  const srv = await start({ port: 0, dataDir });
  try {
    const r1 = await rawGet(srv.port, '/', 'gzip, br;q=0');
    assert.deepEqual(r1, { status: 200, enc: 'gzip' });

    const r2 = await rawGet(srv.port, '/', 'identity;q=0');
    assert.equal(r2.status, 406);

    const r3 = await rawGet(srv.port, '/', '*');
    assert.deepEqual(r3, { status: 200, enc: 'br' });

    const r4 = await rawGet(srv.port, '/', 'br;q=0, gzip;q=0');
    assert.deepEqual(r4, { status: 200, enc: undefined });

    const before = staticCacheSize();
    for (let i = 0; i < 50; i++) {
      const nf = await rawGet(srv.port, `/no-such-static-${i}.js`, 'br');
      assert.equal(nf.status, 404);
    }
    assert.equal(staticCacheSize(), before, '404 не додають записів у кеш статики');
  } finally {
    await srv.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
