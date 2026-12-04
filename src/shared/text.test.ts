import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, isCode, isRoomId, normalizeWord, nb, roomCode, roomLink } from './text.ts';
import { wordEm } from './fit.ts';

const S = '\u{A0}';
const APOS = '\x27';

test('cleanText', () => {
  assert.equal(cleanText(`  м${APOS}яч\u{200B}  і\u{AD}гра \u{202E}ok `), 'м’яч ігра ok');
  assert.equal(cleanText('пам\x60ять \u{2BC} \u{2018}'), 'пам’ять ’ ’');
  assert.equal(cleanText('e\u{301}'), '\u{E9}');
  // прайм і повноширинний апостроф: «сім′я» в підказці збігається зі «сім’я» на полі
  assert.equal(cleanText('сім\u{2032}я сім\u{FF07}я'), 'сім’я сім’я');
  assert.equal(normalizeWord('СІМ\u{2032}Я'), normalizeWord('сім’я'));
  // zalgo: понад 2 знаки, що комбінуються, відкидаються; наголос на ї лишається
  assert.equal(cleanText('м' + '\u{301}\u{308}\u{30A}'.repeat(30) + 'ох'), 'м\u{301}\u{308}ох');
  assert.equal(cleanText('ї\u{301}жак'), 'ї\u{301}жак');
});

test('normalizeWord', () => {
  assert.equal(normalizeWord(' ЇЖАК '), 'їжак');
  assert.equal(normalizeWord(`М${APOS}ЯЧ`), 'м’яч');
});

test('nb', () => {
  assert.equal(nb('Ти і я в коробці'), `Ти і${S}я${S}в${S}коробці`);
  assert.equal(nb('№ 01 · А ще'), `№${S}01 · А${S}ще`);
  assert.equal(nb('вікно'), 'вікно');
  assert.equal(nb('Дві команди, 25 слів. 01 · 15 хв'), `Дві команди, 25${S}слів. 01 · 15${S}хв`);
});

test('wordEm', () => {
  assert.ok(Math.abs(wordEm('ііі') - wordEm('ІІІ')) < 1e-9);
  assert.ok(wordEm('млинець') < 4.369 && wordEm('велосипед') > 4.369); // межа lint: 56.8 px плитки / 13 px
  assert.ok(wordEm('\u{2605}') >= wordEm('щ')); // невідомий символ рахується найширшим
});

test('roomCode і roomLink: цифри коду окремо від посилання на id', () => {
  assert.equal(roomCode(' 48-21 '), '4821');
  assert.equal(roomCode('482199'), '4821');
  assert.equal(roomCode('аб'), '');
  assert.equal(roomLink('https://korobka.katr.net/r/Ab3dE9xY2q'), 'Ab3dE9xY2q');
  assert.equal(roomLink('глянь korobka.katr.net/r/0193?x=1 го'), '0193');   // старе цифрове посилання це id кімнати до міграції
  assert.equal(roomLink('http://localhost:3000/r/4821'), '4821');            // порт не плутається з кодом
  assert.equal(roomLink('4821'), null);
  assert.equal(isCode('4821'), true);
  assert.equal(isCode('48a1'), false);
  assert.equal(isRoomId('Ab3dE9xY2q'), true);
  assert.equal(isRoomId('../x'), false);
});

test('backAria: кількість гравців за PluralRules', async () => {
  const { S } = await import('./strings/index.ts');
  assert.match(S.backAria('4821', 'detective', 1), /, 1 гравець$/);
  assert.match(S.backAria('4821', 'detective', 3), /, 3 гравці$/);
  assert.match(S.backAria('4821', 'detective', 5), /, 5 гравців$/);
});
