import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchHidden } from './hidden.ts';

test('html.is-hidden за схованою вкладкою: одразу й на кожен visibilitychange', () => {
  const on = new Set<string>();
  let fire = () => {};
  const d = {
    hidden: true,
    documentElement: { classList: { toggle: (c: string, v: boolean) => (v ? on.add(c) : on.delete(c)) } },
    addEventListener: (t: 'visibilitychange', f: () => void) => { assert.equal(t, 'visibilitychange'); fire = f; },
  };
  watchHidden(d);
  assert.ok(on.has('is-hidden'));
  d.hidden = false;
  fire();
  assert.ok(!on.has('is-hidden'));
  d.hidden = true;
  fire();
  assert.ok(on.has('is-hidden'));
});
