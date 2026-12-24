// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл.
import { z } from 'zod';
import { CELLS, TEAMS } from './types.ts';

const n = z.number().int().min(0);
export const action = z.union([
  z.object({ type: z.literal('team'), team: z.enum(TEAMS) }),
  z.object({ type: z.literal('mix') }),
  z.object({ type: z.literal('first'), team: z.enum(TEAMS) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('shuffle') }),
  z.object({ type: z.literal('ready'), on: z.boolean() }),
  z.object({ type: z.literal('fire'), n, cell: z.number().int().min(0).max(CELLS - 1) }),
  z.object({ type: z.literal('skip'), turns: n }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
]);
export type Action = z.infer<typeof action>;
