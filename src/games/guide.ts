// Правила ігор як структуровані дані: по модулю src/games/<id>/guide.ts, вантажаться ліниво за запитом.
import type { GameId } from './meta.ts';

export type GuideTone = 'a' | 'b' | 'n' | 'x' | 'accent';
export type GuideItem = string | { head: string; text: string; tone?: GuideTone };
export type GuideFact = { value: string; label: string; tone?: GuideTone };
export type GuideExampleLine = { tag?: string; text: string; tone?: GuideTone };

/** Плитка прикладу Кодових імен: закрита (з фішкою пропозиції чи без) або відкрита в кольорі ключа. */
export type GuideTile = { w: string; tone?: 'a' | 'b' | 'n' | 'x'; chip?: boolean; note?: string };
/** Картка «Хто я?»: слово видно всім, крім власника (own: сорочка «?»). */
export type GuideCard = { w: string; c: number; own?: boolean; who: string };

export type GuideBlock =
  | { kind: 'p'; text: string }
  | { kind: 'steps'; items: GuideItem[] }
  | { kind: 'list'; items: GuideItem[] }
  | { kind: 'facts'; items: GuideFact[] }
  | { kind: 'example'; label?: string; lines: GuideExampleLine[] }
  // приклади предметами гри (decisions-log 2026-12-06): малює shared/rules-sheet.ts з тих самих стилів, що й гра
  | { kind: 'tiles'; clue?: string; tiles: GuideTile[] }
  | { kind: 'masks'; items: { id: string; name: string; text: string; svg: string }[] }
  | { kind: 'cards'; cards: GuideCard[]; answers?: string[] }
  | { kind: 'phases'; items: { n: string; head: string; text: string }[] };

/** Відповідь довідника: id це адреса (/rules/<гра>#id), tags синоніми для пошуку (не показуються). */
export type GuideFaq = { id: string; q: string; a: string; tags?: string[] };
/** «Зараз» у правилах посеред партії: фаза й моя дія з дозволеного view (без секретів) і до трьох відповідей довідника. */
export type GuideNow = { head: string; text: string; faq: string[] };

export type GuideSection = {
  id: string;
  title: string;
  blocks: GuideBlock[];
};

export type GameGuide = {
  lead: string;
  sections: GuideSection[];
  /** «Знайти відповідь»: запитання людською мовою; topics: id для швидких кнопок під пошуком. */
  faq: GuideFaq[];
  topics: string[];
  credit: string;
  /** Що відбувається зараз і що робити мені: лише з view, який сервер і так дав цьому гравцю. */
  now?: (view: unknown, me: string) => GuideNow | null;
};

const GUIDES = import.meta.glob<{ guide: GameGuide }>('./*/guide.ts');

/** Пошуковий ключ: регістр, ’ ' ʼ і ё/е, ґ/г зведені, щоб «пас», «Пас» і «ПАС» знаходили одне. */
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
const CACHE = new Map<GameId, GameGuide>();

export function hasGuide(id: GameId): boolean {
  return `./${id}/guide.ts` in GUIDES;
}

export async function loadGuide(id: GameId): Promise<GameGuide | null> {
  const cached = CACHE.get(id);
  if (cached) return cached;
  const loader = GUIDES[`./${id}/guide.ts`];
  if (!loader) return null;
  const mod = await loader();
  CACHE.set(id, mod.guide);
  return mod.guide;
}
