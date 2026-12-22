import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answered, load, save } from './notes.ts';
import type { LogEntry } from './types.ts';

test('рядки нотаток: лише мої «Так» і «Ні», нові першими', () => {
  const log = [['a', 'yes'], ['b', 'yes'], ['a', 'idk'], ['a', 'no'], ['a', 'split'], ['a', 'got']].map(([by, out], n) => ({ n, kind: 'answer', by, out })) as LogEntry[];
  assert.deepEqual(answered(log, 'a'), [{ n: 3, out: 'no' }, { n: 0, out: 'yes' }]);
});

test('нотатки: своя партія читається, чужа, зіпсована й без сховища дає порожні', () => {
  const m = new Map<string, string>(), g = globalThis as { localStorage?: unknown }, was = Object.getOwnPropertyDescriptor(g, 'localStorage');
  const put = (value: unknown) => Object.defineProperty(g, 'localStorage', { value, configurable: true });
  try {
    put({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v) });
    save('s:1', { 0: 'кіт' });
    assert.deepEqual(load('s:1'), { 0: 'кіт' });
    assert.deepEqual(load('s:2'), {});
    save('s:2', { 4: 'пес' });
    assert.equal(m.size, 1);
    m.set([...m.keys()][0], '{');
    assert.deepEqual(load('s:2'), {});
    put(undefined);
    save('s:2', {});
    assert.deepEqual(load('s:2'), {});
  } finally { if (was) Object.defineProperty(g, 'localStorage', was); else delete g.localStorage; }
});
