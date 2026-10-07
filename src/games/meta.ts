// Спільний реєстр ігор (spec 3.2): його імпортують і клієнт, і сервер.
export const GAMES = {
  codenames: { no: '01', title: 'Кодові імена', min: 4, max: 12, minutes: [15, 15] },
  detective: { no: '02', title: 'Детектив клуб', min: 4, max: 8, minutes: [40, 45] },
} as const;

export type GameId = keyof typeof GAMES;
