// Значення аватара (spec v2 1.4, agent/design/v2/system.md «Аватар»): з цих списків читають і zod, і UI.
// solid у розмітці означає відсутній data-pat.
export const COLORS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export const SHAPES = ['leaf', 'ring', 'tri', 'plus', 'rhomb', 'arch', 'drop', 'clover'] as const;
export const PATTERNS = ['solid', 'stripes', 'dots', 'split'] as const;

export type AvatarColor = (typeof COLORS)[number];
export type AvatarShape = (typeof SHAPES)[number];
export type AvatarPattern = (typeof PATTERNS)[number];
export type Avatar = { c: AvatarColor; s: AvatarShape; p: AvatarPattern };
