// Схема дій лише для сервера: zod не має потрапляти в клієнтський бандл (types.ts тягнуть і гра, і правила на головній).
import { z } from 'zod';

const turn = z.number().int().min(0);
const player = z.string().min(1).max(64);
const card = z.string().min(1).max(40);

export const action = z.union([
  z.object({ type: z.literal('seat'), on: z.boolean() }),
  z.object({ type: z.literal('shuffleSeats') }),
  z.object({ type: z.literal('length'), value: z.enum(['standard', 'short']) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('chooseWord'), card, word: z.string().max(200) }),
  z.object({ type: z.literal('playCard'), card, turn }),
  z.object({ type: z.literal('speak'), index: z.number().int().min(0).max(8) }),
  z.object({ type: z.literal('toVote') }),
  z.object({ type: z.literal('vote'), target: player, turn }),
  // turn: хід, на який дивився той, хто керує; дія, що встигла раніше (карта, останній голос), робить пропуск застарілим, а не
  // пропуском наступного. Без turn (стара вкладка до перезавантаження) як раніше
  z.object({ type: z.literal('skip'), turn: turn.optional() }),
  z.object({ type: z.literal('voidRound'), turn: turn.optional() }),
  z.object({ type: z.literal('endGame') }),
  z.object({ type: z.literal('rematch') }),
  z.object({ type: z.literal('toSetup') }),
]);
export type Action = z.infer<typeof action>;
