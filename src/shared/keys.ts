// Одна таблиця гарячих клавіш (spec 4.9). Збіг за e.code, бо на українській розкладці M дає «ь».
// Цифри за e.key: так ловиться і цифровий блок, а Numpad7 без NumLock (key «Home») цифрою не стає.
export const KEYS = { KeyM: 'sound', Escape: 'close', KeyE: 'endTurn' } as const;
export type KeyAction = (typeof KEYS)[keyof typeof KEYS] | 'digit';

/** Дія для клавіші або null. У полях вводу і з модифікаторами нічого не ловимо. */
export function keyAction(e: KeyboardEvent): KeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return null;
  if (/^[0-9]$/.test(e.key)) return 'digit';
  return KEYS[e.code as keyof typeof KEYS] ?? null;
}
