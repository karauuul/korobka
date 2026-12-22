/** Стилі сторінки на місці. WebKit виконує модуль, не чекаючи <link rel=stylesheet>, і все, що скрипт міряє, виходить без CSS:
 *  на iPhone головна рахувала коробку для сторінки на три екрани. Chromium і Firefox чекають самі, там це нічого не коштує.
 *  load сторінки підстраховує стиль, що впав ще до цього виклику: без нього чекали б вічно. */
export const styled = () => Promise.race([
  new Promise<void>((ok) => { if (document.readyState === 'complete') ok(); else addEventListener('load', () => ok(), { once: true }); }),
  Promise.all([...document.querySelectorAll<HTMLLinkElement>('head link[rel=stylesheet]')].map((l) => l.sheet ?? new Promise<void>((ok) => { l.addEventListener('load', () => ok()); l.addEventListener('error', () => ok()); }))),
]);
