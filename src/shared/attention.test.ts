import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cue, type Now, type Seen } from './attention.ts';

/** Прогін знімків через cue: на кожен знімок [стук, кінець]. */
function run(steps: Now[], from: Seen | null = null) {
  let seen = from;
  const out = steps.map((n) => {
    const r = cue(seen, n);
    seen = r.seen;
    return [r.knock, r.ended];
  });
  return { out, seen };
}
const at = (turn: number, mine: boolean, o: Partial<Now> = {}): Now => ({ epoch: 0, turn, mine, over: false, ...o });

test('перший знімок мовчить, навіть коли хід уже мій', () => {
  assert.deepEqual(run([at(1, true), at(1, true)]).out, [[false, false], [false, false]]);
  assert.deepEqual(run([at(1, false)]).out, [[false, false]]);
});

test('один стук на хід: перехід у «чекають на мене», повтори того самого ходу мовчать', () => {
  // капітан: хід 1 його, далі відгадують (не він), хід 2 суперників, хід 3 знову його
  const { out } = run([at(0, false), at(1, true), at(1, true), at(1, false), at(2, false), at(3, true), at(3, true)]);
  assert.deepEqual(out.map((x) => x[0]), [false, true, false, false, false, true, false]);
});

test('роль забрали й повернули в тому самому ході: другого стуку немає', () => {
  const { out } = run([at(4, false), at(4, true), at(4, false), at(4, true), at(5, false), at(6, true)]);
  assert.deepEqual(out.map((x) => x[0]), [false, true, false, false, false, true]);
});

test('перепідключення (нова epoch): перший знімок лише запам’ятовується', () => {
  const { seen } = run([at(1, false), at(1, true)]);
  // поки не було зв’язку, хід 1 пройшов, і вже хід 3 мій: мовчимо, а наступний знімок того ж ходу теж
  assert.deepEqual(run([at(3, true, { epoch: 1 }), at(3, true, { epoch: 1 }), at(4, false, { epoch: 1 }), at(5, true, { epoch: 1 })], seen).out.map((x) => x[0]),
    [false, false, false, true]);
});

test('кінець партії: позначка без стуку, раз', () => {
  const { out } = run([at(2, true), at(2, true, { over: true }), at(2, false, { over: true })]);
  assert.deepEqual(out, [[false, false], [false, true], [false, false]]);
  // підсумки як перший знімок не позначаються
  assert.deepEqual(run([at(2, false, { over: true })]).out, [[false, false]]);
});
