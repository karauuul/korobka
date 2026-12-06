// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл (types.ts тягнуть і гра, і правила на головній).
import { z } from 'zod';
import { MASKS } from './types.ts';

const turn = z.number().int().min(0);
const player = z.string().min(1).max(64);
const mask = z.enum(MASKS);

export const action = z.union([
  z.object({ type: z.literal('seat'), sit: z.boolean() }),
  z.object({ type: z.literal('place'), player, sit: z.boolean() }),
  z.object({ type: z.literal('clock'), start: z.union([z.literal(20), z.literal(22)]) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('flip'), turn }),
  z.object({ type: z.literal('peek'), turn }),
  z.object({ type: z.literal('under'), turn, target: player }),
  // вибір під столом однакової довжини: 0 або 1
  z.object({ type: z.literal('swap'), turn, did: z.union([z.literal(0), z.literal(1)]) }),
  z.object({ type: z.literal('claim'), turn, mask }),
  z.object({ type: z.literal('answer'), turn, contest: z.boolean() }),
  z.object({ type: z.literal('close'), turn }),
  z.object({ type: z.literal('power'), turn, target: player.nullable(), guess: mask.nullable() }),
  z.object({ type: z.literal('skip'), turn }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
]);
export type Action = z.infer<typeof action>;
