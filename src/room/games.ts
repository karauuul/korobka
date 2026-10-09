// Гра монтується лінивим чанком за id: src/games/<id>/Game.tsx з default-експортом за контрактом game-props.ts.
// glob, а не import: гілка гри додає файл, і оболонка підхоплює його без змін. Гра без екрана не з’являється у виборі.
import { lazy, type ComponentType } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { Turn } from '../shared/attention.ts';
import type { GameProps } from './game-props.ts';

type GameView = ComponentType<GameProps<any, any>>;
const MODULES = import.meta.glob<{ default: GameView }>('../games/*/Game.tsx');
const LAZY = new Map<GameId, GameView>(), LOADS = new Map<GameId, Promise<{ default: GameView }>>();

const NEED = new Set<GameId>();

// Vite після скасованого vite:preloadError віддає undefined замість модуля: це теж невдача. Невдача не лишається в LOADS
function load(id: GameId) {
  const f = MODULES[`../games/${id}/Game.tsx`]!;
  if (!LOADS.has(id)) LOADS.set(id, f().then((m) => m ?? Promise.reject(new Error(id))).catch((e) => { LOADS.delete(id); throw e; }));
  return LOADS.get(id)!;
}

/** Прогрів чанка: коли «Грати» вже можна натиснути чи сесія вже йде, гра після тапу не чекає мережі. */
export function preloadGame(id: GameId) {
  if (`../games/${id}/Game.tsx` in MODULES) load(id).catch(() => {});
}

/** Чанк потрібен екрану, а не лише прогріву: тоді невдача завантаження перезавантажує сторінку (main.tsx). */
export const chunkNeeded = () => NEED.size > 0;

export function gameView(id: GameId): GameView | null {
  if (!(`../games/${id}/Game.tsx` in MODULES)) return null;
  if (!LAZY.has(id)) LAZY.set(id, lazy(() => { NEED.add(id); return load(id).finally(() => NEED.delete(id)); }));
  return LAZY.get(id)!;
}

// Тап «Грати»: очікування вже почалось, тож знак чанка гри з’являється без затримки 300 мс
let tap = -Infinity;
export const tapPlay = () => { tap = performance.now(); };
export const sinceTap = () => performance.now() - tap;

/** Ігри, які можна обрати й запустити: є екран. Сервер так само відмовляє в room.pick грі без правил у реєстрі. */
export const PLAYABLE = (Object.keys(GAMES) as GameId[]).filter((id) => `../games/${id}/Game.tsx` in MODULES);

// «Твій хід»: чиста функція з view (src/games/<id>/signal.ts), не екран: оболонка стежить за ходом і тоді, коли гру не показано
const TURNS = import.meta.glob<(v: any) => Turn>('../games/*/signal.ts', { eager: true, import: 'turn' });
export const turnOf = (id: GameId, view: unknown): Turn | null => TURNS[`../games/${id}/signal.ts`]?.(view) ?? null;
