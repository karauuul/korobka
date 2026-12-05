// Звуки столу Змовника: сигнали зі списку в шапці shared/audio.ts (snap перевернуто, wood голос, stamp вердикт, end кінець).
// Поки в audio.ts лише knock (синтез столу ще не злитий), звучить тільки те, що є в SIGNALS: чужий сигнал не грає «твій хід».
import * as audio from '../../shared/audio.ts';

export type Sound = 'snap' | 'wood' | 'stamp' | 'end' | 'whff' | 'thup' | 'tick';

// Reflect.get: бандлер не попереджає про експорт, якого в цій версії audio.ts ще немає
const known = Reflect.get(audio, 'SIGNALS') as readonly string[] | undefined;

export function sound(name: Sound, vol?: number) {
  if (!known?.includes(name)) return;
  (audio.play as (s: string, v?: number) => void)(name, vol);
}
