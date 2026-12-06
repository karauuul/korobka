// Звуки столу Змовника: сигнали зі списку в шапці shared/audio.ts. Усі картки перевернулись: snap; вердикт: stamp; кінець партії: end.
// Окремі картки й голоси мовчать: вони часті, їх видно. «Твій хід» (knock) стукає оболонка.
import { play, type Signal } from '../../shared/audio.ts';

export const sound = (name: Signal, vol?: number) => play(name, vol);
