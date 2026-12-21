// Нотатки гравця до своїх питань: лише цей браузер, лише поточна партія (нова затирає стару, тож сховище не росте).
import type { LogEntry, PlayerId } from './types.ts';

export type Notes = Record<number, string>;   // n запису логу → текст
const KEY = 'kb_notes';

/** Мої питання з певною відповіддю, нові першими. Лише «Так» і «Ні»: «Не знаю» й «Спірно» нічого не з’ясували. */
export const answered = (log: readonly LogEntry[], me: PlayerId) =>
  log.flatMap((e) => (e.kind === 'answer' && e.by === me && (e.out === 'yes' || e.out === 'no') ? [{ n: e.n, out: e.out }] : [])).reverse();

export function load(id: string): Notes {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { id: string; notes: Notes } | null;
    return x?.id === id && x.notes && typeof x.notes === 'object' ? x.notes : {};
  } catch { return {}; }
}
export function save(id: string, notes: Notes) {
  try { localStorage.setItem(KEY, JSON.stringify({ id, notes })); } catch { /* приватний режим: нотатки живуть до перезавантаження */ }
}
