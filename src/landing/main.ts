// ponytail: заглушка лендінгу; кришка, інтро, квитки й швидкий ввід приходять наступним етапом (spec 2).
import { S } from '../shared/strings.uk.ts';

const msg = document.getElementById('msg')!;
if (new URLSearchParams(location.search).has('gone')) {
  msg.textContent = S.gone;
  history.replaceState(null, '', '/');
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-new]')) {
  b.addEventListener('click', async () => {
    if (b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true');
    document.documentElement.classList.add('is-loading');
    try {
      const r = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: b.dataset.new }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        document.documentElement.classList.replace('is-loading', 'is-closed');
        return location.assign(`/r/${(await r.json()).code}`);
      }
      msg.textContent = r.status === 429 ? S.roomsTooMany : r.status === 503 ? S.roomsFull : S.roomFailed;
    } catch {
      msg.textContent = S.roomFailed;
    }
    document.documentElement.classList.remove('is-loading');
    b.removeAttribute('aria-busy');
  });
}
