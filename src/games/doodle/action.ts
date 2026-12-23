// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл (types.ts тягнуть і гра, і правила на головній).
import { z } from 'zod';
import { INK_MAX } from './ink.ts';

const n = z.number().int().min(0);
export const action = z.union([
  z.object({ type: z.literal('pace'), time: z.union([z.literal(60), z.literal(90), z.literal(120)]) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('submit'), turn: n, v: z.string().max(INK_MAX), open: z.literal(true).optional() }),   // open: чернетка, ще не «Готово»
  z.object({ type: z.literal('edit'), turn: n }),
  z.object({ type: z.literal('time'), turn: n }),
  z.object({ type: z.literal('go'), turn: n }),
  z.object({ type: z.literal('next'), turn: n }),
  z.object({ type: z.literal('heart'), c: n, n }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
]);
export type Action = z.infer<typeof action>;
