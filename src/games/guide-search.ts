// Пошук у довіднику правил без Vite: його тягнуть і шторка, і юніт-тести.
import type { GuideFaq } from './guide.ts';

export const fold = (s: string) => s.toLocaleLowerCase('uk').replace(/[’'ʼ`]/g, '').replace(/ґ/g, 'г').replace(/\s+/g, ' ').trim();

/** Відповіді за запитом: кожне слово запиту має знайтись у питанні, тегах чи відповіді; спершу збіги в питанні й тегах. */
export function search(faq: GuideFaq[], q: string): GuideFaq[] {
  const words = fold(q).split(' ').filter(Boolean);
  if (!words.length) return faq;
  const scored = faq.map((f) => {
    const head = fold(`${f.q} ${(f.tags ?? []).join(' ')}`), body = fold(f.a);
    let score = 0;
    for (const w of words) {
      if (head.includes(w)) score += 2;
      else if (body.includes(w)) score += 1;
      else return { f, score: -1 };
    }
    return { f, score };
  });
  return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.f);
}
