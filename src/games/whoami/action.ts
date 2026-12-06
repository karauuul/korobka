// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл (types.ts тягнуть і гра, і правила на головній).
import { z } from 'zod';
import { DECKS, ANSWERS } from './types.ts';

const q = z.number().int().min(0);
export const action = z.union([
  z.object({ type: z.literal('deck'), deck: z.enum(DECKS) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('write'), word: z.string().max(100) }),
  z.object({ type: z.literal('go') }),
  z.object({ type: z.literal('vote'), q, answer: z.enum(ANSWERS) }),
  z.object({ type: z.literal('next'), q }),
  z.object({ type: z.literal('giveUp'), q }),
  z.object({ type: z.literal('skip'), turn: q }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
]);
export type Action = z.infer<typeof action>;
