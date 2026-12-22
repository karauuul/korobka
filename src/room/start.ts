import { wakeOnGesture } from '../shared/audio.ts';
import { drop, hold } from '../shared/fly.ts';
import { touchFeedback } from '../shared/press.ts';
import { isGame, type GameId } from '../games/meta.ts';
import type { RoomBoot } from '../shared/protocol.ts';
import { isCode } from '../shared/text.ts';
import { S } from '../shared/strings/index.ts';

declare const __BUILD__: string;
touchFeedback();
const root = document.getElementById('root')!;
const wait = root.firstElementChild!;

// Обірваний імпорт тримається в кеші модуля до нової навігації. Профіль уже
// збережений або форму ще не показано. На наступній невдачі лише ручний повтор.
function retry() {
  try {
    if (sessionStorage.getItem('kb_entry') !== __BUILD__) {
      sessionStorage.setItem('kb_entry', __BUILD__);
      return location.reload();
    }
  } catch { /* без сховища тільки кнопка */ }
  root.replaceChildren(wait);
  const box = wait.querySelector('.wait')!;
  box.classList.add('wait--now', 'wait--retry');
  const button = box.appendChild(document.createElement('button'));
  button.className = 'btn btn--secondary btn--icon';
  button.setAttribute('aria-label', S.retry);
  button.appendChild(document.createElement('i')).className = 'i i-retry';
  button.onclick = () => location.reload();
  button.focus();
}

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
  const info = { id: boot.id, code: boot.code, present: boot.present, game, pick: pre };
  const open = () => import('./main.tsx').then(m => m.prepare(info, boot), () => null);
  if (boot.me) {
    hold();
    wakeOnGesture();
    const mount = await open();
    if (mount) await mount(boot.me, 0);
    else retry();
  } else {
    drop();
    const entry = await import('./invite.ts').catch(() => null);
    if (!entry) retry();
    else {
      const release = entry.invite(root, info, async (me, since) => {
        (window as Window & { kbJoin?: (id: string) => void }).kbJoin?.(info.id);
        const mount = await app;
        if (mount) await mount(me, since, release);
        else { release(); retry(); }
      });
      const hints = document.querySelector<HTMLTemplateElement>('#kb-game');
      if (hints) document.head.append(hints.content);
      const app = open();   // поки гість вводить нік
      wakeOnGesture(app);
    }
  }
}
