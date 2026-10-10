import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssMs } from './flip.ts';

test('cssMs: секунди й мілісекунди, мініфікований запис, список, сміття', () => {
  assert.equal(cssMs('640ms'), 640);
  assert.equal(cssMs('.64s'), 640);   // так --d-hero пише продакшн-білд
  assert.equal(cssMs('0.42s'), 420);
  assert.equal(cssMs(' 1.5S '), 1500);
  assert.equal(cssMs('0s'), 0);
  assert.equal(cssMs('2e2ms'), 200);
  assert.equal(cssMs('.64s, 90ms'), 640);
  assert.equal(cssMs('90ms,1s'), 1000);
  assert.equal(cssMs(''), null);
  assert.equal(cssMs('640'), null);
  assert.equal(cssMs('auto'), null);
  assert.equal(cssMs('1s, auto'), null);
});
