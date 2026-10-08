// Кімната (/r/:code). Той, хто керує, у тексті «Керує Іван», ніколи не «ведучий».
export const room = {
  room: 'Кімната',
  roomTitle: (code: string) => `Кімната ${code} · коробка`,
  copyLink: 'Скопіювати посилання',
  copied: 'Скопійовано',
  copyFailed: 'Не вийшло скопіювати.',
} as const;
