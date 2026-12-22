// Чанк столу. Форму першого входу вже можна заповнювати, поки він у дорозі.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { warmAudio } from '../shared/audio.ts';
import { watchHidden } from '../shared/hidden.ts';
import type { Profile, RoomBoot } from '../shared/protocol.ts';
import { arrive } from './arrive.ts';
import { onPreloadError, pending, preloadGame } from './games.ts';
import { connect } from './net.ts';
import { App } from './Room.tsx';
import { CHUNK_WAIT, gate, get, init, set, type State } from './store.ts';

export function prepare(info: Pick<State, 'id' | 'code' | 'game' | 'pick' | 'present'>, boot: RoomBoot) {
  init({ ...info, me: boot.me, landing: false, room: null, offline: false, restarting: false, back: false, full: false, limited: false, peek: null, arrived: [], skew: Date.now() - boot.now });
  try { localStorage.removeItem(`kb_last_${boot.code}`); } catch { /* старий запис */ }
  gate(s => s.room?.session ? pending(s.room.session.game) : null);
  addEventListener('vite:preloadError', onPreloadError);
  watchHidden();
  if (info.pick) preloadGame(info.pick);
  const idle = (self as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(warmAudio, { timeout: 1500 });
  else setTimeout(warmAudio, 800);

  // release: гість з дверей (invite.ts), since: мить його Enter
  return async (me: Profile, since: number, release?: () => void) => {
    if (!boot.me) set({ me });
    connect();
    const show = () => {
      release?.();
      const root = createRoot(document.getElementById('root')!);
      flushSync(() => root.render(<App />));
    };
    if (release) return arrive(since, show);
    // Знімок уже тут, а модуль ще чекає виконання. Без цього Suspense показує знак попри отримані байти.
    const id = get().room?.session?.game;
    const loading = id && pending(id);
    if (loading) await Promise.race([loading, new Promise<void>(resolve => setTimeout(resolve, CHUNK_WAIT))]);
    show();
  };
}
