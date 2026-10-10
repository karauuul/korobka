import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cue, gateStep, holdScreen, keep, type Now, type Owed, type Seen } from './attention.ts';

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
const at = (turn: number, mine: boolean, o: Partial<Now> = {}): Now => ({ sid: 's1', epoch: 0, turn, mine, over: false, ...o });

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

test('перепідключення не стирає відстуканий хід: роль забрали, сокет обірвався, роль повернули в тому самому ході', () => {
  const { out } = run([at(3, false), at(3, true), at(3, false), at(3, false, { epoch: 1 }), at(3, true, { epoch: 1 }), at(4, false, { epoch: 1 }), at(5, true, { epoch: 1 })]);
  assert.deepEqual(out.map((x) => x[0]), [false, true, false, false, false, false, true]);
});

test('нова сесія починає пам’ять з нуля, перший її знімок мовчить', () => {
  const { seen } = run([at(1, false), at(1, true)]);
  assert.deepEqual(run([at(1, false, { sid: 's2' }), at(1, true, { sid: 's2' })], seen).out.map((x) => x[0]), [false, true]);
});

test('мітка вкладки: «Кінець» знімають реванш, лобі й закриття сесії, «Твій хід» знімає хід, що пішов', () => {
  const t = (mine: boolean, over: boolean) => ({ turn: 1, mine, over });
  assert.equal(keep('over', t(false, true)), 'over');
  assert.equal(keep('over', t(false, false)), null, 'реванш або лобі: фаза вже не over');
  assert.equal(keep('over', t(true, false)), null);
  assert.equal(keep('over', null), null, 'сесію закрито');
  assert.equal(keep('turn', t(true, false)), 'turn');
  assert.equal(keep('turn', t(false, false)), null);
  assert.equal(keep('turn', null), null);
  assert.equal(keep(null, t(true, true)), null);
});

/** Фальшивий navigator.wakeLock: кожен запит чекає, доки тест його не відпустить. */
function locks() {
  const asked: { ok: () => void; no: () => void; lock: { released: boolean; release: () => Promise<void> } }[] = [];
  return {
    asked,
    request: () => new Promise<{ released: boolean; release: () => Promise<void> }>((ok, no) => {
      const lock = { released: false, release: async () => { lock.released = true; } };
      asked.push({ ok: () => ok(lock), no: () => no(new Error('NotAllowed')), lock });
    }),
  };
}
const tick = () => new Promise((r) => setImmediate(r));

test('wake lock: один запит у польоті, сховали й показали під час запиту, другого sentinel немає', async () => {
  const wl = locks();
  let hidden = false;
  const h = holdScreen(wl, () => hidden);
  h.ask();
  hidden = true; h.ask();
  hidden = false; h.ask();
  assert.equal(wl.asked.length, 1, 'поки перший у польоті, нового запиту немає');
  wl.asked[0].ok();
  await tick();
  assert.equal(wl.asked.length, 1, 'вдалий запит закриває й відкладений повтор');
  h.stop();
  await tick();
  assert.equal(wl.asked[0].lock.released, true, 'кінець сесії звільняє');
});

test('wake lock: відмова під час повтору просить ще раз, відповідь після stop() звільняється одразу', async () => {
  const wl = locks();
  const h = holdScreen(wl, () => false);
  h.ask();
  h.ask();   // повернулися у вкладку, поки запит летить
  wl.asked[0].no();
  await tick();
  assert.equal(wl.asked.length, 2, 'відкладений повтор після відмови');
  h.stop();
  wl.asked[1].ok();
  await tick();
  assert.equal(wl.asked[1].lock.released, true, 'запізнілий sentinel не тече');
  h.ask();
  assert.equal(wl.asked.length, 2, 'після stop() запитів немає');
});

/** Прогін воріт стуку: кожен крок [знімок, стук, ворота], на виході борг і що пролунало: b звук і вібрація, g світіння. */
function gate(steps: [Now | null, boolean, { held: boolean; hidden: boolean }][], from: Owed = null) {
  let owed = from;
  const out: string[] = [];
  for (const [now, knock, g] of steps) {
    const r = gateStep(owed, now, knock, g);
    owed = r.owed;
    out.push(`${r.buzz ? 'b' : ''}${r.glow ? 'g' : ''}`);
  }
  return { owed, out };
}
const OPEN = { held: false, hidden: false }, HELD = { held: true, hidden: false }, HID = { held: true, hidden: true };
const T = (turn: number, mine = true, over = false, sid = 's1', epoch = 0): Now => ({ sid, epoch, turn, mine, over });

test('ворота стуку: під час перевороту стук чекає й лунає раз, коли плитка лягла; без перевороту одразу', () => {
  assert.deepEqual(gate([[T(2), true, OPEN]]).out, ['bg']);
  const r = gate([[T(2), true, HELD], [T(2), false, HELD], [T(2), false, OPEN], [T(2), false, OPEN]]);
  assert.deepEqual(r.out, ['', '', 'bg', '']);
  assert.equal(r.owed, null);
});

test('ворота стуку: борг за хід, що минув, не лунає (хід, сесія, сокет, кінець, без сесії)', () => {
  const stale = (next: Now | null) => gate([[T(2), true, HELD], [next, false, HELD], [next, false, OPEN]]);
  assert.deepEqual(stale(T(3, false)).out, ['', '', ''], 'суперники відкрили й завершили хід');
  assert.deepEqual(stale(T(2, false)).out, ['', '', ''], 'роль забрали в тому самому ході');
  assert.deepEqual(stale(T(2, true, true)).out, ['', '', ''], 'партія скінчилась');
  assert.deepEqual(stale(T(2, true, false, 's2')).out, ['', '', ''], 'інша сесія');
  assert.deepEqual(stale(T(2, true, false, 's1', 1)).out, ['', '', ''], 'інший сокет');
  assert.deepEqual(stale(null).out, ['', '', ''], 'сесію закрито');
  // реванш: хід росте в межах сесії, тож новий хід не підхоплює старий борг
  assert.deepEqual(gate([[T(2), true, HELD], [T(2, true, true), false, HELD], [T(3, false), false, OPEN]]).out, ['', '', '']);
});

test('ворота стуку: свіжий стук заміняє старий борг, другої вібрації немає', () => {
  // прихована вкладка: звук одразу, світіння в борг; новий хід стукає одразу й знімає борг
  const r = gate([[T(2), true, HID], [T(3, false), false, HID], [T(4), true, HID], [T(4), false, OPEN]]);
  assert.deepEqual(r.out, ['b', '', 'b', 'g']);
  assert.equal(r.owed, null);
  const s = gate([[T(2), true, HELD], [T(4), true, OPEN], [T(4), false, OPEN]]);
  assert.deepEqual(s.out, ['', 'bg', ''], 'відчинені ворота: одразу, борг за 2 знято');
});

test('ворота стуку: прихована вкладка не тримає звук, а світіння чекає, доки плитка ляже', () => {
  // повернення у вкладку посеред перевороту: світіння ще чекає, другої вібрації немає
  assert.deepEqual(gate([[T(2), true, HID], [T(2), false, HELD], [T(2), false, OPEN]]).out, ['b', '', 'g']);
  // вкладку сховали посеред перевороту: звук одразу, світіння далі чекає
  assert.deepEqual(gate([[T(2), true, HELD], [T(2), false, HID], [T(2), false, OPEN]]).out, ['', 'b', 'g']);
});
