// Ротація SESSION_SECRET (docs/deploy.md): старий секрет у SESSION_SECRET_OLD ще пускає, sid з ним позначено stale,
// і identify переписує його новим; чужий підпис не проходить. Секрети читаються під час імпорту, тож кожен варіант у своєму процесі.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const OLD = 'o'.repeat(40), NEW = 'n'.repeat(40), ID = 'user-1';
const sid = (key: string) => `sid=${Buffer.from(ID).toString('base64url')}.${createHmac('sha256', key).update(ID).digest('base64url')}`;
function check(env: Record<string, string>, cookie: string) {
  const code = `import { checkSid, sidCookie } from ${JSON.stringify(new URL('./auth.ts', import.meta.url).href)};
    const r = checkSid(${JSON.stringify(cookie)}); console.log(JSON.stringify({ r, fresh: sidCookie(${JSON.stringify(ID)}).split(';')[0] }));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, NODE_ENV: 'production', ...env }, encoding: 'utf8' }));
}

test('ротація секрету: старий пускає й позначений stale, новий чинний, чужий ні; новий sid підписаний новим секретом', () => {
  const env = { SESSION_SECRET: NEW, SESSION_SECRET_OLD: OLD };
  assert.deepEqual(check(env, sid(OLD)).r, { id: ID, stale: true });
  assert.deepEqual(check(env, sid(NEW)).r, { id: ID, stale: false });
  assert.equal(check(env, sid('x'.repeat(40))).r, null);
  assert.equal(check(env, sid(OLD)).fresh, sid(NEW));
  // без SESSION_SECRET_OLD старий sid більше не пускає
  assert.equal(check({ SESSION_SECRET: NEW }, sid(OLD)).r, null);
});

test('ротація секрету: короткий старий секрет у проді не стартує', () => {
  assert.throws(() => check({ SESSION_SECRET: NEW, SESSION_SECRET_OLD: 'short' }, sid(NEW)), /SESSION_SECRET/);
});
