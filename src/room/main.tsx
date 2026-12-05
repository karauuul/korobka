// Вхід сторінки кімнати /r/:code (spec v2 етап 3): boot, стор, сокет-синглтон, React.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { unlock, unlocked } from '../shared/audio.ts';
import { drop, hold } from '../shared/fly.ts';
import { watchHidden } from '../shared/hidden.ts';
import type { RoomBoot } from '../shared/protocol.ts';
import { onPreloadError, pending, preloadGame } from './games.ts';
import { connect } from './net.ts';
import { isCode } from '../shared/text.ts';
import { App } from './Room.tsx';
import { gate, init } from './store.ts';

const id = location.pathname.match(/^\/r\/([A-Za-z0-9]{4,24})$/)?.[1] ?? '';
const tag = document.getElementById('boot');
// У dev Vite віддає room.html без boot: той самий JSON з GET /api/boot?room=<id>, 404 означає, що кімнати немає
const boot: RoomBoot | null = tag ? JSON.parse(tag.textContent ?? 'null')
  : await fetch(`/api/boot?room=${id}`).then((r) => (r.ok ? r.json() : null), () => null);

if (!boot) location.replace(`/?gone=${isCode(id) ? id : ''}`);
else {
  // startedAt у годиннику сервера: різниця з boot.now не залежить від того, наскільки годинник телефона відстає
  const game = boot.game && boot.startedAt !== null ? { id: boot.game, since: Date.now() - (boot.now - boot.startedAt) } : null;
  init({ id: boot.id, code: boot.code, me: boot.me, present: boot.present, game, landing: false, room: null, offline: false, restarting: false, back: false, full: false, limited: false, peek: null, arrived: [], skew: Date.now() - boot.now });
  try { localStorage.removeItem(`kb_last_${boot.code}`); } catch { /* «Остання гра» тепер з сервера: прибираємо старий запис */ }
  // екран гри, чий чанк ще в дорозі, перехід чекає (store.ts)
  gate((s) => (s.room?.session ? pending(s.room.session.game) : null));
  if (boot.game) preloadGame(boot.game);   // сесія вже йде: чанк гри паралельно з сокетом, а не після першого знімка
  if (boot.me) connect();   // без профілю сокет відкриває крок профілю після POST /api/profile
  if (boot.me) hold(); else drop();   // щойно з плити гри головної: плита стоїть на місці, поки дошка не вилетить з неї (shared/fly.ts)
  // Safari дає AudioContext лише з жесту. Гість може ввійти самою клавіатурою (автофокус ніка, Enter), тож і keydown;
  // capture і синхронно, ще до await POST профілю. Слухаємо, доки контекст не запрацює: перший жест міг не розблокувати
  const wake = (e: Event) => {
    if (e.isTrusted) void unlock().then(() => { if (unlocked()) for (const t of ['pointerdown', 'keydown']) removeEventListener(t, wake, true); });
  };
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, wake, true);
  addEventListener('vite:preloadError', onPreloadError);
  watchHidden();
  // Синхронно: перший кадр (і знімок переходу між сторінками) уже з кроком профілю, а не з порожньою шапкою
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<App />));
}
