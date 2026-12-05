// Точки подій «Хто я?» для руху й звуку: нові записи логу view з n більшим за побачений у цьому з’єднанні (spec 3.3).
// Чиста функція без DOM: екран гри анімує з неї, звук може слухати те саме.
import type { LogEntry } from './types.ts';

/** Записи після seen; перший знімок (seen === null) нічого не віддає: те, що сталось до підключення, не грає. */
export function fresh(log: readonly LogEntry[], seen: number | null): LogEntry[] {
  return seen === null ? [] : log.filter((e) => e.n > seen);
}
export const lastN = (log: readonly LogEntry[], seen: number | null) => Math.max(seen ?? 0, ...log.map((e) => e.n));
