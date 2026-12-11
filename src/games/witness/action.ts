// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл.
import { z } from 'zod';
import { CATS, COLORS, MODES } from './types.ts';

const n = z.number().int().min(0);
export const action = z.union([
  z.object({ type: z.literal('mode'), mode: z.enum(MODES) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('ask'), turns: n, to: z.string().max(64), color: z.enum(COLORS), cat: z.enum(CATS).nullable() }),
  z.object({ type: z.literal('accuse'), turns: n, cards: z.array(z.string().max(16)).length(3) }),
  z.object({ type: z.literal('skip'), turns: n }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
]);
export type Action = z.infer<typeof action>;
