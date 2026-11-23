// Підказка Кодових імен (spec 5.3, 5.5, 5.10): нормалізація, формат, збіг і схожість зі словом поля.
// Без node-залежностей: сервер блокує збіг, клієнт показує м’яке попередження тією самою логікою.
import { cleanText } from '../../shared/text.ts';

const LATIN: Record<string, string> = {
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', I: 'І', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х',
  a: 'а', c: 'с', e: 'е', i: 'і', o: 'о', p: 'р', x: 'х', y: 'у',
};
// кожна частина між ’ і дефісом починається з літери чи цифри: знак, що комбінується, сам по собі не слово
const FORMAT = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u;
const graphemes = new Intl.Segmenter('uk', { granularity: 'grapheme' });

/** cleanText, без наголосу U+0301, латинські двійники стають кирилицею, нижній регістр. */
export function normalizeClue(s: string): string {
  return cleanText(s).normalize('NFD').replace(/\u{301}/gu, '').normalize('NFC')
    .replace(/[ABCEHIKMOPTXaceiopxy]/g, (c) => LATIN[c]).toLocaleLowerCase('uk');
}

/** Відмова сервера або null. `unrevealed`: слова невідкритих плиток. */
export function clueError(word: string, unrevealed: string[]): 'CLUE_FORMAT' | 'CLUE_ON_BOARD' | null {
  const w = normalizeClue(word);
  const n = [...graphemes.segment(w)].length;
  if (n < 1 || n > 24 || !FORMAT.test(w)) return 'CLUE_FORMAT';
  return unrevealed.some((u) => normalizeClue(u) === w) ? 'CLUE_ON_BOARD' : null;
}

// Чергування в корені (міст, мосту, мостовий; піч, печі): і, о, е зводимо до одного знака.
const root = (w: string) => w.replace(/[іое]/gu, 'о');

/** М’яке попередження капітанові: перше невідкрите слово зі спільними першими 4 літерами або вкладене одне в одне. */
export function similarOnBoard(word: string, unrevealed: string[]): string | null {
  const c = root(normalizeClue(word));
  if (c.length < 3) return null;
  return unrevealed.find((u) => {
    const r = root(normalizeClue(u));
    return (c.length >= 4 && r.length >= 4 && c.slice(0, 4) === r.slice(0, 4)) || (r.length >= 3 && (c.includes(r) || r.includes(c)));
  }) ?? null;
}
