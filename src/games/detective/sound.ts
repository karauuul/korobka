// Звуки столу Змовника: сигнали зі списку в шапці shared/audio.ts. Чужа картка лягла чи всі перевернулись: snap; своя картка чи
// голос: wood; вердикт: stamp; кінець партії: end. «Твій хід» (knock) стукає оболонка.
import { play, type Signal } from '../../shared/audio.ts';

export const sound = (name: Signal, vol?: number) => play(name, vol);
