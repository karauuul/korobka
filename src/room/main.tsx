// Вхід сторінки кімнати /r/:code (spec v2 етап 3): boot, стор, сокет-синглтон, React.
import { createRoot } from 'react-dom/client';
import { unlock } from '../shared/audio.ts';
import type { RoomBoot } from '../shared/protocol.ts';
import { connect, storedLast } from './net.ts';
import { App } from './Room.tsx';
import { init } from './store.ts';

const code = location.pathname.match(/^\/r\/(\d{4})$/)?.[1] ?? '';
const tag = document.getElementById('boot');
// У dev Vite віддає room.html без boot: той самий JSON з GET /api/boot?room=CODE, 404 означає, що кімнати немає
const boot: RoomBoot | null = tag ? JSON.parse(tag.textContent ?? 'null')
  : await fetch(`/api/boot?room=${code}`).then((r) => (r.ok ? r.json() : null), () => null);

if (!boot) location.replace(`/?gone=${code}`);
else {
  // startedAt у годиннику сервера: різниця з boot.now не залежить від того, наскільки годинник телефона відстає
  const game = boot.game && boot.startedAt !== null ? { id: boot.game, since: Date.now() - (boot.now - boot.startedAt) } : null;
  init({ code: boot.code, me: boot.me, present: boot.present, game, landing: false, room: null, offline: false, restarting: false, full: false, limited: false, peek: null, last: storedLast(boot.code), delta: {}, arrived: [] });
  if (boot.me) connect();   // без профілю сокет відкриває крок профілю після POST /api/profile
  addEventListener('pointerdown', () => void unlock(), { once: true });   // Safari дає AudioContext лише з жесту
  addEventListener('vite:preloadError', () => location.reload());          // чанк гри старої збірки зник після деплою
  createRoot(document.getElementById('root')!).render(<App />);
}
