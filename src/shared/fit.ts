// Підгонка слова на плитці без вимірювань у рантаймі (spec 4.6).
import yanone700 from './yanone700.json' with { type: 'json' };

export type Metrics = { upm: number; adv: Record<string, number> };

const TRACK = 0.01; // --track-tile з tokens.css

/** Ширина слова капсом у em: advance-ширини великих літер / upm + трекінг на кожну літеру.
 *  Невідомий символ рахується як найширша літера, тож оцінка безпечна. */
export function wordEm(word: string, m: Metrics = yanone700): number {
  const widest = Math.max(...Object.values(m.adv));
  let em = 0;
  for (const ch of word.toLocaleUpperCase('uk')) em += (m.adv[ch] ?? widest) / m.upm + TRACK;
  return em;
}
