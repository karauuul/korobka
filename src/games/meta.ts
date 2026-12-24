// Маніфест ігор (spec 3.2, v2 В15; decisions-log 2026-12-04): лише дані, без UI, тож його імпортують і клієнт, і сервер.
// Головна, кімната, рейтинг і прев’ю беруть ігри звідси. Обкладинку й прев’ю для головної гра дає окремо (src/games/<id>/home.ts),
// бо це код клієнта; правила (rules.ts) і екран (Game.tsx) теж окремо.

/** Як грають: настільна за столом, реалтайм на швидкість, малювання, телефон як пульт до спільного екрана, асинхронна. */
export type GameFormat = 'table' | 'realtime' | 'draw' | 'remote' | 'async';
/** Що дає партія для рейтингу: перемога команди, переможець чи переможці, місця, або лише участь (без переможця). */
export type GameResult = 'team' | 'winners' | 'places' | 'none';
/** Що потрібно від пристроїв: будь-який, кожному свій телефон, або ще й спільний великий екран. */
export type GameDevice = 'any' | 'phone' | 'shared-screen';

export type GameMeta = {
  title: string;
  /** Межі гравців за столом; глядачі понад max, якщо spectators. */
  min: number; max: number;
  /** Типова партія, хвилини. */
  minutes: number;
  /** ready: є правила й екран; soon: показуємо плиткою «Скоро», запустити не можна. */
  status: 'ready' | 'soon';
  format: GameFormat;
  result: GameResult;
  device: GameDevice;
  spectators: boolean;
  /** Кольори плити на головній: лице, грань, акцент значка. */
  paint: { face: string; edge: string; accent: string };
};

export const GAMES = {
  codenames: {
    title: 'Кодові імена', min: 2, max: 12, minutes: 15, status: 'ready', format: 'table', result: 'team', device: 'any', spectators: true,
    paint: { face: '#2a43c4', edge: '#15206b', accent: '#5b82ff' },
  },
  whoami: {
    title: 'Хто я?', min: 3, max: 10, minutes: 20, status: 'ready', format: 'table', result: 'places', device: 'any', spectators: true,
    paint: { face: '#5b3cc4', edge: '#2c1d66', accent: '#ffc24a' },
  },
  detective: {
    title: 'Змовник', min: 4, max: 8, minutes: 45, status: 'ready', format: 'table', result: 'winners', device: 'any', spectators: true,
    paint: { face: '#5a1a2f', edge: '#2d0c17', accent: '#ffb547' },
  },
  masks: {
    title: 'Бал масок', min: 4, max: 8, minutes: 20, status: 'ready', format: 'table', result: 'winners', device: 'any', spectators: true,
    paint: { face: '#3b2a63', edge: '#1d1433', accent: '#ffc24a' },
  },
  doodle: {
    title: 'Каляки', min: 3, max: 10, minutes: 15, status: 'ready', format: 'draw', result: 'winners', device: 'any', spectators: true,
    paint: { face: '#0f7a6c', edge: '#07403a', accent: '#ffd43a' },
  },
  witness: {
    title: 'Свідки', min: 3, max: 6, minutes: 15, status: 'ready', format: 'table', result: 'winners', device: 'any', spectators: true,
    paint: { face: '#8f5f0c', edge: '#4d3204', accent: '#8fd0ff' },
  },
  battleship: {
    title: 'Морський бій', min: 2, max: 12, minutes: 15, status: 'ready', format: 'table', result: 'team', device: 'any', spectators: true,
    paint: { face: '#17486e', edge: '#0b2338', accent: '#ffc24a' },
  },
} as const satisfies Record<string, GameMeta>;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];
/** Ігри, які можна запустити (статус у маніфесті). Кімната ще перевіряє, що є екран і правила. */
export const READY = GAME_IDS.filter((id) => GAMES[id].status === 'ready');
export const isGame = (id: unknown): id is GameId => typeof id === 'string' && Object.hasOwn(GAMES, id);
