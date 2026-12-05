// Точки звуку Балу масок: екран кличе їх на подіях логу (лише нові записи, не на першому знімку). Поки тихі; звуковий модуль
// підключається тут одним місцем, не чіпаючи екран: swap (маски повернулись з-під столу, однаково «міняв» чи ні), reveal
// (заявники відкрили маски), coin (дукати перелетіли; n: скільки), claim (оголошення), peek (я підглянув).
export type Sfx = { swap(): void; reveal(): void; coin(n: number): void; claim(): void; peek(): void };
const quiet = () => {};
export const sfx: Sfx = { swap: quiet, reveal: quiet, coin: quiet, claim: quiet, peek: quiet };
