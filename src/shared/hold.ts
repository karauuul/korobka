// «Стіл не видає раніше за картку» (agent/design/v7/brief.md): док, шапка й очки стоять на попередньому значенні, доки картка не ляже.
// Лише вигляд: дії завжди йдуть за живим знімком.
import { useRef } from 'react';

export type Held<T> = { v: T; key: unknown; free: boolean };
/** Крок утримання: held бере попереднє значення; новий key (матч, підключення) і перший рендер відпускають до кінця цього held. */
export function heldStep<T>(was: Held<T> | null, v: T, held: boolean, key?: unknown): Held<T> {
  if (held && was && !was.free && Object.is(was.key, key)) return was;
  return { v, key, free: held };
}

/** Останнє value з-перед held, доки held не стане false; зміна key відпускає одразу. */
export function useHeld<T>(value: T, held: boolean, key?: unknown): T {
  const s = useRef<Held<T> | null>(null);
  return (s.current = heldStep(s.current, value, held, key)).v;
}
