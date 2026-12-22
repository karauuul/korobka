import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIXED } from './decks.ts';
import { deal, lines } from './poster.ts';

test('слово плакатом: до трьох рядків, жодної згубленої літери, найдовше слово набору ще читабельне', () => {
  for (const w of [...MIXED, 'Г'.repeat(32), 'Леонардо ді Капріо', 'і']) {
    const { rows, em } = lines(w);
    assert.equal(rows.join(''), w.toLocaleUpperCase('uk'), w);
    assert.ok(rows.length <= 3, w);
    assert.ok(em <= 12.5, `${w}: ${em}`);
  }
  assert.deepEqual(lines('Кіт').rows, ['КІТ']);
  assert.deepEqual(lines('Кіт Леопольд').rows, ['КІТ ', 'ЛЕОПОЛЬД']);
  assert.deepEqual(lines('Григорій Квітка-Основ’яненко').rows, ['ГРИГОРІЙ ', 'КВІТКА-', 'ОСНОВ’ЯНЕНКО']);
});

test('ряд під сценою: ряди повні, моя картка на два місця', () => {
  assert.deepEqual(deal(4, 1, true), { cols: 5, span: [2, 1, 1, 1] });
  assert.deepEqual(deal(9, 2, false), { cols: 20, span: [4, 4, 4, 4, 4, 5, 5, 5, 5] });
  assert.deepEqual(deal(8, 2, true), { cols: 20, span: [8, 4, 4, 4, 5, 5, 5, 5] });
  for (let n = 1; n <= 10; n++) for (const rows of [1, 2, 3]) for (const wide of [false, true]) {
    const { cols, span } = deal(n, rows, wide);
    assert.equal(span.length, n);
    assert.equal(span.reduce((a, b) => a + b, 0) % cols, 0, `${n} у ${rows}`);
    let at = 0;
    for (const s of span) { at += s; assert.ok(at <= cols); if (at === cols) at = 0; }
  }
});
