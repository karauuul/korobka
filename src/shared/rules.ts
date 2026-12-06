// Лінивий вхід до шторки правил: стартові бандли головної й кімнати не тягнуть ані шторку, ані тексти правил.
import type { GameId } from '../games/meta.ts';

type SheetMod = typeof import('./rules-sheet.ts');
type RulesOpts = import('./rules-sheet.ts').RulesOpts;
let mod: SheetMod | null = null;
let loading: Promise<SheetMod> | null = null;

/** Звичайний клік без модифікаторів: відкриваємо шторку, а Cmd/Ctrl/середня кнопка лишають пряме посилання /rules/<id>. */
export const plainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** opts: з партії view й мій id (розділ «Зараз»), topic: одразу відкрити відповідь (#id). */
export function openRules(id: GameId, from?: HTMLElement | null, onClose?: () => void, opts?: RulesOpts) {
  if (mod) return void mod.openRulesSheet(id, from, onClose, opts);
  loading ??= import('./rules-sheet.ts').then((m) => { m.setRulesTurn(turn); return (mod = m); }, (err) => { loading = null; throw err; });
  void loading.then((m) => m.openRulesSheet(id, from, onClose, opts), () => {});
}
/** «Твій хід» поверх відкритих правил; шторка ще не вантажилась: запам’ятовуємо, вона візьме це при першому відкритті. */
let turn = false;
export const rulesTurn = (on: boolean) => { turn = on; mod?.setRulesTurn(on); };

export const rulesOpen = () => !!mod?.isRulesOpen();
