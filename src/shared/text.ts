// Текстові хелпери: спільні для клієнта і сервера (spec 1.3, 1.8, 3.7, 4.6).

// control (крім пробілів, їх стискаємо нижче), bidi-керування, soft hyphen, zero-width, BOM
const JUNK = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u{AD}\u{61C}\u{180E}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{206F}\u{FEFF}]/gu;
const NBSP = '\u{A0}';

/** NFC, без control/bidi/zero-width/U+00AD, будь-який апостроф стає ’, пробіли стиснуті.
 *  Понад 2 знаки поспіль, що комбінуються (zalgo), відкидаються: й і ї після NFC цілі, наголос це один знак. */
export function cleanText(s: string): string {
  return s.normalize('NFC').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(JUNK, '').replace(/['`\u{2BC}\u{2018}\u{2032}\u{FF07}]/gu, '’').replace(/\s+/gu, ' ').trim();
}

/** Слово словника: cleanText і нижній регістр за українськими правилами. */
export function normalizeWord(s: string): string {
  return cleanText(s).toLocaleLowerCase('uk');
}

/** Нерозривний пробіл після однолітерних слів (і, й, в, у, з, а, о, я), після «№» і між числом та словом («25 слів»). */
export function nb(s: string): string {
  return s.replace(/(?<=^|[\s(«])([ійвузаоя№]) /giu, '$1' + NBSP).replace(/(\d) (?=\p{L})/gu, '$1' + NBSP);
}

/** Код кімнати з поля квитка: з вставленого посилання беремо /r/NNNN, інакше лише цифри, максимум 4 (spec 2.6). */
export function roomCode(s: string): string {
  return (s.match(/\/r\/(\d{4})/)?.[1] ?? s.replace(/\D/g, '')).slice(0, 4);
}

/** Категорія множини для українських чисел: one, few, many, other. */
export const pluralUk = new Intl.PluralRules('uk');
