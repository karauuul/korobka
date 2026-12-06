// Реакції й чат столу (decisions-log 2026-12-05): спільні межі, чистка й тротлінг для сервера й клієнта.
// Обидва ефемерні: реакції не зберігаються ніде, чат лише в пам’яті кімнати (останні CHAT_KEEP), у БД не пише.
import { cleanText } from './text.ts';

/** Швидкий набір реакцій: у мережі йде індекс, тож чужого символу сервер не розішле. */
/** Назви наліпок (малюнки в shared/stickers.ts, той самий порядок; колись тут були емодзі 👍 😂 😮 🔥 👏 😬 🤔 ❤️). */
export const REACTIONS = ['клас', 'регіт', 'ого', 'вогонь', 'браво', 'ой', 'хм', 'любов'] as const;
export const CHAT_MAX = 200;    // графем у повідомленні
export const CHAT_RAW = 1000;   // сирий рядок у конверті: щедро, щоб довге не рвало сокет (BAD_MSG), решту ріже clip
export const CHAT_KEEP = 50;    // історія кімнати для того, хто (пере)підключився
/** Не більше n за ms від однієї людини в кімнаті (усі її вкладки разом). */
export const RATE = { react: { n: 5, ms: 3000 }, say: { n: 5, ms: 5000 }, status: { n: 12, ms: 6000 } } as const;
/** Що людина зараз робить поза грою, біля її фішки (decisions-log 2026-12-06): читає правила чи пише в чат. Ефемерне, не в RoomView. */
export const STATUSES = ['rules', 'typing'] as const;
export type Status = (typeof STATUSES)[number];

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('uk', { granularity: 'grapheme' }) : null;
const split = (s: string) => (graphemes ? [...graphemes.segment(s)].map((x) => x.segment) : [...s]);

/** Чернетка в полі: не довша за CHAT_MAX графем (maxLength рахує UTF-16, і 👍 там важить два). */
export function clipChat(s: string): string {
  if (s.length <= CHAT_MAX) return s;
  const parts = split(s);
  return parts.length <= CHAT_MAX ? s : parts.slice(0, CHAT_MAX).join('');
}

/** Текст повідомлення: cleanText (control, bidi, zero-width, zalgo, пробіли й рядки в один пробіл), далі до CHAT_MAX графем. */
export function cleanChat(s: string): string {
  const t = cleanText(s), parts = split(t);
  return parts.length <= CHAT_MAX ? t : parts.slice(0, CHAT_MAX).join('').trimEnd();
}

/** Ковзне вікно: true і запис, якщо ще можна; false, якщо за останні ms уже було n. */
export function allow(times: number[], now: number, { n, ms }: { n: number; ms: number }): boolean {
  while (times.length && now - times[0] >= ms) times.shift();
  if (times.length >= n) return false;
  times.push(now);
  return true;
}
