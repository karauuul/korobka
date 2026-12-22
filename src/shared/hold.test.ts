import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldStep, type Held } from './hold.ts';

/** Рендери підряд: [value, held, key] → що видно. */
const seen = (...r: [string, boolean, unknown?][]) => {
  let s: Held<string> | null = null;
  return r.map(([v, h, k]) => (s = heldStep(s, v, h, k)).v).join('');
};

test('heldStep: тримає значення з-перед held, відпускає з held, з новим key і на першому рендері', () => {
  assert.equal(seen(['a', false], ['b', true], ['c', true], ['c', false], ['d', false]), 'aaacd');
  assert.equal(seen(['a', false], ['b', true], ['c', false], ['d', true]), 'aacc', 'друге утримання тримає вже нове');
  assert.equal(seen(['a', false, 1], ['b', true, 1], ['c', true, 2], ['d', true, 2], ['e', false, 2], ['f', true, 2]), 'aacdee', 'новий матч: живе до кінця цього held');
  assert.equal(seen(['a', true], ['b', true], ['c', false], ['d', true]), 'abcc', 'перший знімок уже під held: тримати нічого');
});
