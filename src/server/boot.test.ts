import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RoomBoot } from '../shared/protocol.ts';
import type { Avatar } from '../shared/avatar.ts';
import { renderRoom, roomDescription, warmAttr } from './boot.ts';

const AV: Avatar = { c: 1, s: 'leaf', p: 'solid' };
const HTML = '<head><title>коробка</title><!--og--></head><body><!--boot--></body>';
const NOW = 1_800_000_000_000;
const room = (names: string[], game: RoomBoot['game'] = null, min = 0): RoomBoot =>
  ({ me: null, id: 'Ab3dE9xY2q', code: '4821', game, startedAt: game ? NOW - min * 60_000 : null, now: NOW, present: names.map((name) => ({ name, avatar: AV })) });
const meta = (html: string, prop: string) => html.match(new RegExp(`<meta property="${prop}" content="([^"]*)">`))?.[1];

test('OG кімнати: назва з грою, онлайн і ніки, хвилини гри', () => {
  assert.equal(roomDescription(room([])), '');
  assert.equal(roomDescription(room(['Іван', 'Оля', 'Марко'])), '3 онлайн · Іван, Оля, Марко');
  assert.equal(roomDescription(room(['1', '2', '3', '4', '5', '6', '7'])), '7 онлайн · 1, 2, 3, 4, 5 +2');
  assert.equal(roomDescription(room(['Іван'], 'codenames', 12.5)), 'Грають · 12 хв · 1 онлайн · Іван');
  assert.equal(roomDescription(room([], 'detective', 0)), 'Грають · 1 хв');
  assert.equal(roomDescription(room([], 'codenames', 100)), 'Грають · 1 год 40 хв');

  const lobby = renderRoom(HTML, room([]), 'https://korobka.katr.net/og.v3.jpg');
  assert.equal(meta(lobby, 'og:title'), 'Кімната 4821');
  assert.equal(meta(lobby, 'og:description'), undefined);
  assert.equal(meta(lobby, 'og:image'), 'https://korobka.katr.net/og.v3.jpg');
  assert.match(lobby, /<title>коробка 4821<\/title>/);
  assert.equal(meta(renderRoom(HTML, room(['Оля'], 'codenames', 3), ''), 'og:title'), 'Кімната 4821 · Кодові імена');
  assert.equal(meta(renderRoom(HTML, room(['Оля'], 'codenames', 3), ''), 'og:image'), undefined);
});

test('OG кімнати: ніки з лапками, < і & екрановані в атрибуті, boot не закриває script', () => {
  const html = renderRoom(HTML, room(['"><script>x</script>', 'Ів&ан\'']), '');
  const d = meta(html, 'og:description');
  assert.equal(d, '2 онлайн · &#34;&#62;&#60;script&#62;x&#60;/script&#62;, Ів&#38;ан&#39;');
  assert.ok(!html.includes('"><script>x'));
  assert.equal(html.match(/<script/g)?.length, 1);   // лише сам boot
  // $& і $1 у ніку не розгортаються заміною
  assert.equal(meta(renderRoom(HTML, room(['$&$1']), ''), 'og:description'), '1 онлайн · $&#38;$1');
});

test('Прогрів на головній: кімната й ігри без того, що сторінка вже має, без повторів; без збірки порожньо', () => {
  const attr = warmAttr('<script src="/assets/index.js"></script><link href="/assets/shared.js">', '<script src="/assets/room.js"></script><link href="/assets/shared.js">', {
    entry: { main: { js: ['/assets/main.js', '/assets/shared.js'], css: ['/assets/main.css'] } },
    games: { masks: { js: ['/assets/Game.js', '/assets/main.js'], css: ['/assets/Game.css'] } },
  });
  assert.deepEqual(JSON.parse(attr.match(/^ data-warm="([^"]*)"$/)![1].replaceAll('&#34;', '"')), {
    room: ['/assets/room.js', '/assets/main.js', '/assets/main.css'], masks: ['/assets/Game.js', '/assets/Game.css'],
  });
  assert.equal(warmAttr('', '', { games: {} }), '');
  assert.match(warmAttr('', '"/assets/room.js"', {}), /room\.js/);   // без preload.json сервер стартує
});
