// Гра монтується лінивим чанком за id: src/games/<id>/Game.tsx з default-експортом за контрактом game-props.ts.
// glob, а не import: гілка гри додає файл, і оболонка підхоплює його без змін. Гра без екрана не з’являється у виборі.
import { lazy, type ComponentType } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { Turn } from '../shared/attention.ts';
import type { GameProps } from './game-props.ts';

type GameView = ComponentType<GameProps<any, any>>;
const MODULES = import.meta.glob<{ default: GameView }>('../games/*/Game.tsx');
const LAZY = new Map<GameId, GameView>();

export function gameView(id: GameId): GameView | null {
  const load = MODULES[`../games/${id}/Game.tsx`];
  if (!load) return null;
  if (!LAZY.has(id)) LAZY.set(id, lazy(load));
  return LAZY.get(id)!;
}

/** Ігри, які можна обрати й запустити: є екран. Сервер так само відмовляє в room.pick грі без правил у реєстрі. */
export const PLAYABLE = (Object.keys(GAMES) as GameId[]).filter((id) => `../games/${id}/Game.tsx` in MODULES);

// «Твій хід»: чиста функція з view (src/games/<id>/signal.ts), не екран: оболонка стежить за ходом і тоді, коли гру не показано
const TURNS = import.meta.glob<(v: any) => Turn>('../games/*/signal.ts', { eager: true, import: 'turn' });
export const turnOf = (id: GameId, view: unknown): Turn | null => TURNS[`../games/${id}/signal.ts`]?.(view) ?? null;
