// Стіл Балу масок на кожному вікні: місця, годинник, дуель і віяло не налазять одне на одного й не виходять за борт.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cardH, duelSlots, duelTag, fanSlots, plan, type Box, type Slot } from './plan.ts';

/** Розмір плити: телефон 360×640 і 390×844, 320×568, планшет стоячи й боком, ноут, 1440×900 (і з чатом), 2000×990 (і з чатом), 2560×1300. */
const SIZES: [number, number][] = [[352, 504], [382, 708], [312, 430], [740, 930], [944, 542], [944, 414], [1000, 674], [1360, 674], [1360, 764], [1200, 400], [1590, 790], [1920, 790], [2000, 1100]];
const inside = (b: Box, W: number, H: number) => b.x >= 0 && b.y >= 0 && b.x + b.w <= W + 0.5 && b.y + b.h <= H + 0.5;
const hit = (a: Box, b: Box) => a.x + a.w > b.x + 0.5 && b.x + b.w > a.x + 0.5 && a.y + a.h > b.y + 0.5 && b.y + b.h > a.y + 0.5;
const box = (s: Slot): Box => ({ x: s.x - s.w / 2, y: s.y - cardH(s.w) / 2, w: s.w, h: cardH(s.w) });

// 9.2 em це «Наталія-Вікторія»
for (const [W, H] of SIZES) for (const n of [6, 7, 8]) for (const em of [3, 9.2]) {
  test(`стіл ${W}×${H} на ${n}, нік ${em} em`, () => {
    const p = plan(n, W, H, em), seats: Box[] = p.seats.map((s) => ({ ...s, w: p.sw, h: p.sh }));
    assert.equal(seats.length, n);
    for (const [i, a] of seats.entries()) {
      assert.ok(inside(a, W, H), `місце ${i} за бортом`);
      for (const b of seats.slice(i + 1)) assert.ok(!hit(a, b), 'місця налазять');
      const dx = Math.max(a.x - p.dial.x, 0, p.dial.x - a.x - a.w), dy = Math.max(a.y - p.dial.y, 0, p.dial.y - a.y - a.h);
      assert.ok(Math.hypot(dx, dy) >= p.dial.d / 2 - 0.5, `годинник торкається місця ${i}`);
    }
    // я внизу
    assert.equal(p.seats[0].y, Math.max(...p.seats.map((s) => s.y)));
    const big: Box = { x: p.dial.x - p.big / 2, y: p.dial.y - cardH(p.big) / 2 - 8, w: p.big, h: cardH(p.big) + 24 };
    assert.ok(seats.every((s) => !hit(s, big)), 'оголошена маска налазить на місце');
    for (const k of [2, 3, 5, n]) {
      const xs = duelSlots(p, k).map(box), tag = box(duelTag(p, k));
      assert.ok(inside(tag, W, H) && (k < 5 || xs.every((a) => !hit(a, tag))), `дуель на ${k}: ярлик на картці`);
      for (const [i, a] of xs.entries()) {
        assert.ok(a.w >= 36 && inside(a, W, H), `дуель на ${k}: ${a.w}`);
        for (const b of xs.slice(i + 1)) assert.ok(!hit(a, b), `дуель на ${k}: картки налазять`);
        if (H >= 480) assert.ok(seats.every((s) => !hit(s, a)), `дуель на ${k}: картка на місці`);
      }
    }
    const fan = fanSlots(p, n).map((s) => ({ ...box(s), h: cardH(s.w) + 22 }));
    for (const [i, a] of fan.entries()) {
      assert.ok(a.w >= 40 && inside(a, W, H), `віяло ${a.w}`);
      for (const b of fan.slice(i + 1)) assert.ok(!hit(a, b), 'віяло налазить');
      assert.ok(seats.every((s) => !hit(s, a)), 'віяло на місці');
    }
  });
}
