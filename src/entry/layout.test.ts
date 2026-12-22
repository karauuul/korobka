import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layout, SEATS, seats } from './layout.ts';

const SCREENS = [[320, 568], [375, 553], [390, 844], [430, 932], [768, 1024], [1024, 1366], [667, 375], [844, 390], [1024, 600], [1024, 768], [1280, 720], [1440, 900], [2560, 1440], [3440, 1440]];

test('коробка, герой і рядок кнопок влазять на кожен екран, з 1 до 12 ігор', () => {
  for (const [W, H] of SCREENS) for (const games of [1, 2, 4, 6, 7, 12]) for (const room of [false, true]) for (const tabs of room ? [true, false] : [true]) {
    const v = layout(W, H, { games, tabs, room, people: 12 }), at = `${W}x${H} games=${games} room=${room} tabs=${tabs}`;
    assert.ok(2 * v.half * v.u <= W, `${at}: коробка ширша за екран`);
    assert.ok(v.cols * Math.ceil(games / v.cols) >= games, `${at}: сітка мала`);
    // телефон з 12 іграми на найнижчому екрані: клапан високий, але зверху лишається місце на героя
    assert.ok(H / v.u - v.fh >= 150, `${at}: зверху ${Math.round(H / v.u - v.fh)}`);
    if (!v.phone) assert.ok(66 * v.u >= 43, `${at}: кнопки нижчі за 44`);
  }
});

test('місця людей не виходять за коробку й не налазять одне на одне', () => {
  for (const [W, H] of SCREENS) for (let n = 1; n <= SEATS; n++) {
    const v = layout(W, H, { games: 4, tabs: false, room: true, people: n }), s = seats(n, v);
    assert.equal(s.length, n);
    for (const a of s) assert.ok(Math.abs(a.x) + a.w / 2 <= v.half + 1, `${W}x${H} n=${n}: x=${a.x} half=${v.half}`);
    for (const a of s) for (const b of s) if (a !== b && a.row === b.row) assert.ok(Math.abs(a.x - b.x) >= a.w - 0.01);
  }
});
