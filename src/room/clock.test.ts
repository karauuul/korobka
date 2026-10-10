import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skewClock } from './clock.ts';

test('зсув годинника: найменший зразок сокета, запізнілий знімок його не псує, новий сокет з нуля', () => {
  const c = skewClock();
  assert.equal(c.see(1_000, 1_300), 300, 'перший зразок');
  assert.equal(c.see(2_000, 2_100), 100, 'менша затримка: точніше');
  assert.equal(c.see(3_000, 32_000), null, 'знімок, що прийшов через 29 с, зсув не міняє');
  assert.equal(c.see(4_000, 4_100), null, 'той самий зсув: без змін');
  c.reset();
  assert.equal(c.see(5_000, 65_000), 60_000, 'новий сокет: годинник телефона перескочив, беремо як є');
  assert.equal(c.see(6_000, 6_500), 500);
});
