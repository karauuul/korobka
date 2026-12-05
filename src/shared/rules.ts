// Лінивий вхід до шторки правил: стартові бандли головної й кімнати не тягнуть ані шторку, ані тексти правил.
import type { GameId } from '../games/meta.ts';

type SheetMod = typeof import('./rules-sheet.ts');
let mod: SheetMod | null = null;
let loading: Promise<SheetMod> | null = null;

/** Звичайний клік без модифікаторів: відкриваємо шторку, а Cmd/Ctrl/середня кнопка лишають пряме посилання /rules/<id>. */
export const plainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function openRules(id: GameId, from?: HTMLElement | null, onClose?: () => void) {
  if (mod) return void mod.openRulesSheet(id, from, onClose);
  loading ??= import('./rules-sheet.ts').then((m) => (mod = m), (err) => { loading = null; throw err; });
  void loading.then((m) => m.openRulesSheet(id, from, onClose), () => {});
}

export const rulesOpen = () => !!mod?.isRulesOpen();
