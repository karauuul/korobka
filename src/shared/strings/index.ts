// Увесь текст інтерфейсу (spec 1.8), по модулю на область. Перевіряє scripts/lint-text.ts.
// Нуль пояснювального тексту (рішення 39): лише корисне, решта живе в aria-label.
// S це злиття модулів: ключі мусять бути унікальні між модулями, інакше пізніший мовчки перетре ранній.
import { common } from './common.ts';
import { entry } from './entry.ts';
import { room } from './room.ts';
import { profile } from './profile.ts';
import { codenames } from './codenames.ts';
import { whoami } from './whoami.ts';
import { detective } from './detective.ts';
import { doodle } from './doodle.ts';
import { masks } from './masks.ts';
import { witness } from './witness.ts';
import { battleship } from './battleship.ts';

export const S = { ...common, ...entry, ...room, ...profile, ...codenames, ...detective, ...masks, ...whoami, ...doodle, ...witness, ...battleship } as const;
