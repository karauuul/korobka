// Правила кожної гри в реєстрі: структура, тексти, відсутність React у стартовому бандлі головної.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GAME_IDS } from './meta.ts';
import type { GameGuide } from './guide.ts';
import { fold, search } from './guide-search.ts';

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
  assert.doesNotMatch(entry, /Детективи шукають змовника/, 'текст правил Змовника не в стартовому бандлі');
  assert.doesNotMatch(entry, /маски мінялись під столом/, 'текст правил Балу масок не в стартовому бандлі');
});

test('довідник: унікальні id, «Зараз» і теми посилаються на наявні запитання, now() не падає на сміття', async () => {
  for (const id of GAME_IDS) {
    const { guide: g } = (await import(`./${id}/guide.ts`)) as { guide: GameGuide };
    const ids = g.faq.map((f) => f.id);
    assert.ok(ids.length >= 8, `${id}: щонайменше 8 запитань`);
    assert.equal(new Set(ids).size, ids.length, `${id}: id запитань не повторюються`);
    for (const t of g.topics) assert.ok(ids.includes(t), `${id}: тема ${t} є серед запитань`);
    for (const f of g.faq) assert.ok(f.q.endsWith('?') && f.a.length > 10, `${id}: ${f.id} запитання з відповіддю`);
    for (const junk of [null, undefined, 1, 'x', {}, { phase: 'nope' }]) assert.doesNotThrow(() => g.now?.(junk, 'u1'), `${id}: now() на ${JSON.stringify(junk)}`);
  }
});

test('«Зараз» глядачеві: лише що відбувається, без дій, яких у нього немає', async () => {
  const views: [string, object, RegExp, RegExp][] = [
    ['masks', { phase: 'turn', active: 'u1', you: null, me: false }, /підглянути/, /Стеж|іншого/],
    ['masks', { phase: 'claim', claim: { by: 'u1', mask: 'lion' }, you: null, me: false }, /Сила: .*ті, хто за столом/, /у тебе|«Пас»/],
    ['detective', { phase: 'word', ap: 'u1', role: 'spectator' }, /за столом/, /ти /],
    ['detective', { phase: 'vote', ap: 'u1', role: 'spectator' }, /Голоси відкриються/, /Постав/],
    ['whoami', { phase: 'play', asker: 'u1', seats: ['u1', 'u2'], me: false }, /за столом/, /Тисни|Відповідай/],
    ['codenames', { phase: 'clue', team: 'a', seats: { u1: { team: 'a', role: 'captain' } }, clues: [] }, /чекають на підказку/, /Ви /],
    ['witness', { phase: 'play', turn: 'u1', seats: ['u1', 'u2'], out: [], me: false }, /всі картки за столом/, /Обери|тисни/],
    ['battleship', { phase: 'fire', turn: 'b', me: null, boards: {} }, /Стріляють сині.*Глядачам/, /Обери|тисни/],
    ['doodle', { phase: 'show', show: { by: 'u1' }, you: null }, /змінилась фраза/, /постав/],
  ];
  for (const [id, view, has, not] of views) {
    const { guide: g } = (await import(`./${id}/guide.ts`)) as { guide: GameGuide };
    const n = g.now!(view, 'me')!, text = `${n.head} ${n.text}`;
    assert.match(text, has, id);
    assert.doesNotMatch(text, not, id);
    for (const f of n.faq) assert.ok(g.faq.some((x) => x.id === f), `${id}: ${f}`);
  }
});

test('правила не звертаються до гравця в минулому часі: він має рід', () => {
  for (const id of GAME_IDS) {
    const said = readFileSync(new URL(`./${id}/guide.ts`, import.meta.url), 'utf8').match(/(?<!\p{L})ти (?:не )?\p{L}+(?:в|ла)(?:ся|сь)?(?!\p{L})/giu);
    assert.equal(said, null, `${id}: ${said}`);
  }
});

test('виправлені форми не повертаються: колоди, ідеї, стільці', () => {
  const text = ['doodle/ideas.uk.txt', 'whoami/decks/animals.uk.txt', 'whoami/decks/world.uk.txt', 'masks/guide.ts'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  assert.equal(text.match(/утконіс|Мохаммед|Чемодан|Баба Яга|тарілку з супом|на столі ще/), null);
});

test('пошук: апостроф і ґ не заважають, кожне слово обов’язкове, заголовок важить більше', async () => {
  assert.equal(fold('  П’ЯТЬ  Ґанок '), 'пять ганок');
  const faq = [
    { id: 'a', q: 'Що буде з плиткою?', a: 'Нічого про спроби.' },
    { id: 'b', q: 'Скільки спроб дає підказка?', a: 'Число плюс один.' },
    { id: 'c', q: 'Інше', a: 'Зовсім інше.', tags: ['спроби'] },
  ];
  assert.deepEqual(search(faq, 'спроб').map((f) => f.id).slice(0, 2).sort(), ['b', 'c']);
  assert.deepEqual(search(faq, 'спроб плиткою').map((f) => f.id), ['a']);
  assert.deepEqual(search(faq, 'жжжж'), []);
  const { guide: cn } = (await import('./codenames/guide.ts')) as { guide: GameGuide };
  assert.equal(search(cn.faq, 'скільки спроб')[0]?.q, 'Скільки спроб дає підказка?');
});
