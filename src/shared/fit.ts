// Підгонка слова на плитці без вимірювань у рантаймі (spec 4.6, шрифт плитки Onest 600 за 06-codenames).
import onest600 from './onest600.json' with { type: 'json' };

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
