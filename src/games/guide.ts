// Правила ігор як структуровані дані: по модулю src/games/<id>/guide.ts, вантажаться ліниво за запитом.
import type { GameId } from './meta.ts';

export type GuideTone = 'a' | 'b' | 'n' | 'x' | 'accent';
export type GuideItem = string | { head: string; text: string; tone?: GuideTone };
export type GuideFact = { value: string; label: string; tone?: GuideTone };
export type GuideExampleLine = { tag?: string; text: string; tone?: GuideTone };

export type GuideBlock =
  | { kind: 'p'; text: string }
  | { kind: 'steps'; items: GuideItem[] }
  | { kind: 'list'; items: GuideItem[] }
  | { kind: 'facts'; items: GuideFact[] }
  | { kind: 'example'; label?: string; lines: GuideExampleLine[] };

export type GuideSection = {
  id: string;
  title: string;
  blocks: GuideBlock[];
};

export type GameGuide = {
  lead: string;
  sections: GuideSection[];
  credit: string;
};

const GUIDES = import.meta.glob<{ guide: GameGuide }>('./*/guide.ts');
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
