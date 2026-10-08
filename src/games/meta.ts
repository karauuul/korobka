// Спільний реєстр ігор (spec 3.2, v2 В15): його імпортують і клієнт, і сервер.
export const GAMES = {
  codenames: { title: 'Кодові імена', min: 4, max: 12, minutes: 15 },
  detective: { title: 'Детектив клуб', min: 4, max: 8, minutes: 45 },
} as const;

export type GameId = keyof typeof GAMES;
