// Картка гравця як плакат: на скільки рядків ламається слово і як стають картки під сценою. Чисті функції без DOM.
import { upperEm } from '../../shared/fit.ts';

const LONG = 16;   // довше слово (лише своє, до 32 знаків) ділиться порівну, інакше воно не влізло б на вузьку картку читабельним
const chop = (t: string) => { const c = [...t], k = Math.ceil(c.length / 12); return c.length <= LONG ? [t] : Array.from({ length: k }, (_, i) => c.slice(Math.round(i * c.length / k), Math.round((i + 1) * c.length / k)).join('')); };

/** Рядки слова великими: переноси лише на пробілах і після дефіса, до трьох, найбільшим кеглем у рамку 2,2:1. Ті самі в ряду й на сцені,
 *  тож слово росте, не переламуючись. Пробіл лишається в кінці рядка: скрінрідер читає слова окремо. em: найширший рядок; one: усе слово одним рядком (на низькій сцені так більше). */
export function lines(word: string): { rows: string[]; em: number; one: number } {
  const ts = word.toLocaleUpperCase('uk').split(/(?<= )|(?<=-)/).flatMap(chop);
  const em = (xs: string[]) => Math.max(...xs.map((x) => upperEm(x.trimEnd())), 1.6);
  let best: string[] = [ts.join('')], size = 0;
  const go = (i: number, rows: string[]) => {
    if (i === ts.length) {
      const s = Math.min(2.2 / em(rows), 1 / rows.length);
      if (s > size * 1.04) [best, size] = [rows, s];
      return;
    }
    for (let j = ts.length; j > i; j--) if (rows.length < 3) go(j, [...rows, ts.slice(i, j).join('')]);
  };
  go(0, []);
  return { rows: best, em: em(best), one: em([ts.join('')]) };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** Картки під сценою: n карток у rows рядів порівну, верхні повніші; wide: перша (моя) на два місця. cols: колонки сітки, span: ширина кожної. */
export function deal(n: number, rows: number, wide: boolean): { cols: number; span: number[] } {
  const slots = n + (wide ? 1 : 0), r = Math.max(1, Math.min(rows, n));
  const size = Array.from({ length: r }, (_, i) => Math.floor(slots / r) + (i < slots % r ? 1 : 0));
  const cols = size.reduce((a, b) => (a * b) / gcd(a, b), 1);
  const span = size.flatMap((k) => Array<number>(k).fill(cols / k));
  if (wide) span.splice(0, 2, span[0] + (span[1] ?? 0));
  return { cols, span };
}
