import { test } from 'node:test';
import assert from 'node:assert/strict';
import { posterPx, upperEm } from './fit.ts';

test('posterPx: слово, нік і кілька рядків не ширші за width і не більші за max', () => {
  for (const t of ['ФРАНКЕНШТЕЙН', 'Maximilian_99', 'Щ', '王']) for (const w of [120, 327, 900]) {
    const px = posterPx(t, w, 200);
    assert.ok(px <= 200 && upperEm(t) * px <= w, `${t} у ${w}: ${px}`);
  }
  assert.equal(posterPx('Щ', 900, 200), 200);
  const one = posterPx('Шерлок Холмс', 300, 400), two = posterPx('Шерлок Холмс', 300, 400, 2);
  assert.ok(two > one && upperEm('Шерлок') * two <= 300, 'два рядки більші, кожен вліз');
  assert.equal(posterPx('Шерлок', 300, 400, 2), posterPx('Шерлок', 300, 400), 'одне слово не рвемо');
  assert.equal(posterPx('', 300, 64), 64);
});
