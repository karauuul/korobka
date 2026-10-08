// Кімната (/r/:code). Той, хто керує, у тексті «Керує Іван», ніколи не «ведучий».
export const room = {
  room: 'Кімната',
  roomTitle: (code: string) => `коробка ${code}`,   // v2 4.3: <title> і og:title
  copyLink: 'Скопіювати посилання',
  copied: 'Скопійовано',
  copyFailed: 'Не вийшло скопіювати.',
} as const;
