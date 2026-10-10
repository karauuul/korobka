import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW, skewClock } from './clock.ts';

test('зсув годинника: найменший зразок вікна, запізнілий знімок його не псує, новий сокет з нуля', () => {
  const c = skewClock();
  assert.equal(c.see(1_000, 1_300), 300, 'перший зразок');
  assert.equal(c.see(2_000, 2_100), 100, 'менша затримка: точніше');
  assert.equal(c.see(3_000, 32_000), null, 'знімок, що прийшов через 29 с, зсув не міняє');
  assert.equal(c.see(4_000, 4_100), null, 'той самий зсув: без змін');
  c.reset();
  assert.equal(c.see(5_000, 65_000), 60_000, 'новий сокет: годинник телефона перескочив, беремо як є');
  assert.equal(c.see(6_000, 6_500), 500);
});

test('зсув годинника: годинник сервера виправили назад на 60 с, новий зсув береться через вікно, без перепідключення', () => {
  const c = skewClock();
  let t = 0;
  assert.equal(c.see(t - 100, t), 100);
  // сервер відстав на 60 с: кожен зразок на 60 с гірший, поки в вікні є старі
  let got: number | null = null;
  for (t = 25_000; t <= WINDOW + 25_000; t += 25_000) got = c.see(t - 100 - 60_000, t) ?? got;
  assert.equal(got, 60_100, 'старі зразки вийшли з вікна: зсув новий');
  assert.equal(c.see(t - 60_100 - 5_000, t), null, 'запізнілий знімок після виправлення так само не псує');
});
