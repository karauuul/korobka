import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT, dropped, grid, parse, type Lay } from './blocks.ts';

test('розкладка блоків: зіпсований запис дає типову', () => {
  for (const raw of [null, '', 'сміття{', '[]', '42', '{"side":"x","top":false}', '{"side":"l"}', '{"side":"l","top":"так"}', '["games","people","invite"]']) {
    assert.deepEqual(parse(raw), DEFAULT, String(raw));
  }
  assert.deepEqual(parse('{"side":"l","top":true,"зайве":1}'), { side: 'l', top: true });
});

test('розкладка блоків: ігри міняють бік, картки з кодом міняються між собою, блок на собі нічого не міняє', () => {
  const s: Lay = { side: 'r', top: false };
  assert.deepEqual(dropped(s, 'games', 'people'), { side: 'l', top: false });
  assert.deepEqual(dropped(s, 'invite', 'games'), { side: 'l', top: false });
  assert.deepEqual(dropped(s, 'people', 'invite'), { side: 'r', top: true });
  assert.deepEqual(dropped(dropped(s, 'invite', 'people'), 'people', 'invite'), s);
  assert.equal(dropped(s, 'games', 'games'), s);
});

test('сітка: у кожній розкладці кожен блок має свою область, ігри збоку на весь зріст, вужче все рядами', () => {
  for (const side of ['l', 'r'] as const) for (const top of [false, true]) {
    const wide = grid({ side, top }, true), narrow = grid({ side, top }, false);
    for (const g of [wide, narrow]) for (const b of ['people', 'invite', 'games']) assert.ok(g.areas.includes(b), `${side} ${top}: ${b}`);
    // ігри в кожному ряду широкої сітки, з обраного боку
    const rows = wide.areas.split('" "').map((r) => r.replaceAll('"', '').split(' '));
    assert.equal(rows.length, 2);
    for (const r of rows) assert.equal(r[side === 'l' ? 0 : 1], 'games');
    assert.deepEqual(rows.map((r) => r[side === 'l' ? 1 : 0]), top ? ['invite', 'people'] : ['people', 'invite']);
    assert.deepEqual(wide.cols, side === 'l' ? ['games', 'left'] : ['left', 'games']);
    assert.deepEqual(narrow.rows, side === 'l' ? ['games', ...(top ? ['invite', 'people'] : ['people', 'invite'])] : [...(top ? ['invite', 'people'] : ['people', 'invite']), 'games']);
  }
});
