// Профіль цього браузера (spec v2 1.4, decisions-log «Профіль у браузері»): localStorage.kb_profile і випадковий аватар.
// Спільне для входу (/) і кімнати (/r/:code).
import { COLORS, PATTERNS, SHAPES, type Avatar, type AvatarColor } from './avatar.ts';
import type { Profile, ProfileUpdate } from './protocol.ts';

const KEY = 'kb_profile';
const any = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

/** Випадковий аватар; колір, якщо можна, з тих, яких ще немає серед `taken` (spec v2 1.4). */
export function randomAvatar(taken: readonly AvatarColor[] = []): Avatar {
  const free = COLORS.filter((c) => !taken.includes(c));
  return { c: any(free.length ? free : COLORS), s: any(SHAPES), p: any(PATTERNS) };
}

const isAvatar = (a: Avatar | undefined) => !!a && COLORS.includes(a.c) && SHAPES.includes(a.s) && PATTERNS.includes(a.p);

/** Останній профіль цього браузера або null. */
export function stored(): ProfileUpdate | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ProfileUpdate | null;
    return p && typeof p.name === 'string' && isAvatar(p.avatar) ? p : null;
  } catch { return null; }
}

export function store(p: ProfileUpdate) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* приватний режим: профіль живе лише на сервері */ }
}

/** Єдина відповідь на перший вхід і наступні зміни профілю. */
export async function saveProfile(p: ProfileUpdate): Promise<Profile> {
  const r = await fetch('/api/profile', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p), signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(String(r.status));
  return ((await r.json()) as { me: Profile }).me;
}
