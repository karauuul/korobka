// GET /privacy: що сайт знає про людину. Її вимагає Google для входу (docs/deploy.md), посилання на неї в профілі на головній.
// Самодостатня сторінка без скриптів. Міняється те, що зберігаємо (db.ts, auth.ts, журнал nginx), міняється й вона.
import { CHAT_KEEP } from '../shared/chat.ts';
import { S } from '../shared/strings/index.ts';

const ISSUES = 'https://github.com/karauuul/korobka/issues';
const PARTS: [string, string[]][] = [
  ['Гість', ['Нік і фішка, які людина обрала сама.', 'Випадковий номер у cookie <code>sid</code>: за ним сайт упізнає браузер. Діє 400 днів.', 'У самому браузері: нік, фішка, звук і нотатки до гри.']],
  ['Вхід через Google', ['Лише номер акаунта, який Google дає цьому сайту. Пошту, ім’я, фото й контакти сайт не просить і не отримує.', 'До акаунта прив’язані нік, фішка, друзі й результати партій.']],
  ['Кімнати й партії', ['Кімната зникає через дві години після того, як вийшов останній.', `Чат живе лише в пам’яті сервера, останні ${CHAT_KEEP} повідомлень.`, 'Результати партій лишаються: з них складається рейтинг. Разом з ними лишається запис ходів, з підказками Кодових імен і відкритими картками «Хто я?».', 'Копії всієї бази за останні 7 днів.']],
  ['Журнал сервера', ['IP-адреса, час, сторінка й браузер. Стирається через 14 днів.']],
  ['Чого немає', ['Реклами, аналітики й чужих скриптів. Дані нікому не передаються.']],
  ['Видалити дані', [`Попросити можна на <a href="${ISSUES}">GitHub</a>: досить ніка й дня останньої партії.`]],
];

export const PRIVACY = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#141a55"><title>коробка · ${S.privacy}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>
@font-face{font-family:U;src:url(/fonts/unbounded.v1.woff2);font-weight:200 900;font-display:swap}@font-face{font-family:O;src:url(/fonts/onest.v1.woff2);font-weight:100 900;font-display:swap}
*{box-sizing:border-box}body{margin:0;padding:clamp(16px,4vw,48px);background:#141a55;color:#241a2e;font:500 17px/1.5 O,sans-serif}
main{max-width:720px;margin:0 auto;padding:clamp(20px,5vw,48px);background:#fcecd0;border-radius:20px;border-bottom:10px solid #b0763c}
.logo{display:flex;align-items:center;min-height:44px;gap:10px;max-width:720px;margin:0 auto 16px;color:#fff6e0;font:600 24px/1 U,sans-serif;text-decoration:none}.logo img{width:36px;height:36px}
h1{margin:0;font:700 clamp(28px,7vw,44px)/1.1 U,sans-serif;letter-spacing:-.03em}h2{margin:32px 0 8px;font:600 19px/1.2 U,sans-serif;letter-spacing:-.02em}
ul{margin:0;padding-left:20px}li+li{margin-top:6px}main a{color:#2338b0;text-underline-offset:3px}code{font:inherit;font-weight:700}time{display:block;margin-top:32px;font-size:15px;color:#6b5140}
a:focus-visible{outline:3px solid currentColor;outline-offset:3px}
</style></head><body><a class="logo" href="/" aria-label="${S.homeAria}"><img src="/favicon.svg" alt="">коробка</a><main><h1>${S.privacy}</h1>${
  PARTS.map(([h, xs]) => `<h2>${h}</h2><ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul>`).join('')}<time datetime="2026-12-23">23 грудня 2026</time></main></body></html>`;
