// Підгонка слова на плитці без вимірювань у рантаймі (spec 4.6, шрифт плитки Onest 600 за 06-codenames).
import onest600 from './onest600.json' with { type: 'json' };
import unbounded600 from './unbounded600.json' with { type: 'json' };

export type Metrics = { upm: number; adv: Record<string, number>; kern: Record<string, number> };

/** Ширина слова на плитці в em: перша літера велика, решта малі, трекінг 0, як у 06-codenames-m.
 *  Додаємо лише додатний кернінг пар, а невідомий символ рахуємо найширшою літерою, тож оцінка не менша за справжню. */
export function wordEm(word: string, m: Metrics = onest600): number {
  const widest = Math.max(...Object.values(m.adv));
  const [first = '', ...rest] = word.toLocaleLowerCase('uk');
  const chars = [first.toLocaleUpperCase('uk'), ...rest];
  let em = 0;
  chars.forEach((ch, i) => (em += ((m.adv[ch] ?? widest) + (m.kern[ch + (chars[i + 1] ?? '')] ?? 0)) / m.upm));
  return em;
}

// Найменший кегль плитки (clamp у codenames.css). Chromium під Linux округлює ширину кожного гліфа до цілого пікселя,
// тож слово може бути ширшим за оцінку до 0.5 px на літеру; у кеглі 11 px це 0.5 / 11 em.
const MIN_TILE_PX = 11;
/** Ширина слова компанії з запасом на округлення гліфів: словник перевірено очима, а свої слова можуть бути будь-якими
 *  (16 «і» поспіль). Цей запас іде і в перевірку, і в maxEm поля, тож кегль на дошку лишається один. */
export function ownEm(word: string): number {
  return wordEm(word) + [...word].length * 0.5 / MIN_TILE_PX;
}

/** Ширина слова великими літерами в em шрифту плитки десктопа (Unbounded 600, макети v6): той самий рахунок, що wordEm,
 *  але всі літери великі. Метрики (українська, латиниця, цифри, пробіл) виміряно з public/fonts/unbounded.v1.woff2 і округлено вгору. */
export function upperEm(word: string, m: Metrics = unbounded600): number {
  const widest = Math.max(...Object.values(m.adv));
  const chars = [...word.toLocaleUpperCase('uk')];
  let em = 0;
  chars.forEach((ch, i) => (em += ((m.adv[ch] ?? widest) + (m.kern[ch + (chars[i + 1] ?? '')] ?? 0)) / m.upm));
  return em;
}

/** Кегль плакатного слова в px (Unbounded 600): щонайбільше max і так, щоб найширший з lines рядків (ділимо по пробілах) вліз у width.
 *  Рахує великими літерами, тож ніку з малими це оцінка згори. */
export function posterPx(text: string, width: number, max: number, lines = 1): number {
  const words = text.trim().split(/\s+/);
  /** Найвужча можлива ширина words[i…] у n рядків, em. */
  const em = (i: number, n: number): number => {
    let best = upperEm(words.slice(i).join(' '));
    if (n > 1) for (let j = i + 1; j < words.length; j++) best = Math.min(best, Math.max(upperEm(words.slice(i, j).join(' ')), em(j, n - 1)));
    return best;
  };
  return Math.floor(Math.min(max, width / (em(0, lines) || 1)));
}
