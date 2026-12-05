// Таємне слово ведучого (spec 6.10): ті самі межі на клієнті й сервері.
import { cleanText, nickLen } from '../../shared/text.ts';
import { WORD_MAX } from './types.ts';

/** Слово після чистки (краї, пробіли, NFC, апостроф ’, без zero-width) або null: порожнє, довше за WORD_MAX графем чи з переносом рядка. */
export function cleanWord(raw: string): string | null {
  if (/[\r\n\u{2028}\u{2029}]/u.test(raw)) return null;
  const w = cleanText(raw);
  return w && nickLen(w) <= WORD_MAX ? w : null;
}
