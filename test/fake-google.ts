// Підставний Google для тестів (sim і e2e): authorization endpoint одразу повертає код на redirect_uri, token endpoint перевіряє
// client_secret, redirect_uri і PKCE (S256) і віддає id_token. Хто «входить», задає next.sub; tamper псує одне поле id_token.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { listen } from '../src/server/listen.ts';

export type FakeGoogle = Awaited<ReturnType<typeof fakeGoogle>>;

export async function fakeGoogle() {
  const codes = new Map<string, { sub: string; nonce: string; challenge: string; redirect: string }>();
  const state = {
    /** sub наступного входу. */
    sub: 'google-sub-1',
    /** Зіпсоване поле наступного id_token (iss, aud, nonce, exp): сервер мусить відмовити. */
    tamper: null as null | 'iss' | 'aud' | 'nonce' | 'exp',
    /** Скільки разів token endpoint видав id_token. */
    issued: 0,
    lastAuth: null as URLSearchParams | null,
  };
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.pathname === '/auth') {
      const q = u.searchParams;
      state.lastAuth = q;
      const code = `c${codes.size + 1}`;
      codes.set(code, { sub: state.sub, nonce: q.get('nonce') ?? '', challenge: q.get('code_challenge') ?? '', redirect: q.get('redirect_uri') ?? '' });
      res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=${code}&state=${encodeURIComponent(q.get('state') ?? '')}` }).end();
      return;
    }
    if (u.pathname === '/token' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const f = new URLSearchParams(body), c = codes.get(f.get('code') ?? '');
      codes.delete(f.get('code') ?? '');
      const pkce = createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url');
      if (!c || f.get('client_secret') !== 'test-secret' || f.get('client_id') !== 'test-client' || f.get('redirect_uri') !== c.redirect || pkce !== c.challenge) {
        res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid_grant"}');
        return;
      }
      const t = state.tamper;
      state.tamper = null;
      const claims = {
        iss: t === 'iss' ? 'https://evil.test' : 'https://accounts.google.com', aud: t === 'aud' ? 'other' : 'test-client', sub: c.sub,
        nonce: t === 'nonce' ? 'x' : c.nonce, exp: Math.floor(Date.now() / 1000) + (t === 'exp' ? -10 : 600), iat: Math.floor(Date.now() / 1000),
      };
      state.issued++;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.sig`, token_type: 'Bearer' }));
      return;
    }
    res.writeHead(404).end();
  });
  await listen(server, 0, '127.0.0.1');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    state,
    /** Налаштування для start({ google }). */
    conf: { clientId: 'test-client', clientSecret: 'test-secret', authUrl: `${base}/auth`, tokenUrl: `${base}/token`, issuers: ['https://accounts.google.com'] },
    close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }),
  };
}
