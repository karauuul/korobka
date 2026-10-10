// Відмова завершення з меню корони (Room.tsx useEndNotice): прив’язана до контексту в мить надсилання і гасне назавжди на першій
// його зміні, а не перевіряється на рівність: повернення в той самий контекст (корону забрали й віддали, «Ще раз» дав ту саму фазу
// в тій самій сесії) старої відмови не оживляє. Без React і import.meta.glob, тож перевіряється node --test.
import type { State } from './store.ts';

/** Контекст завершення: сесія, фаза, чи керую я і scope пункту завершення від гри (хід, партія; host.ts). null: сесії немає. */
export function endKey(s: Pick<State, 'room' | 'me'>, scope: (game: string, view: unknown) => unknown): string | null {
  const ses = s.room?.session;
  if (!s.room || !ses) return null;
  return JSON.stringify([ses.id, (ses.view as { phase?: unknown }).phase ?? null, s.room.hostId === s.me?.id, scope(ses.game, ses.view) ?? null]);
}

/** Засувка: жива, доки кожен побачений ключ той самий, що в мить надсилання; перша зміна закриває її назавжди. */
export function latch(key: string) {
  let open = true;
  return {
    see(k: string | null) {
      if (k !== key) open = false;
      return open;
    },
    get open() { return open; },
  };
}
