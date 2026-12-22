import assert from 'node:assert/strict';
import { test } from 'node:test';
import { begin, release, shown, step } from './beat.ts';
import type { CardView, LogEntry, View } from './types.ts';

const card = (word: string | null, over: Partial<CardView> = {}): CardView => ({ word, by: null, asked: 3, status: 'in', ...over });
const view = (asker: string | null, log: LogEntry[], over: Partial<View> = {}): View =>
  ({ phase: 'play', deck: 'world', seats: ['a', 'b', 'c'], me: true, cards: { a: card(null), b: card('Кіт'), c: card('Лев') }, limit: 20, asker, turn: 1, q: 1, votes: {}, last: null, write: null, over: null, log, ...over });
const T: LogEntry = { n: 1, kind: 'turn', by: 'a' };
const no: LogEntry = { n: 2, kind: 'answer', by: 'a', out: 'no' }, pass: LogEntry = { n: 3, kind: 'turn', by: 'b' };

test('такт: хід пішов, а стіл ще на попередньому; нові голоси чекають, відпустили й усе живе', () => {
  const was = view('a', [T], { votes: { b: 'no' } }), now = view('b', [T, no, pass]);
  let s = step(begin(was, 'm'), now, 'm', false);
  assert.equal(shown(s).asker, 'a');
  assert.deepEqual(shown(s).votes, { b: 'no' });
  const voted = view('b', [T, no, pass], { votes: { a: 'yes' } });
  s = step(s, voted, 'm', false);
  assert.equal(shown(s).asker, 'a');
  assert.equal(shown(release(s)), voted);
});

test('вгадано: картка вже нова, решта столу ні; нова партія, спокій і перший знімок без такту', () => {
  const was = view('a', [T]), log: LogEntry[] = [T, { n: 2, kind: 'answer', by: 'a', out: 'got' }, { n: 3, kind: 'open', by: 'a', word: 'Шрек', status: 'got', asked: 4 }, { n: 4, kind: 'over' }];
  const now = view(null, log, { phase: 'over', cards: { a: card('Шрек', { status: 'got', asked: 4 }), b: card('Кіт'), c: card('Лев') } });
  const s = step(begin(was, 'm'), now, 'm', false);
  assert.deepEqual([shown(s).asker, shown(s).phase, shown(s).cards.a.word, shown(s).cards.a.status, shown(s).cards.a.asked], ['a', 'play', 'Шрек', 'got', 4]);
  assert.equal(s.beat?.out, 'got');
  assert.equal(shown(step(begin(was, 'm'), now, 'm', true)), now);
  assert.equal(shown(step(begin(was, 'm'), now, 'n', false)), now);
  assert.equal(begin(now, 'm').beat, null);
});

test('друга відповідь посеред такту: стіл стає на останній бачений хід, а не стрибає через нього', () => {
  const s = step(begin(view('a', [T]), 'm'), view('b', [T, no, pass]), 'm', false);
  const s2 = step(s, view('c', [T, no, pass, { n: 4, kind: 'answer', by: 'b', out: 'no' }, { n: 5, kind: 'turn', by: 'c' }]), 'm', false);
  assert.deepEqual([shown(s2).asker, s2.beat?.by], ['b', 'b']);
});
