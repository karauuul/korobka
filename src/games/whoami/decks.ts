// Набори карток «Хто я?» (docs/spec-whoami.md 2.1): лише сервер і тести. Одна картка на рядок, # коментар.
import { readFileSync } from 'node:fs';
import type { Deck } from './types.ts';

const read = (name: string) => readFileSync(new URL(`decks/${name}.uk.txt`, import.meta.url), 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export const DECK: Record<Exclude<Deck, 'own'>, readonly string[]> = {
  world: read('world'),
  ua: read('ua'),
  animals: read('animals'),
  things: read('things'),
};
/** Запас для своїх карток, яких бракує, і для тих, хто прийшов посеред партії з набором own. */
export const MIXED: readonly string[] = [...DECK.world, ...DECK.ua, ...DECK.animals, ...DECK.things];
export const cardsOf = (d: Deck): readonly string[] => (d === 'own' ? MIXED : DECK[d]);
