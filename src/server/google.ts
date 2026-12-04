// Вхід через Google (product-v3 розділ 2, home-final PR 2): OIDC authorization code з PKCE (S256), state і nonce, лише stdlib.
// state, verifier, nonce і куди повернутись лежать в одній короткій підписаній cookie (HttpOnly, SameSite=Lax, бо Strict не
// дійшла б на повернення з Google), яку callback стирає одразу: одна спроба на одну cookie. id_token приходить прямо з token
// endpoint по TLS разом із client_secret, тож підпис не перевіряємо (OIDC Core 3.1.3.7), а iss, aud, exp і nonce перевіряємо.
// Обліковий запис за sub, не за email: scope лише openid, пошта й фото не потрібні.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type GoogleConf = {
  clientId: string; clientSecret: string;
  /** Адреса сайту без кінцевого «/»: redirect_uri будується лише з неї, ніколи з Host. */
  publicUrl: string;
  authUrl: string; tokenUrl: string; issuers: string[];
};

/** Google з env, якщо задано всі три змінні; інакше null, і входу немає (кнопки теж). */
export function googleFromEnv(env = process.env): GoogleConf | null {
  const clientId = env.GOOGLE_CLIENT_ID, clientSecret = env.GOOGLE_CLIENT_SECRET, publicUrl = env.PUBLIC_URL?.replace(/\/+$/, '');
  if (!clientId || !clientSecret || !publicUrl) return null;
  return {
    clientId, clientSecret, publicUrl,
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  };
}

const b64 = (b: Buffer) => b.toString('base64url');
const rand = () => b64(randomBytes(32));
const COOKIE = 'g_oauth';
const TTL = 10 * 60_000;

/** Куди повертатись після входу: лише головна чи кімната, ніяких чужих адрес. */
export const safeNext = (next: unknown) => (typeof next === 'string' && /^\/(?:r\/[A-Za-z0-9]{4,24})?$/.test(next) ? next : '/');

export function createGoogle(conf: GoogleConf, secret: string) {
  const redirectUri = `${conf.publicUrl}/auth/google/callback`;
  const secure = conf.publicUrl.startsWith('https:') ? '; Secure' : '';
  const sign = (s: string) => b64(createHmac('sha256', `${secret}:google`).update(s).digest());

  type Flow = { state: string; verifier: string; nonce: string; next: string; exp: number };
  const pack = (f: Flow) => { const body = b64(Buffer.from(JSON.stringify(f))); return `${body}.${sign(body)}`; };
  function unpack(cookie = '', now: number): Flow | null {
    const m = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)\\.([\\w-]+)`));
    if (!m) return null;
    const got = Buffer.from(m[2]), want = Buffer.from(sign(m[1]));
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    try {
      const f = JSON.parse(Buffer.from(m[1], 'base64url').toString()) as Flow;
      return f.exp > now ? f : null;
    } catch { return null; }
  }
  const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  // використані state до кінця їхнього строку: та сама cookie з тим самим поверненням удруге не проходить, навіть скопійована
  const used = new Map<string, number>();
  const clear = `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=0${secure}`;

  return {
    /** Початок входу: адреса Google і cookie з усім, що потрібно callback. */
    start(next: unknown, now: number) {
      const f: Flow = { state: rand(), verifier: rand(), nonce: rand(), next: safeNext(next), exp: now + TTL };
      const q = new URLSearchParams({
        client_id: conf.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid',
        state: f.state, nonce: f.nonce, code_challenge: b64(createHash('sha256').update(f.verifier).digest()), code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return { location: `${conf.authUrl}?${q}`, cookie: `${COOKIE}=${pack(f)}; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=${TTL / 1000}${secure}` };
    },
    clear,
    /** Повернення з Google: sub або причина відмови. Cookie стирається за будь-якого результату (clear у відповіді). */
    async finish(query: URLSearchParams, cookie: string | undefined, now: number): Promise<{ sub: string; next: string } | { error: string; next: string }> {
      const f = unpack(cookie, now);
      if (!f) return { error: 'no_flow', next: '/' };
      const state = query.get('state') ?? '', code = query.get('code') ?? '';
      if (!same(state, f.state)) return { error: 'state', next: f.next };
      for (const [k, exp] of used) if (exp <= now) used.delete(k);
      if (used.has(f.state)) return { error: 'replay', next: f.next };
      used.set(f.state, f.exp);
      if (!code) return { error: query.get('error') ?? 'no_code', next: f.next };
      let token: { id_token?: string };
      try {
        const res = await fetch(conf.tokenUrl, {
          method: 'POST', signal: AbortSignal.timeout(8000),
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: new URLSearchParams({ code, client_id: conf.clientId, client_secret: conf.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: f.verifier }),
        });
        if (!res.ok) return { error: `token_${res.status}`, next: f.next };
        token = await res.json() as { id_token?: string };
      } catch { return { error: 'token_net', next: f.next }; }
      const parts = token.id_token?.split('.') ?? [];
      if (parts.length !== 3) return { error: 'id_token', next: f.next };
      let c: { iss?: string; aud?: string | string[]; exp?: number; nonce?: string; sub?: string };
      try { c = JSON.parse(Buffer.from(parts[1], 'base64url').toString()); } catch { return { error: 'id_token', next: f.next }; }
      const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
      if (!c.iss || !conf.issuers.includes(c.iss)) return { error: 'iss', next: f.next };
      if (!aud.includes(conf.clientId)) return { error: 'aud', next: f.next };
      if (typeof c.exp !== 'number' || c.exp * 1000 <= now) return { error: 'exp', next: f.next };
      if (typeof c.nonce !== 'string' || !same(c.nonce, f.nonce)) return { error: 'nonce', next: f.next };
      if (typeof c.sub !== 'string' || !/^[\w.-]{1,255}$/.test(c.sub)) return { error: 'sub', next: f.next };
      return { sub: c.sub, next: f.next };
    },
  };
}
