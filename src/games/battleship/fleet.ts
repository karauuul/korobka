// Флот без залежностей: розстановка навмання, сусіди, перевірка. Сервер ставить флот, клієнт малює кораблі з тих самих клітинок.
import { FLEET, SIZE, type Ship } from './types.ts';

/** Сусіди клітинки разом з діагоналями (без самої клітинки). */
export function around(i: number): number[] {
  const r = Math.floor(i / SIZE), c = i % SIZE, out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < SIZE && cc >= 0 && cc < SIZE) out.push(rr * SIZE + cc);
  }
  return out;
}

/** Облямівка корабля: усі сусіди його клітинок, крім самих клітинок. */
export function halo(ship: Ship): number[] {
  const own = new Set(ship), out = new Set<number>();
  for (const i of ship) for (const j of around(i)) if (!own.has(j)) out.add(j);
  return [...out].sort((a, b) => a - b);
}

/** Флот за правилами: розміри FLEET, кожен корабель прямий і суцільний, кораблі не торкаються навіть кутами. */
export function valid(ships: Ship[]): boolean {
  const sizes = ships.map((s) => s.length).sort((a, b) => b - a);
  if (sizes.join() !== [...FLEET].join()) return false;
  const taken = new Set<number>();
  for (const s of ships) {
    const rows = s.map((i) => Math.floor(i / SIZE)), cols = s.map((i) => i % SIZE);
    const flat = rows.every((r) => r === rows[0]), tall = cols.every((c) => c === cols[0]);
    if (!flat && !tall) return false;
    const line = [...(flat ? cols : rows)].sort((a, b) => a - b);
    if (line.some((x, k) => k && x !== line[k - 1] + 1)) return false;
    for (const i of s) if (i < 0 || i >= SIZE * SIZE || taken.has(i)) return false;
    for (const i of s) taken.add(i);
  }
  for (const s of ships) for (const j of halo(s)) if (taken.has(j) && !s.includes(j)) return false;
  return true;
}

/** Розстановка навмання: великі першими, кожен у випадкове вільне місце з облямівкою. */
export function randomFleet(rng: () => number): Ship[] {
  for (;;) {
    const blocked = new Set<number>(), ships: Ship[] = [];
    let ok = true;
    for (const len of FLEET) {
      const spots: Ship[] = [];
      for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) for (const tall of len > 1 ? [false, true] : [false]) {
        if ((tall ? r : c) + len > SIZE) continue;
        const s = Array.from({ length: len }, (_, k) => (tall ? (r + k) * SIZE + c : r * SIZE + c + k));
        if (s.every((i) => !blocked.has(i))) spots.push(s);
      }
      if (!spots.length) { ok = false; break; }
      const s = spots[Math.floor(rng() * spots.length)];
      ships.push(s);
      for (const i of s) blocked.add(i);
      for (const j of halo(s)) blocked.add(j);
    }
    if (ok) return ships;
  }
}
