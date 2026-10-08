// ponytail: заглушка кімнати до етапу 3 (React, сокет, профіль). Зараз код з 4 клавіш і «Посилання».
import { S } from '../shared/strings/index.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

async function load(): Promise<string | null> {
  const tag = document.getElementById('boot');
  if (tag) return (JSON.parse(tag.textContent ?? 'null') as { code?: string } | null)?.code ?? null;
  // Vite у dev віддає room.html без boot, тож питаємо сервер, чи кімната є
  const code = location.pathname.match(/^\/r\/(\d{4})$/)?.[1];
  const r = code ? await fetch(`/api/rooms/${code}`) : null;
  return r?.ok && code ? code : null;
}

const code = await load();
if (!code) {
  location.replace(`/?gone=${location.pathname.match(/\d{4}/)?.[0] ?? ''}`);
} else {
  document.title = S.roomTitle(code);
  $('code').textContent = code;
  [...$('keys').children].forEach((k, i) => { k.textContent = code[i]; });
  const url = `${location.origin}/r/${code}`;
  const icon = $('copy-i');
  let back: ReturnType<typeof setTimeout> | undefined;
  $('copy').addEventListener('click', () => {
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(
      () => {
        // Іконка на 1.2 с стає галочкою; «Скопійовано» чує лише скрінрідер
        icon.className = 'i i-check';
        $('msg').textContent = S.copied;
        clearTimeout(back);
        back = setTimeout(() => { icon.className = 'i i-link'; $('msg').textContent = ''; }, 1200);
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
