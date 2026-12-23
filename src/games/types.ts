// Контракт гри (spec v1 3.3 з дельтами v2 4.6). Логіка лише в rules.ts кожної гри, рушій у server/rooms.ts.
import type { z } from 'zod';
import type { GameId } from './meta.ts';

export type PlayerId = string;
export class GameError extends Error {}            // message = код для UI, напр. 'NOT_YOUR_TURN', 'STALE'
/** Підсумок партії для matches і історії вечора: лише те, що публічне після over. team, reason і рахунок мають командні ігри. */
export type Outcome = {
  players: PlayerId[]; winners: PlayerId[];
  /** Гра з місцями (майбутні жанри, council fable 5.2): місця від першого, нічия ділить місце. Без поля місця дає winners. */
  placements?: PlayerId[][];
  team?: 'a' | 'b' | null; reason?: string; found?: Record<'a' | 'b', number>; total?: Record<'a' | 'b', number>;
};
// пам’ять кімнати; captained: хто вже підказував за вечір (записи до його появи без поля).
// usedWords, usedIdeas і captained скидає новий вечір, words (слова компанії для Кодових імен) живуть, доки є кімната
// kicked: прибрані до нового вечора (рушій кімнати, не гра): рестарт не пускає їх назад
export type Memory = { usedWords: string[]; usedIdeas?: string[]; seenCards: string[]; captained?: PlayerId[]; words?: string[]; kicked?: PlayerId[] };
export type Ctx = {
  now: number; rng: () => number; hostId: PlayerId;
  members: { id: PlayerId; name: string; online: boolean; wins: number }[];   // wins: перемоги в кімнаті
  memory: Memory;                                   // клонується разом зі станом, відкат безкоштовний
};

export interface GameDef<S, A, V> {
  id: GameId;
  action: z.ZodType<A>;                             // межа довіри: сирий JSON -> A або відмова
  init(members: PlayerId[], ctx: Ctx): S;           // members = онлайн на запуску за joinedAt; стан у 'setup', уже розсаджений
  act(s: S, by: PlayerId, a: A, ctx: Ctx): void;    // мутує КЛОН; throw GameError = відмова
  // Єдиний шлях від стану до мережі. Для спільних полів можна взяти публічну проєкцію глядача цього ж кадру.
  view(s: S, viewer: PlayerId | null, spectator?: () => V): V;
  join?(s: S, p: PlayerId, ctx: Ctx): void;         // новий учасник кімнати під час сесії
  leave?(s: S, p: PlayerId, ctx: Ctx): void;        // room.leave або room.kick
  /** p випав зі зв’язку (останній сокет закрито, grace минув), але лишився учасником: правила, що чекають на тих, хто на зв’язку
   *  (поріг голосу, «написали всі»), рахують наново без чиєїсь дії. ctx.members[p].online уже false. */
  away?(s: S, p: PlayerId, ctx: Ctx): void;
  result?(s: S): Outcome | null;                    // не null лише в 'over'; rematch знову дає null
  playing?(s: S): boolean;                          // партія йде (не лобі й не підсумки): перехід у true = старт партії (matchStartedAt)
  restore?(s: S, memory: Memory): void;           // сесія піднялась з БД: дотягнути пам’ять вечора зі станом старішого формату
}
