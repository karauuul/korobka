// Бал масок: симуляція тисяч партій ботами (docs/spec-masks.md 8, 9). Чисті правила з фіксованими seed, без сервера.
// Після кожної дії: маски це перестановка роздачі, знання ніколи не хибне, дукати зберігаються й не від’ємні, північ не перейдено.
// У частині партій на кожному обміні стан розгалужується на «міняв» і «лишив»: view решти мусить збігтися байт-у-байт.
// Наприкінці: кожна партія закінчилась, частки перемог місць і масок у смугах.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playOut, seeded } from './bots.ts';
import { masks } from './rules.ts';
import type { State } from './types.ts';

const GAMES = 240;   // на кожен розмір столу, 4–8: 1200 партій

function check(s: State) {
  if (s.phase === 'setup') return;
  const spots = [...s.seats, ...s.chairs];
  assert.deepEqual(spots.map((x) => s.at[x]).sort(), [...s.masks].sort(), 'маски не перестановка роздачі');
  for (const o of s.seats) for (const x of spots) {
    const k = s.know[o][x];
    assert.ok(k === null || k === s.at[x], `знання ${o} про ${x} хибне`);
  }
  const sum = s.seats.reduce((a, p) => a + s.coins[p], 0) + s.pot;
  assert.equal(sum, s.bank, 'дукати не зберігаються');
  for (const p of s.seats) assert.ok(s.coins[p] >= 0, 'мінус');
  assert.ok(s.pot >= 0);
  assert.ok(s.step <= s.limit, 'після півночі');
}

function forkSwap(s: State, rngSeed: number) {
  if (s.phase !== 'under') return;
  const by = s.under!.by, now = 1;
  const ctx = { now, rng: seeded(rngSeed), hostId: s.seats[0], members: s.seats.map((id) => ({ id, name: id, online: true, wins: 0 })), memory: { usedWords: [], seenCards: [] } };
  const yes = structuredClone(s), no = structuredClone(s);
  masks.act(yes, by, { type: 'swap', turn: s.turn, did: 1 }, ctx);
  masks.act(no, by, { type: 'swap', turn: s.turn, did: 0 }, ctx);
  if (yes.phase === 'over') return;   // обмін останнім ходом балу: у підсумках маски й так відкриті всім
  for (const p of [...s.seats.filter((x) => x !== by), null]) {
    assert.equal(JSON.stringify(masks.view(yes, p)), JSON.stringify(masks.view(no, p)), `обмін видно ${p}`);
  }
}

test('тисячі партій ботами: інваріанти, кінець не пізніше півночі, баланс місць і масок', () => {
  const report: string[] = [], rates: string[] = [];
  for (const n of [4, 5, 6, 7, 8]) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const seatWins = Array<number>(n).fill(0), maskWins: Record<string, number> = {}, maskHeld: Record<string, number> = {};
    const ends: Record<string, number> = {};
    let steps = 0;
    for (let g = 0; g < GAMES; g++) {
      const rng = seeded(n * 100_003 + g);
      let order: string[] = [];
      const fuzz = g % 10 === 0, leaving = g % 7 === 3;
      const { s, actions } = playOut(ids, rng, {
        leaveP: leaving ? 0.01 : 0,
        onStep: (st) => {
          if (!order.length && st.phase !== 'setup') order = [...st.seats];
          check(st);
          if (fuzz) forkSwap(st, g);
        },
      });
      assert.equal(s.phase, 'over', `партія ${n}/${g} не скінчилась за ${actions} дій`);
      check(s);
      const o = s.over!;
      ends[o.reason] = (ends[o.reason] ?? 0) + 1;
      if (leaving) continue;
      steps += s.step;
      assert.ok(o.winners.length > 0);
      for (const w of o.winners) seatWins[order.indexOf(w)] += 1 / o.winners.length;
      // сила маски в руках гравця: хто хоч раз застосував її за партію і чи виграв
      const used = new Set(s.log.flatMap((e) => (e.kind === 'power' ? [`${e.mask} ${e.by}`] : [])));
      for (const k of used) {
        const [m, p] = k.split(' ');
        maskHeld[m] = (maskHeld[m] ?? 0) + 1;
        if (o.winners.includes(p)) maskWins[m] = (maskWins[m] ?? 0) + 1 / o.winners.length;
      }
    }
    const played = seatWins.reduce((a, b) => a + b, 0);
    const share = seatWins.map((w) => w / played);
    // місця: жодне не виграє рідше за половину чи частіше за 1.9 від рівної частки
    for (const [i, x] of share.entries()) assert.ok(x > 0.5 / n && x < 1.9 / n, `${n} гравців, місце ${i}: ${x.toFixed(3)}`);
    // маски: хто застосовував силу маски, виграє не рідше 0.5 і не частіше 2.5 від рівного
    for (const [m, held] of Object.entries(maskHeld)) {
      if (held < 60) continue;
      const rate = (maskWins[m] ?? 0) / held;
      assert.ok(rate > 0.5 / n && rate < 2.5 / n, `${n} гравців, ${m}: ${rate.toFixed(3)}`);
    }
    // кінець не лише північчю: поріг досяжний на кожному столі
    assert.ok((ends.goal ?? 0) > GAMES * 0.2, `${n}: поріг ${ends.goal}`);
    rates.push(`${n}: ${Object.entries(maskHeld).map(([m, h]) => `${m} ${((maskWins[m] ?? 0) / h * n).toFixed(2)}`).join(' ')}`);
    report.push(`${n}: ходів ${(steps / played).toFixed(1)}, ${JSON.stringify(ends)}, місця ${share.map((x) => x.toFixed(2)).join(' ')}`);
  }
  console.log(report.join('\n'));
  console.log(rates.join('\n'));
});
