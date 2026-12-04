// Ідентичність і профіль (spec v1 3.7, v2 1.4, В17): cookie sid з HMAC, тіло POST /api/profile.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { COLORS, PATTERNS, SHAPES } from '../shared/avatar.ts';
import type { ProfileUpdate, UserId } from '../shared/protocol.ts';
import { cleanText } from '../shared/text.ts';

// У проді секрет обов’язковий; локально й у тестах сталий, тож sid переживає рестарт сервера.
const SECRET = process.env.SESSION_SECRET || 'dev-secret-not-for-production';
if (process.env.NODE_ENV === 'production' && SECRET.length < 32) throw new Error('SESSION_SECRET (32+ символи) обов’язковий у проді');
const SECURE = process.env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : '';

/** Ключ для інших підписаних cookie (google.ts додає свою мітку). */
export const SESSION_KEY = SECRET;
const sign = (id: string) => createHmac('sha256', SECRET).update(id).digest('base64url');

/** userId з cookie sid = base64url(userId).base64url(HMAC), або null, якщо підпис не той. */
export function readSid(cookie = ''): UserId | null {
  const m = cookie.match(/(?:^|;\s*)sid=([\w-]+)\.([\w-]+)/);
  if (!m) return null;
  const id = Buffer.from(m[1], 'base64url').toString();
  const got = Buffer.from(m[2]), want = Buffer.from(sign(id));
  return got.length === want.length && timingSafeEqual(got, want) ? id : null;
}

export const newUserId = (): UserId => randomBytes(16).toString('base64url');
/** Вихід з акаунта: sid геть, наступний запит дасть нового гостя. */
export const sidClear = `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${SECURE}`;
export const sidCookie = (id: UserId) =>
  `sid=${Buffer.from(id).toString('base64url')}.${sign(id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000${SECURE}`;

const graphemes = new Intl.Segmenter('uk', { granularity: 'grapheme' });
export const ProfileBody: z.ZodType<ProfileUpdate> = z.object({
  name: z.string().max(200).transform(cleanText).refine((n) => {
    const len = [...graphemes.segment(n)].length;
    return len >= 1 && len <= 16;
  }),
  avatar: z.object({ c: z.literal([...COLORS]), s: z.enum(SHAPES), p: z.enum(PATTERNS) }),
});
