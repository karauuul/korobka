// Правила кожної гри в реєстрі: структура, тексти, відсутність React у стартовому бандлі головної.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GAME_IDS } from './meta.ts';
import type { GameGuide } from './guide.ts';

test('кожна гра в GAMES має модуль guide.ts зі структурою, списками і прикладом', async () => {
  for (const id of GAME_IDS) {
    const mod = (await import(`./${id}/guide.ts`)) as { guide?: GameGuide };
    const g = mod.guide;
    assert.ok(g, `${id}: має експорт guide`);
    assert.ok(g.lead.length > 20, `${id}: короткий лід`);
    assert.ok(g.sections.length >= 3, `${id}: щонайменше 3 розділи`);
    assert.ok(g.credit.length > 10, `${id}: подяка авторам`);
    const kinds = new Set(g.sections.flatMap((s) => s.blocks.map((b) => b.kind)));
    assert.ok(kinds.has('steps'), `${id}: є кроки`);
    assert.ok(kinds.has('list'), `${id}: є список`);
    assert.ok(kinds.has('example'), `${id}: є приклад`);
  }
});

test('головна не тягне React і вантажить тексти правил ліниво', { skip: !existsSync(new URL('../../dist/index.html', import.meta.url)) }, () => {
  const html = readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8');
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(script, 'index.html має вхідний скрипт');
  const entry = readFileSync(new URL(`../../dist${script}`, import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /react-dom|__SECRET_INTERNALS|REACT_ELEMENT_TYPE|react\.transitional\.element|react\.element/, 'головна без React');
  assert.doesNotMatch(entry, /Чорної картки торкатись не можна/, 'текст правил Кодових імен не в стартовому бандлі');
  assert.doesNotMatch(entry, /Детективи шукають змовника/, 'текст правил Детектив клубу не в стартовому бандлі');
  assert.doesNotMatch(entry, /маски мінялись під столом/, 'текст правил Балу масок не в стартовому бандлі');
});
