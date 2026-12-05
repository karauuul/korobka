// Боти для sim.test.ts і калібрування чисел (spec-masks 3): грають лише за тим, що бачать у view, як живі гравці.
// Не імпортується ні сервером, ні клієнтом.
import type { Ctx, PlayerId } from '../types.ts';
import { masks } from './rules.ts';
import { MASKS, type Action, type Mask, type State, type View } from './types.ts';

export type Rng = () => number;
/** Детермінований rng (mulberry32). */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ctxOf = (ids: PlayerId[], rng: Rng, now: number, hostId = ids[0]): Ctx => ({
  now, rng, hostId, members: ids.map((id) => ({ id, name: id, online: true, wins: 0 })), memory: { usedWords: [], seenCards: [] },
});

/** Пам’ять бота: що він бачив на відкриттях і показі (як людина, що запам’ятовує). Зміщення під столом він не відстежує. */
export type Mind = { seen: Record<string, Mask | null> };

const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];

/** Наступна дія бота p або null, якщо від нього зараз нічого не чекають. */
export function botMove(v: View, p: PlayerId, mind: Mind, rng: Rng, style = 1): Action | null {
  // що бачив: показ і відкриття
  if (v.faces) for (const [x, m] of Object.entries(v.faces)) mind.seen[x] = m;
  if (v.reveal) for (const r of v.reveal.shown) mind.seen[r.spot] = r.mask;
  if (v.mine) mind.seen[p] = v.mine;
  const spots = [...v.seats, ...v.chairs].filter((x) => x !== p);
  const players = v.seats.filter((x) => x !== p);
  switch (v.phase) {
    case 'show':
      return v.ready.includes(p) ? null : { type: 'ready' };
    case 'turn': {
      if (v.active !== p) return null;
      const r = rng();
      if (v.firstRound) return { type: 'under', turn: v.turn, target: pick(spots, rng) };
      if (v.mine) {
        // знаю свою маску: здебільшого кажу правду, інколи плутаю сліди
        if (r < 0.7 * style) return { type: 'claim', turn: v.turn, mask: v.mine };
        if (r < 0.85) return { type: 'under', turn: v.turn, target: pick(spots, rng) };
        return { type: 'claim', turn: v.turn, mask: pick(v.masks, rng) };
      }
      if (r < 0.35) return { type: 'peek', turn: v.turn };
      if (r < 0.6) return { type: 'under', turn: v.turn, target: pick(spots, rng) };
      return { type: 'claim', turn: v.turn, mask: pick(v.masks, rng) };
    }
    case 'under':
      return v.under?.by === p ? { type: 'swap', turn: v.turn, did: rng() < 0.5 ? 1 : 0 } : null;
    case 'claim': {
      const c = v.claim!;
      if (c.by === p || !v.me || c.answers[p] !== undefined) return null;
      const mine = v.mine === c.mask;
      const contest = mine ? rng() < 0.9 : v.mine ? rng() < 0.03 : rng() < 0.12;
      return { type: 'answer', turn: v.turn, contest };
    }
    case 'power': {
      const w = v.power!;
      if (w.owner !== p) return null;
      if (w.need === 'spot') return { type: 'power', turn: v.turn, target: pick(spots, rng), guess: null };
      // Ворон і Сова б’ють найбагатшого; Сова називає, що бачила, або навмання
      const rich = [...players].sort((a, b) => v.coins[b] - v.coins[a])[0];
      if (w.need === 'player') return { type: 'power', turn: v.turn, target: rich, guess: null };
      return { type: 'power', turn: v.turn, target: rich, guess: mind.seen[rich] ?? pick(v.masks.filter((m) => m !== v.mine), rng) };
    }
    default:
      return null;
  }
}

export type Game = { s: State; ids: PlayerId[]; now: number; actions: number; turnsAt: Record<string, number> };

/** Одна партія ботами до over (або до ліміту кроків). onStep викликається після кожної прийнятої дії. leaveP: ймовірність, що хтось піде. */
export function playOut(ids: PlayerId[], rng: Rng, opt: { leaveP?: number; onStep?: (s: State, a: Action, by: PlayerId) => void; maxActions?: number; style?: number } = {}) {
  let now = 1_000_000;
  const s = masks.init(ids, ctxOf(ids, rng, now));
  const minds: Record<string, Mind> = Object.fromEntries(ids.map((p) => [p, { seen: {} }]));
  masks.act(s, ids[0], { type: 'start' }, ctxOf(ids, rng, now));
  let actions = 0, idle = 0;
  const max = opt.maxActions ?? 5000;
  while (s.phase !== 'over' && actions < max) {
    now += 1000;
    const cx = ctxOf(s.seats, rng, now, s.seats[0]);
    if (opt.leaveP && rng() < opt.leaveP && s.seats.length > 2) {
      masks.leave!(s, pick(s.seats, rng), cx);
      opt.onStep?.(s, { type: 'skip', turn: -1 }, '');
      continue;
    }
    // кого зараз чекають (як сервер: показ, хід, під столом, вікно, сила); view лише для одного з них
    const wait = s.phase === 'show' ? s.seats.filter((p) => !s.ready.includes(p))
      : s.phase === 'turn' ? [s.seats[s.active]]
      : s.phase === 'under' ? [s.under!.by]
      : s.phase === 'power' ? [s.power!.owner]
      : s.phase === 'claim' ? s.seats.filter((p) => p !== s.claim!.by && s.claim!.answers[p] === undefined) : [];
    let moved = false;
    for (const p of shuffle(wait, rng).slice(0, 1)) {
      const a = botMove(masks.view(s, p), p, minds[p], rng, opt.style);
      if (!a) continue;
      masks.act(s, p, a, cx);
      actions++;
      opt.onStep?.(s, a, p);
      moved = true;
    }
    if (!moved) {
      // ніхто не відповідає: показ чи вікно заперечення закривається за часом
      now += 20_000;
      const late = ctxOf(s.seats, rng, now, s.seats[0]);
      if (s.phase === 'show') masks.act(s, s.seats[0], { type: 'flip', turn: s.turn }, late);
      else if (s.phase === 'claim') masks.act(s, s.seats[0], { type: 'close', turn: s.turn }, late);
      else if (++idle > 3) throw new Error(`застрягло у ${s.phase}`);
      opt.onStep?.(s, { type: 'close', turn: s.turn }, '');
    }
  }
  return { s, actions };
}

function shuffle<T>(xs: readonly T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export { MASKS };
