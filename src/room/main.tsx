// Вхід сторінки кімнати /r/:code (spec v2 етап 3): boot, стор, сокет-синглтон, React.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { wakeOnGesture, warmAudio } from '../shared/audio.ts';
import { drop, hold } from '../shared/fly.ts';
import { watchHidden } from '../shared/hidden.ts';
import { isGame, type GameId } from '../games/meta.ts';
import type { RoomBoot } from '../shared/protocol.ts';
import { onPreloadError, pending, preloadGame } from './games.ts';
import { connect } from './net.ts';
import { isCode } from '../shared/text.ts';
import { App } from './Room.tsx';
import { CHUNK_WAIT, gate, get, init } from './store.ts';

const id = location.pathname.match(/^\/r\/([A-Za-z0-9]{4,24})$/)?.[1] ?? '';
const tag = document.getElementById('boot');
// У dev Vite віддає room.html без boot: той самий JSON з GET /api/boot?room=<id>, 404 означає, що кімнати немає
const boot: RoomBoot | null = tag ? JSON.parse(tag.textContent ?? 'null')
  : await fetch(`/api/boot?room=${id}`).then((r) => (r.ok ? r.json() : null), () => null);

if (!boot) location.replace(`/?gone=${isCode(id) ? id : ''}`);
else {
  // startedAt у годиннику сервера: різниця з boot.now не залежить від того, наскільки годинник телефона відстає
  const game = boot.game && boot.startedAt !== null ? { id: boot.game, since: Date.now() - (boot.now - boot.startedAt) } : null;
  const pick = tag?.dataset.pick;
  const pre: GameId | null = boot.game ?? (pick && isGame(pick) ? pick : null);
  init({ id: boot.id, code: boot.code, me: boot.me, present: boot.present, game, pick: pre, landing: false, room: null, offline: false, restarting: false, back: false, full: false, limited: false, peek: null, arrived: [], skew: Date.now() - boot.now });
  try { localStorage.removeItem(`kb_last_${boot.code}`); } catch { /* «Остання гра» тепер з сервера: прибираємо старий запис */ }
  // екран гри, чий чанк ще в дорозі, перехід чекає (store.ts)
  gate((s) => (s.room?.session ? pending(s.room.session.game) : null));
  if (boot.me) {
    if (pre) preloadGame(pre);   // чанк обраної гри паралельно з сокетом, і в підготовці теж
    connect();   // без профілю сокет відкриває крок профілю після POST /api/profile
    hold();      // щойно з плити гри головної: плита стоїть на місці, поки дошка не вилетить з неї (shared/fly.ts)
  } else {
    drop();
  }
  // Safari дає AudioContext лише з жесту. Гість може ввійти самою клавіатурою (автофокус ніка, Enter), тож і keydown (audio.ts);
  // сам контекст створюємо наперед у простої, жест лише робить resume()
  wakeOnGesture();
  addEventListener('vite:preloadError', onPreloadError);
  watchHidden();
  // Знімок уже тут, а завантажений модуль ще чекає виконання. Без цього lazy монтує
  // Suspense і лишає знак на екрані навіть тоді, коли всі байти вже приїхали.
  const gameId = get().room?.session?.game;
  const loading = gameId && pending(gameId);
  if (loading) await Promise.race([loading, new Promise<void>(resolve => setTimeout(resolve, CHUNK_WAIT))]);
  // Синхронно: перший кадр (і знімок переходу між сторінками) уже з кроком профілю, а не з порожньою шапкою
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<App />));
  // Гість на кроці профілю: спершу відмалювали форму, потім тихо гріємо чанк гри, поки людина вводить нік
  if (!boot.me && pre) setTimeout(() => preloadGame(pre), 50);
  // AudioContext створюємо в простої, коли екран уже інтерактивний
  const idle = (self as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(warmAudio, { timeout: 1500 });
  else setTimeout(warmAudio, 800);
}
