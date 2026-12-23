// Лінивий вхід до шторки правил: стартові бандли головної й кімнати не тягнуть ані шторку, ані тексти правил.
import type { GameId } from '../games/meta.ts';

type SheetMod = typeof import('./rules-sheet.ts');
type RulesOpts = import('./rules-sheet.ts').RulesOpts;
const chunk = () => import('./rules-sheet.ts');
let mod: SheetMod | null = null;
let loading: Promise<SheetMod> | null = null;

/** Звичайний клік без модифікаторів: відкриваємо шторку, а Cmd/Ctrl/середня кнопка лишають пряме посилання /rules/<id>. */
export const plainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** Чанк, що не завантажився (обрив, стара збірка після деплою), у цій сторінці вже не з’явиться: CSS Vite вдруге не просить, а WebKit пам’ятає
 *  й невдалий модуль, навіть після перезавантаження (room/games.ts reload). Тож перезапит з cache: 'reload' за адресою з тексту завантажувача
 *  і нова сторінка. Лише з тапу людини й лише коли сервер відповів (404 старої збірки теж відповідь): без мережі сторінка лишається. */
export async function revive(load: () => unknown, go: () => void) {
  const url = String(load).match(/import\(\s*["'`]([^"'`]+)["'`]/)?.[1];
  try {
    const r = await fetch(new URL(url!, import.meta.url), { cache: 'reload', signal: AbortSignal.timeout(8000) });
    await r.text();   // запис у кеші міняє лише дочитана відповідь
    if (r.status < 500) go();
  } catch { /* мережа: наступний тап спробує знову */ }
}
function load() {
  // у кімнаті невдалий CSS скасовано (games.ts onPreloadError), і модуль приходить без стилів: це теж невдача
  let bare = false;
  addEventListener('vite:preloadError', (e) => { if (e.payload.message.includes('rules-sheet')) bare = true; });
  return chunk().then((m) => {
    if (bare) throw new Error('rules-sheet.css');
    m.setRulesTurn(turn);
    return (mod = m);
  });
}

/** opts: з партії view й мій id (розділ «Зараз»), topic: одразу відкрити відповідь (#id). */
export function openRules(id: GameId, from?: HTMLElement | null, onClose?: () => void, opts?: RulesOpts) {
  if (mod) return void mod.openRulesSheet(id, from, onClose, opts);
  loading ??= load();
  void loading.then((m) => m.openRulesSheet(id, from, onClose, opts), () => {
    // головна відкриє шторку за адресою сама; без from це вона й є, і нового переходу немає
    if (from) void revive(chunk, () => { if (location.pathname.startsWith('/r/')) location.reload(); else location.assign(`/rules/${id}`); });
  });
}
/** «Твій хід» поверх відкритих правил; шторка ще не вантажилась: запам’ятовуємо, вона візьме це при першому відкритті. */
let turn = false;
export const rulesTurn = (on: boolean) => { turn = on; mod?.setRulesTurn(on); };

export const rulesOpen = () => !!mod?.isRulesOpen();
