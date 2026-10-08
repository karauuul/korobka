// ponytail: оболонка кімнати до етапу 4 (React, сокет, місце за столом). Зараз лише код, гра й копіювання посилання.
import { GAMES, type GameId } from '../games/meta.ts';
import { S, no } from '../shared/strings.uk.ts';
import { quietPageTransitions } from '../shared/flip.ts';
quietPageTransitions();

type Boot = { code: string; game: GameId };
const $ = (id: string) => document.getElementById(id)!;

async function load(): Promise<Boot | null> {
  const tag = document.getElementById('boot');
  if (tag) return JSON.parse(tag.textContent ?? 'null');
  // Vite у dev віддає room.html без boot, тож питаємо сервер так само, як квиток на головній
  const code = location.pathname.match(/^\/r\/(\d{4})$/)?.[1];
  const r = code ? await fetch(`/api/rooms/${code}`) : null;
  return r?.ok && code ? { code, game: (await r.json()).game } : null;
}

const boot = await load();
if (!boot) {
  location.replace(`/?gone=${location.pathname.match(/\d{4}/)?.[0] ?? ''}`);
} else {
  const g = GAMES[boot.game];
  const url = `${location.origin}/r/${boot.code}`;
  document.documentElement.dataset.game = boot.game;
  document.title = S.roomTitle(boot.code);
  $('code').textContent = boot.code;
  $('game').textContent = `${no(g.no)} · ${g.title}`;
  $('copy').addEventListener('click', () => {
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(
      () => { $('msg').textContent = S.copied; },
      () => { $('msg').textContent = S.copyFailed(url); },
    );
  });
}
