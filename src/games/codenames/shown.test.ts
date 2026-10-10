import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shown } from './shown.ts';
import type { View } from './types.ts';

const seats = { o: { team: 'b', role: 'captain' }, m: { team: 'a', role: 'guesser' }, w: null } as View['seats'];

test('капсула гри: у лобі на екрані всі, у партії й підсумках ті, хто сидить у командах (хто дивиться, лишається в капсулі)', () => {
  assert.equal(shown({ phase: 'setup', seats } as View), 'all');
  assert.deepEqual(shown({ phase: 'guess', seats } as View), ['o', 'm']);
  assert.deepEqual(shown({ phase: 'over', seats } as View), ['o', 'm']);
});
