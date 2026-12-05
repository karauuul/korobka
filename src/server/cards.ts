// Колода Змовника (spec 6.8, v2 4.6): тека WebP 600×900 у volume, без пересборки образу. Сервер читає її на старті кожної партії,
// тож партія, що вже йде, тримає свій знімок. Прибрати картку: перенести файл з v1/ у off/.
// Поза продом без теки (dev, e2e з тимчасовою DATA_DIR) колоду дають 120 заглушок SVG, згенерованих з номера (spec 6.8).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MIN_DECK, type CardId } from '../games/detective/types.ts';

/** Ім’я файлу картки в теці: 0001.webp. Лише такі файли й віддаються маршрутом /cards/v1/. */
export const CARD_FILE = /^\d{4}\.webp$/;
/** Шлях картки від /cards/: справжня (v1/0001.webp) чи заглушка (dev/001.svg). */
export const CARD_PATH = /^(?:v1\/\d{4}\.webp|dev\/\d{3}\.svg)$/;

/** Тека карток: CARDS_DIR або <DATA_DIR>/cards/v1 (у проді /data/cards/v1). */
export const cardsDir = (dataDir: string) => process.env.CARDS_DIR ?? join(dataDir, 'cards', 'v1');

const DEV = Array.from({ length: MIN_DECK }, (_, i) => `dev/${String(i + 1).padStart(3, '0')}.svg`);

/** Картки колоди за назвою файлу. Немає теки чи замало карток поза продом: заглушки; у проді що є (лобі покаже DECK_SMALL). */
export function listCards(dir: string, prod = process.env.NODE_ENV === 'production'): CardId[] {
  let files: string[] = [];
  try { files = readdirSync(dir).filter((f) => CARD_FILE.test(f)).sort(); } catch { /* теки немає */ }
  if (!prod && files.length < MIN_DECK) return [...DEV];
  return files.map((f) => `v1/${f}`);
}

// Заглушка: номер великим на тлі з чотирьох тонів палітри гри (вино, бурштин, крейда, туш), фігура з номера
const BG = ['#5c1626', '#ffb547', '#ece5d6', '#101114'], FG = ['#ece5d6', '#3d1408', '#5c1626', '#ffb547'];
/** SVG заглушки dev/NNN.svg 600×900. */
export function devCard(n: number): string {
  const k = n % 4, fg = FG[k];
  const shape = [
    `<circle cx="300" cy="380" r="${120 + (n % 5) * 20}" fill="none" stroke="${fg}" stroke-width="24"/>`,
    `<rect x="${170 + (n % 3) * 20}" y="250" width="260" height="260" rx="30" fill="${fg}" transform="rotate(${(n * 17) % 45} 300 380)"/>`,
    `<path d="M300 ${200 + (n % 4) * 15}L480 540H120z" fill="${fg}"/>`,
  ][n % 3];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900"><rect width="600" height="900" fill="${BG[k]}"/>${shape}` +
    `<text x="300" y="760" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="120" fill="${fg}">${n}</text></svg>`;
}
