import type { Browser, BrowserContext, Page } from '@playwright/test';

/** Байт адреси від номера воркера: лічильник IP у файлі свій у кожного воркера, і без нього паралельні тести ділили б ліміти сервера (10 кімнат/хв). */
export const net = Number(process.env.TEST_WORKER_INDEX ?? 0) % 256;

/** afterEach: контексти тесту закриваються. Живі сторінки (сокети, нескінченні анімації) інакше лишаються у воркері до кінця файла,
 *  а у WebKit на macOS кожна ще й малюється через WindowServer: наступні тести воркера гальмують до таймаутів. */
export async function closeContexts({ browser }: { browser: Browser }) {
  await Promise.all(browser.contexts().map((c) => c.close()));
}

// Обрив мережі для e2e. setOffline у WebKit Playwright шле подію offline і рве fetch, але WebSocket пускає: новий сокет кімнати
// з’єднується, і смуги «Немає зв’язку» немає (у Chromium і на справжній мережі він падає). Тому у WebKit сокети кімнати йдуть
// через routeWebSocket: під час обриву живий сокет німіє (повідомлення не ходять, як на мертвій мережі), а новий закривається
// одразу. Chromium лишається на справжньому шляху без маршруту.
type Net = { down: boolean };
const webkit = (ctx: BrowserContext) => ctx.browser()?.browserType().name() === 'webkit';
const NETS = new WeakMap<BrowserContext, Net>();

/** Викликати до першої навігації: маршрут бере лише сокети, відкриті після нього. */
export async function offlineable(ctx: BrowserContext) {
  if (!webkit(ctx)) return;
  const net: Net = { down: false };
  NETS.set(ctx, net);
  await ctx.routeWebSocket(/\/ws\?room=/, (ws) => {
    if (net.down) return void ws.close();
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (!net.down) server.send(m); });
    server.onMessage((m) => { if (!net.down) ws.send(m); });
  });
}

/** setOffline контексту; у WebKit ще й обрив сокетів кімнати (offlineable). */
export async function setOffline(on: BrowserContext | Page, off: boolean) {
  const ctx = 'context' in on ? on.context() : on;
  const net = NETS.get(ctx);
  if (net) net.down = off;
  await ctx.setOffline(off);
}

// Буфер обміну. Chromium: дозволи й справжній readText. WebKit дозволів clipboard-* не знає, а readText без жесту людини відмовляє:
// там справжній writeText (з жестом він вдається), лише з міткою, що запис вдався і з чим.
/** До навігації, з якої копіюватимуть: init script діє з наступного завантаження. */
export async function clipboard(ctx: BrowserContext) {
  if (!webkit(ctx)) return ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ctx.addInitScript(() => {
    const c = navigator.clipboard, write = c?.writeText.bind(c);
    if (write) c.writeText = (t) => write(t).then(() => { (window as { copied?: string }).copied = t; });
  });
}
/** Що сторінка записала в буфер; clear стирає перед дією, щоб читати саме її. */
export const copied = (p: Page, clear = false) => p.evaluate(async ([wk, clear]): Promise<string> => {
  const w = window as { copied?: string };
  if (clear) return wk ? (w.copied = '') : navigator.clipboard.writeText('').then(() => '');
  return wk ? w.copied ?? '' : navigator.clipboard.readText();
}, [webkit(p.context()), clear] as const);

/** Перший візит головної в’їжджає (main.ts: блоки зі зсувом 32 px, затримка до 40 мс на блок). Натиск, що почався посеред в’їзду,
 *  губиться: ціль з’їжджає між mousedown і mouseup, і click браузер віддає їхньому спільному предкові. Під навантаженням Playwright
 *  встигає назвати блок «стабільним» ще в паузі затримки, тож перед першим натиском на головній чекаємо кінця скінченних анімацій сцени. */
export const entered = (p: Page) => p.locator('#stage').evaluate((s) => Promise.all(s.getAnimations({ subtree: true })
  .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))));

/** Обирає гру на клапані коробки; у кімнаті той, хто керує, спершу розгортає клапан. */
export async function openGame(p: Page, g = 'codenames') {
  const { expect } = await import('@playwright/test');
  const tab = p.locator(`.tab[data-g="${g}"]`);
  if (!(await tab.isVisible())) await p.locator('.gall').click();
  await tab.click();
  await expect(p.locator('.hero.is-on')).toHaveAttribute('data-g', g);
}
