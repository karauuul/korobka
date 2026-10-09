// Вхід сторінки кімнати /r/:code (spec v2 етап 3): boot, стор, сокет-синглтон, React.
import { createRoot } from 'react-dom/client';
import { unlock, unlocked } from '../shared/audio.ts';
import type { RoomBoot } from '../shared/protocol.ts';
import { chunkNeeded, preloadGame } from './games.ts';
import { connect } from './net.ts';
import { App } from './Room.tsx';
import { init } from './store.ts';

declare const __BUILD__: string;

const code = location.pathname.match(/^\/r\/(\d{4})$/)?.[1] ?? '';
const tag = document.getElementById('boot');
// У dev Vite віддає room.html без boot: той самий JSON з GET /api/boot?room=CODE, 404 означає, що кімнати немає
const boot: RoomBoot | null = tag ? JSON.parse(tag.textContent ?? 'null')
  : await fetch(`/api/boot?room=${code}`).then((r) => (r.ok ? r.json() : null), () => null);

if (!boot) location.replace(`/?gone=${code}`);
else {
  // startedAt у годиннику сервера: різниця з boot.now не залежить від того, наскільки годинник телефона відстає
  const game = boot.game && boot.startedAt !== null ? { id: boot.game, since: Date.now() - (boot.now - boot.startedAt) } : null;
  init({ code: boot.code, me: boot.me, present: boot.present, game, landing: false, room: null, offline: false, restarting: false, full: false, limited: false, peek: null, arrived: [] });
  try { localStorage.removeItem(`kb_last_${boot.code}`); } catch { /* «Остання гра» тепер з сервера: прибираємо старий запис */ }
  if (boot.game) preloadGame(boot.game);   // сесія вже йде: чанк гри паралельно з сокетом, а не після першого знімка
  if (boot.me) connect();   // без профілю сокет відкриває крок профілю після POST /api/profile
  // Safari дає AudioContext лише з жесту. Гість може ввійти самою клавіатурою (автофокус ніка, Enter), тож і keydown;
  // capture і синхронно, ще до await POST профілю. Слухаємо, доки контекст не запрацює: перший жест міг не розблокувати
  const wake = (e: Event) => {
    if (e.isTrusted) void unlock().then(() => { if (unlocked()) for (const t of ['pointerdown', 'keydown']) removeEventListener(t, wake, true); });
  };
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, wake, true);
  // чанк гри старої збірки зник після деплою: перезавантаження, але лише коли чанк потрібен екрану і раз на збірку;
  // невдалий прогрів мовчить, і чанк вантажиться знову, коли знадобиться
  addEventListener('vite:preloadError', (e) => {
    if (!chunkNeeded()) return e.preventDefault();
    try {
      if (sessionStorage.getItem('kb_reload') === __BUILD__) return;
      sessionStorage.setItem('kb_reload', __BUILD__);
    } catch { return; }
    location.reload();
  });
  createRoot(document.getElementById('root')!).render(<App />);
}
