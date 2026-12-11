// Морський бій: стан, дії, view (docs/spec-battleship.md). Клієнт імпортує звідси лише типи й сталі без залежностей сервера.
import type { PlayerId } from '../types.ts';

export const TEAMS = ['a', 'b'] as const;
export type Team = (typeof TEAMS)[number];
export const other = (t: Team): Team => (t === 'a' ? 'b' : 'a');

/** Поле 10 × 10, клітинка це r * 10 + c. */
export const SIZE = 10;
export const CELLS = SIZE * SIZE;
/** Флот: один чотирипалубний, два трипалубні, три двопалубні, чотири однопалубні. */
export const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1] as const;
/** Стовпці підписані літерами без Й і Ї, як у зошиті. */
export const COLS = ['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'З', 'И', 'К'] as const;
export const cellName = (i: number) => `${COLS[i % SIZE]}${Math.floor(i / SIZE) + 1}`;

/** Корабель: клітинки по порядку від носа. */
export type Ship = number[];

export type Shot = { by: PlayerId; team: Team; cell: number; hit: boolean; sunk: Ship | null };
export type LogEvent =
  | { kind: 'shot'; by: PlayerId; team: Team; cell: number; hit: boolean; sunk: Ship | null; auto: number[] }
  | { kind: 'ready'; team: Team }
  | { kind: 'fire' }
  | { kind: 'over'; winner: Team | null };
export type LogEntry = { n: number } & LogEvent;

export type State = {
  phase: 'setup' | 'place' | 'fire' | 'over';
  /** Склад: id → команда; порядок ключів це порядок приходу. */
  teams: Record<PlayerId, Team>;
  /** Флот команди (ТАЄМНЕ до кінця партії для іншої команди й глядачів). */
  fleets: Record<Team, Ship[]>;
  /** Постріли по полю команди: клітинки, куди стріляли (влучання видно з fleets). */
  shots: Record<Team, number[]>;
  /** Клітинки навколо потоплених кораблів, позначені самі. */
  auto: Record<Team, number[]>;
  ready: Record<Team, boolean>;
  turn: Team; first: Team; n: number;
  /** Скільки разів хід переходив (для «твій хід»: влучання хід не міняє). */
  turns: number;
  last: Shot | null;
  over: { winner: Team | null; players: PlayerId[]; teams: Record<PlayerId, Team>; reason: 'sunk' | 'left' | 'ended' } | null;
  log: LogEntry[]; logN: number;
};

export type Code = 'NEED_PLAYERS' | 'NEED_TEAM' | 'NOT_HOST' | 'PHASE' | 'STALE' | 'NOT_YOUR_TURN' | 'NOT_SEATED' | 'SHOT_TWICE' | 'READY' | 'TEAM_FULL';

/** Поле команди у view: ships лише своїй команді й після кінця; решта публічна. */
export type BoardView = {
  ships: Ship[] | null;
  shots: number[];
  hits: number[];
  auto: number[];
  sunk: Ship[];
  /** Скільки кораблів кожного розміру ще на плаву (індекс = палуби). */
  afloat: number[];
  ready: boolean;
};
export type View = {
  phase: State['phase'];
  teams: Record<PlayerId, Team>;
  me: Team | null;
  turn: Team; first: Team; n: number; turns: number;
  boards: Record<Team, BoardView>;
  last: Shot | null;
  over: State['over'];
  log: LogEntry[];
};

export type { Action } from './action.ts';
export type { PlayerId };
