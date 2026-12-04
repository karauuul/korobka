// Ідентичність і профіль (spec v1 3.7, v2 1.4, В17): cookie sid з HMAC, тіло POST /api/profile.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { COLORS, PATTERNS, SHAPES } from '../shared/avatar.ts';
import type { ProfileUpdate, UserId } from '../shared/protocol.ts';
import { cleanText, nickLen, NICK_MAX } from '../shared/text.ts';

// У проді секрет обов’язковий; локально й у тестах сталий, тож sid переживає рестарт сервера.
const SECRET = process.env.SESSION_SECRET || 'dev-secret-not-for-production';
// Ротація (docs/deploy.md): старі секрети через кому лише перевіряють sid; identify переписує такий sid новим секретом
const OLD = (process.env.SESSION_SECRET_OLD ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (process.env.NODE_ENV === 'production' && [SECRET, ...OLD].some((s) => s.length < 32)) throw new Error('SESSION_SECRET (32+ символи) обов’язковий у проді');
const SECURE = process.env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : '';

/** Ключ для інших підписаних cookie (google.ts додає свою мітку). */
export const SESSION_KEY = SECRET;
const sign = (id: string, key = SECRET) => createHmac('sha256', key).update(id).digest('base64url');

/** sid з cookie = base64url(userId).base64url(HMAC): id і чи підписаний він старим секретом (тоді його варто переписати). */
export function checkSid(cookie = ''): { id: UserId; stale: boolean } | null {
  const m = cookie.match(/(?:^|;\s*)sid=([\w-]+)\.([\w-]+)/);
  if (!m) return null;
  const id = Buffer.from(m[1], 'base64url').toString(), got = Buffer.from(m[2]);
  for (const [i, key] of [SECRET, ...OLD].entries()) {
    const want = Buffer.from(sign(id, key));
    if (got.length === want.length && timingSafeEqual(got, want)) return { id, stale: i > 0 };
  }
  return null;
}
/** userId з cookie sid, або null, якщо підпис не той (ні чинним, ні старим секретом). */
export const readSid = (cookie = ''): UserId | null => checkSid(cookie)?.id ?? null;

export const newUserId = (): UserId => randomBytes(16).toString('base64url');
/** Вихід з акаунта: sid геть, наступний запит дасть нового гостя. */
export const sidClear = `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${SECURE}`;
export const sidCookie = (id: UserId) =>
  `sid=${Buffer.from(id).toString('base64url')}.${sign(id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000${SECURE}`;

export const ProfileBody: z.ZodType<ProfileUpdate> = z.object({
  name: z.string().max(200).transform(cleanText).refine((n) => {
    const len = nickLen(n);
    return len >= 1 && len <= NICK_MAX;
  }),
  avatar: z.object({ c: z.literal([...COLORS]), s: z.enum(SHAPES), p: z.enum(PATTERNS) }),
});
