import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qr } from './qr.ts';

test('QR: матриця збігається з еталоном (пакет qrcode 1.5, рівень L, маска 0), задовгий текст дає null', () => {
  // рядки матриці двійковими числами в base36: версія 3 для посилання на кімнату
  const want = '8tb0xr 4imzb5 6gyan1 6gm6vx 6gmj4t 4ilu81 8tz2pr pibk 8b33k4 1513gp 1hcktj 37eswi nyy8b 8nrydl 804wej 8migru 8oyyuj 4ciwnh 62bhpf 3dtcm2 4xe1v4 16tcn 8ty15n 4jhvko 6hdfqr 6gourb 6hgit5 4j60k2 8ubpc3'.split(' ');
  assert.deepEqual(qr('https://korobka.katr.net/r/AbCdEfGh12')!.map((r) => parseInt(r.map(Number).join(''), 2).toString(36)), want);
  // версії 1–5: розмір росте лише тоді, коли дані не влазять
  assert.deepEqual([1, 17, 18, 32, 33, 53, 54, 78, 79, 106].map((n) => qr('x'.repeat(n))!.length), [21, 21, 25, 25, 29, 29, 33, 33, 37, 37]);
  assert.equal(qr('x'.repeat(107)), null);
});
