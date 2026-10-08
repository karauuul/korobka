// ponytail: оболонка кімнати до етапу 4 (React, сокет, місце за столом). Зараз той самий стіл: коробка гри, квиток з кодом, копіювання.
import { GAMES, type GameId } from '../games/meta.ts';
import { S } from '../shared/strings/index.ts';
import { quietPageTransitions } from '../shared/flip.ts';
import { lamp } from '../shared/lamp.ts';
quietPageTransitions();

type Boot = { code: string; game: GameId };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

async function load(): Promise<Boot | null> {
  const tag = document.getElementById('boot');
  if (tag) return JSON.parse(tag.textContent ?? 'null');
  // Vite у dev віддає room.html без boot і без серверної підстановки, тож питаємо сервер і малюємо самі
  const code = location.pathname.match(/^\/r\/(\d{4})$/)?.[1];
  const r = code ? await fetch(`/api/rooms/${code}`) : null;
  if (!r?.ok || !code) return null;
  const game: GameId = (await r.json()).game;
  document.documentElement.dataset.game = game;
  $('game-name').textContent = GAMES[game].title;
  $('code').textContent = code;
  document.title = S.roomTitle(code);
  return { code, game };
}

const boot = await load();
if (!boot) {
  location.replace(`/?gone=${location.pathname.match(/\d{4}/)?.[0] ?? ''}`);
} else {
  lamp($('table'));
  const url = `${location.origin}/r/${boot.code}`;
  const copy = $('copy'), icon = copy.querySelector('use')!;
  let back: ReturnType<typeof setTimeout> | undefined;
  copy.addEventListener('click', () => {
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(
      () => {
        // Фішка на 1.2 с показує галочку; «Скопійовано» чує лише скрінрідер
        icon.setAttribute('href', '/icons.v2.svg#check');
        $('msg').textContent = S.copied;
        clearTimeout(back);
        back = setTimeout(() => { icon.setAttribute('href', '/icons.v2.svg#copy'); $('msg').textContent = ''; }, 1200);
      },
      () => {
        const input = $<HTMLInputElement>('url');
        $('fail-text').textContent = S.copyFailed;
        input.value = url;
        $('fail').hidden = false;
        input.focus();
        input.select();
      },
    );
  });
}
