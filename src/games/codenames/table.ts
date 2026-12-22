// Стіл партії, спільний для великої гри (Game.tsx) і партії двох (Duo.tsx): подія відкриття, що стіл показує, доки плитка не лягла,
// кінець партії, роздача, чипи, рядок поля на телефоні, клавіатура поля. Лише стан і рух; розмітка в кожного екрана своя.
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as KeyEv, type RefObject } from 'react';
import { epochNow, useCueHold } from '../../shared/attention.ts';
import { buzz, play } from '../../shared/audio.ts';
import { calm, cssMs, cssVar, flipFrom, motion } from '../../shared/flip.ts';
import { keyAction } from '../../shared/keys.ts';
import { busy as inVt } from '../../shared/vt.ts';
import { restRect, useBlank, useDeal, type Face } from './deal.ts';
import { land } from './land.ts';
import type { Team, View } from './types.ts';
import { beatAt, beatStep, gridStep, lastReveal, matchOf, tileWord, type Beat } from './ui.ts';

export const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
export const subscribe = (m: MediaQueryList | null) => (f: () => void) => {
  m?.addEventListener('change', f);
  return () => m?.removeEventListener('change', f);
};
// від 1024 підсумки смугою під дошкою (codenames.css): гравці лишаються в рейках, тож імена переходу тримають рейки, а не аркуш
const BAR = media('(min-width: 1024px)'), onBar = subscribe(BAR);
export const useBar = () => useSyncExternalStore(onBar, () => BAR?.matches ?? false);
// дотиковий екран ширший за 767 (ландшафт телефона, планшет): клавіатура закриває рядок під дошкою
const COARSE = media('(pointer: coarse)'), onCoarse = subscribe(COARSE);
export const useCoarse = () => useSyncExternalStore(onCoarse, () => COARSE?.matches ?? false);
// reduced motion посеред руху: відкриття доходить до кінця одразу
const REDUCED = media('(prefers-reduced-motion: reduce)'), onReduced = subscribe(REDUCED);
const useReduced = () => useSyncExternalStore(onReduced, () => REDUCED?.matches ?? false);

/**
 * Подія зі знімків для руху (system.md «Рух», крок beatStep в ui.ts): n росте, коли key змінився між двома знімками того самого
 * сокета в тій самій партії (era); on тримається ms, стільки ж, скільки рух, тож смуга, змонтована пізніше (телефон ↔ десктоп),
 * не рухається (Infinity: лише лічильник). Перший знімок після входу чи перепідключення й нова партія рух гасять.
 */
export function useBeat(key: string | number, era: string | null, ms: number): Beat {
  const e = epochNow();
  const [s, setS] = useState(() => beatAt(key, era, e));
  const b = beatStep(s, key, era, e);
  if (b !== s) setS(b);
  // кінець руху гасить лише свою подію; перепідключення чи нова партія гасять рух одразу (beatStep), і таймер тоді знімається
  useEffect(() => {
    if (!b.on || ms === Infinity) return;
    const t = setTimeout(() => setS((x) => (x.n === b.n ? { ...x, on: false } : x)), ms);
    return () => clearTimeout(t);
  }, [b.n, b.on]);
  return b;
}
/** Клас руху: наступна подія посеред попередньої міняє ім’я анімації (codenames.css має пари ключових кадрів), тож рух з початку.
 *  Під prefers-reduced-motion класу немає: затримки з fill backwards інакше блимали б навіть з анімацією в 1 мс (base.css). */
export const beat = ({ n, on }: Beat, c: string) => (!on || calm() ? '' : n % 2 ? ` ${c}` : ` ${c} ${c}2`);
export const PASS_MS = 1400, DROP_MS = 600;   // передача ходу (заливка 420 + згасання 1260) і нова підказка (240 + затримки)
/** Переворот відкриття: n з useBeat відкриттів, card плитка, from знімок до відкриття (вигляд столу, доки
 *  плитка не лягла), done плитка лягла чи руху немає, upto n останнього запису логу в ту мить (що прийшло за переворот, чекало на неї). */
type Flip = { n: number; card: number | null; sock: number; match: string; from: View; done: boolean; upto: number };
/** Кінець партії відкриттям: вирішальна плитка лягає (476 мс), далі тиша, коли всі бачать лише її (чорна ще осідає), тоді хвиля
 *  ключа (крок 80 мс на діагональ, codenames.css .is-wave), і посеред хвилі аркуш підсумків разом зі звуком кінця. Шкала та сама
 *  і з переходом між екранами: аркуш не стоїть одразу. END_MS: доки йдуть усі ці рухи. */
export const LAND_AT = 476;
const  WAVE_AT = 900, WAVE_BLACK_AT = 1400, SHEET_AT = 500, END_MS = 4200;

/** Партія двох виграна: спершу мозаїка на полі (Duo.tsx), аркуш після неї. PRE: за скільки до хвилі аркуш монтується. */
const WIN_AT = 1700, PRE = 230;

/** Що показує стіл. v живий знімок, d те, що видно, доки плитка не лягла (і до хвилі ключа), sv те саме з ключем у підсумках. face:
 *  лиця поля для «Ще раз» (deal.ts). */
export function useTable(v: View, phone: boolean, mainRef: RefObject<HTMLElement | null>, boardRef: RefObject<HTMLElement | null>, face: () => Face[]) {
  const tileAt = (i: number) => boardRef.current?.children[i] as HTMLElement | undefined;
  const ended = v.phase === 'over';   // партія скінчилась; over нижче: стіл це вже показав
  const last = lastReveal(v), sheetAt = v.duo && v.over?.winner ? WIN_AT : SHEET_AT;
  const match = matchOf(v), era = ended ? null : match;

  // переворот відкриття (Flip): подія рахується вже в рендері зі знімком відкриття, а не в ефекті, тож перший же коміт має
  // і переворот, і вигляд ходу до відкриття (інакше передача ходу встигла б рушити на кадр). Лише нове відкриття під час гри
  // того самого сокета; без руху (reduced motion) переворот одразу закінчений
  const reveals = v.log.reduce((n, e) => n + Number(e.kind === 'reveal'), 0);
  const flipBeat = useBeat(reveals, match, Infinity).n;
  const sock = epochNow();
  const reduce = useReduced();
  const before = useRef(v);   // знімок попереднього коміту: вигляд ходу до відкриття
  useLayoutEffect(() => { before.current = v; });
  const tail = v.log.at(-1)?.n ?? 0, tailRef = useRef(tail);
  useLayoutEffect(() => { tailRef.current = tail; });   // до ефекту відкриття нижче: settle() бере вже цей знімок
  const [flipRun, setFlipRun] = useState<Flip>(() => ({ n: flipBeat, card: null, sock, match, from: v, done: true, upto: tail }));
  let fr = flipRun;
  if (flipRun.n !== flipBeat) {
    const was = before.current;
    fr = { n: flipBeat, card: last, sock, match, from: was, done: last === null || reduce, upto: tail };
    setFlipRun(fr);
  }
  const flipLive = !fr.done && fr.sock === sock && fr.match === match;
  const flipping = flipLive ? fr.card : null;
  // кінець партії як подія (той самий сокет і партія): вирішальна плитка перевертається (flipRun), ключ невідкритих плиток, якого
  // цей екран не бачив, проявляється діагональною хвилею, коли вона лягла, далі виїжджає аркуш підсумків. Коли зміну екрана несе
  // перехід (shared/vt.ts), аркуш стоїть одразу, а аватари перелітають у нього з рейок: це і є їхня поява. Перший знімок після
  // входу чи перепідключення й reduced motion одразу в кінцевому стані
  const endBeat = useBeat(Number(ended), match, END_MS);
  const [waveRun, setWaveRun] = useState(() => ({ n: endBeat.n, tiles: [] as number[], at: 0, vt: false }));
  let wv = waveRun;
  if (waveRun.n !== endBeat.n) {
    const was = before.current;
    wv = { n: endBeat.n, tiles: ended ? v.board.flatMap((t, i) => (t.by === null && t.key && t.key !== was.board[i]?.key ? [i] : [])) : [], at: flipLive ? (v.over?.reason === 'black' ? WAVE_BLACK_AT : WAVE_AT) : 0, vt: inVt() };
    setWaveRun(wv);
  }
  // кінець партії на слух (audio.ts): після штампа чорної плитки, коли та лягла; без перевороту (reduced motion) за 160 мс,
  // поза вікном тротлінгу 120 мс після snap чи stamp вирішальної плитки, інакше end глушиться
  useEffect(() => {
    if (!ended || !endBeat.on) return;
    const t = setTimeout(() => play('end'), wv.at ? wv.at + sheetAt : 160);
    return () => clearTimeout(t);
  }, [endBeat.n]);
  const bar = useBar(), ending = ended && endBeat.on && !calm();
  // стіл не видає раніше за картку (v7): доки плитка не лягла, а в кінці партії й до хвилі ключа, видно знімок до відкриття. waited:
  // кінець відкриттям, док стоїть, доки його не закриє аркуш
  const waited = ending && wv.at > 0, [shownEnd, setShownEnd] = useState(-1);
  useEffect(() => {
    if (!waited) return;
    const t = setTimeout(() => setShownEnd(wv.n), wv.at);
    return () => clearTimeout(t);
  }, [waited, wv.n]);
  const frozen = flipLive || (waited && shownEnd !== wv.n), over = ended && !frozen;
  useCueHold(frozen);   // стук, світіння «твій хід» і шапка кімнати чекають, доки стіл покаже (attention.ts)
  // аркуш підсумків монтується наперед, схованим, у тиші між посадкою й хвилею: у мить хвилі кадр уже не носить його на собі
  const [pre, setPre] = useState(-1);
  useEffect(() => {
    if (!waited) return;
    const t = setTimeout(() => startTransition(() => setPre(wv.n)), wv.at - PRE);
    return () => clearTimeout(t);
  }, [waited, wv.n]);
  const wave = ending && over ? wv.tiles : [];
  // аркуш після паузи (і з переходом теж): виїжджає сам, переможці сідають самі; імена переходу аватари отримують, коли рух скінчився
  const sheet = { live: ending, rise: ending && (!wv.vt || wv.at > 0), at: wv.vt && !wv.at ? 0 : sheetAt, fly: !bar && !(ending && wv.at > 0) };
  const sink = ending && wv.at > 0 && v.over?.reason === 'black';
  const unflip = (n?: number) => setFlipRun((x) => (x.done || (n !== undefined && x.n !== n) ? x : { ...x, done: true, upto: tailRef.current }));
  // d: стіл таким, як до відкриття (чип, смуга, рейка, спроби, кнопки, мітки, ключ), лише сама плитка вже інша: замах однаковий для своєї,
  // чужої, чорної й останньої. Дії живуть справжнім знімком, але доки стіл мовчить, натиски не діють (quiet)
  const quiet = flipLive || waited;
  const d = useMemo(() => (quiet ? { ...fr.from, marks: Object.fromEntries(Object.entries(fr.from.marks).filter(([, k]) => k !== fr.card)), board: fr.from.board.map((t, i) => (i === fr.card ? v.board[i] : t)) } : v), [v, quiet, fr]);
  const sv = over ? v : d;   // поле, рейки й історія: у підсумках уже з ключем, док іще стоїть на d
  useDeal(boardRef, { match, sock, tree: phone, cut: flipLive, face });
  // відкриття як подія: плитка перевертається (CSS, .is-flip), на десктопі очко летить у панель команди. Доки плитка не лягла
  // (і очко не долетіло), обидві команди показують рахунок і точки до відкриття, тож колір ключа не видно наперед; далі новий
  // рахунок прокручується (як .roll кімнати), а нова точка сідає з перельотом (--ease-pop). Лише нове відкриття під час гри того
  // самого сокета: перший знімок, перезавантаження, перепідключення й нова партія не анімуються (сам переворот: flipRun угорі)
  const seen = useRef({ n: reveals, beat: flipBeat, found: v.found, sock, match });
  const [held, setHeld] = useState<View['found'] | null>(null);
  const [landed, setLanded] = useState<{ key: Team; n: number } | null>(null);
  const flight = useRef<{ anims: Animation[]; fly: HTMLElement | null; timers: ReturnType<typeof setTimeout>[] }>({ anims: [], fly: null, timers: [] });
  const stopRun = () => {
    const r = flight.current;
    for (const a of r.anims) a.cancel();
    r.fly?.remove();
    for (const t of r.timers) clearTimeout(t);
    flight.current = { anims: [], fly: null, timers: [] };
  };
  // відкриття одразу в кінцевому стані: інша ширина перебудувала дошку й рахунок, увімкнули reduced motion, реванш чи перепідключення
  const settle = () => {
    stopRun();
    setHeld(null);
    setLanded(null);
    unflip();
  };
  useEffect(() => stopRun, []);
  const env = useRef({ phone, reduce });
  useLayoutEffect(() => {
    if (env.current.phone === phone && env.current.reduce === reduce) return;
    env.current = { phone, reduce };
    settle();
  }, [phone, reduce]);
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { n: reveals, beat: flipBeat, found: v.found, sock, match };
    // перепідключення чи нова партія посеред відкриття: кінцевий стан одразу, навіть коли відкриттів стільки ж
    if (sock !== was.sock || match !== was.match) return settle();
    if (reveals === was.n) return;
    if (reveals < was.n || last === null || flipBeat === was.beat) return settle();
    stopRun();
    setLanded(null);
    const tileEl = tileAt(last), key = v.board[last].by === null ? 'n' : v.board[last].key;   // удвох нейтральна лишається закритою (duo.ts)
    // без руху (reduced motion) плитка не перевертається: ключ і рахунок одразу
    if (!tileEl || reduce || !motion(1)) {
      play(key === 'x' ? 'stamp' : 'snap');
      return settle();
    }
    const r = flight.current;
    const LAND = LAND_AT, FLY = 520;   // LAND: плитка лягла (82% від --cn-flip у codenames.css)
    // звук (audio.ts): плитка клацає, щойно перевертається; чорна б’є штампом, коли лягла, бо раніше звук видав би її колір
    play('snap');
    if (key === 'x') r.timers.push(setTimeout(() => { play('stamp'); if (!document.hidden) buzz([20, 50, 40]); }, LAND));
    // удар об стіл за тим самим годинником, що й переворот; порожня анімація нічого про колір не каже
    const hit = tileEl.animate([], { duration: LAND });
    hit.onfinish = () => { r.anims.push(...land([...boardRef.current!.querySelectorAll<HTMLElement>('.tile')], last, key === 'x' ? 'black' : key === (v.duo ? 'b' : fr.from.team) ? 'own' : 'other')); };
    r.anims.push(hit);
    // запобіжник: кінець перевороту приходить подією animationend (прихована вкладка її затримує), а ключ у тексті й хід чекають на нього.
    // У видимій вкладці під навантаженням кадри спізнюються, а годинник анімації рушає з першого кадру, не з коміту: запобіжник
    // чекає, скільки переворотові лишилось за його власним часом. Коли час вийшов, animationend прийде в найближчому кадрі
    // (події анімацій кадр розсилає раніше за колбеки rAF), тож запобіжник закінчує в rAF і не обриває переворот перед подією
    const hero = cssMs(getComputedStyle(tileEl).getPropertyValue('--cn-flip')) ?? 580;
    const guard = (ms: number) => r.timers.push(setTimeout(() => {
      if (document.hidden) return unflip(flipBeat);
      const a = tileAt(last)?.getAnimations().find((x) => (x as CSSAnimation).animationName === 'cn-flip');
      const left = a && a.playState !== 'finished' ? hero - Number(a.currentTime ?? 0) : 0;
      if (left > 0) guard(left + 200);
      else requestAnimationFrame(() => unflip(flipBeat));
    }, ms));
    guard(hero + 200);
    if (key !== 'a' && key !== 'b') return setHeld(null);
    setHeld(was.found);
    const at = phone ? LAND : LAND + FLY;
    r.timers.push(setTimeout(() => {
      setHeld(null);
      setLanded({ key, n: v.found[key] });
    }, at));
    // на телефоні рахунок унизу, під дошкою: летіти нема куди, піп просто наповнюється. Ціль: порожня точка, що зараз наповниться
    const pip = !phone && mainRef.current?.querySelector<HTMLElement>(v.duo ? '.score__d' : `.team--${key} .score__d`);
    if (!pip) return;
    const a = tileEl.getBoundingClientRect(), b = pip.getBoundingClientRect();
    const fly = r.fly = document.createElement('i');
    fly.className = `cn-fly is-${key}`;
    Object.assign(fly.style, { left: `${b.left + b.width / 2 - 8}px`, top: `${b.top + b.height / 2 - 8}px`, width: '16px', height: '16px' });
    document.body.append(fly);
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const f = fly.animate([
      { transform: `translate(${dx}px,${dy}px) scale(1.6)`, opacity: 0 },
      { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 60}px) scale(1.2)`, opacity: 1, offset: 0.45 },
      { transform: 'none', opacity: 0 },
    ], { duration: FLY, delay: LAND, easing: cssVar('--ease-in-out'), fill: 'backwards' });
    f.onfinish = () => fly.remove();
    r.anims.push(f);
  }, [reveals, sock, match]);
  // плитка лягла: новий рахунок прокручується, нова точка сідає
  useLayoutEffect(() => {
    if (!landed) return;
    const score = mainRef.current?.querySelector(v.duo ? '.score__d' : `.team--${landed.key} .score__d`), slow = cssMs(cssVar('--d-slow')) ?? 420;
    if (score) flight.current.anims.push(score.animate([{ opacity: 0, translate: '0 .7em' }, { opacity: 1, translate: '0 0' }], { duration: slow, easing: cssVar('--ease-out') }));
  }, [landed]);
  const found = held ?? v.found;
  return { tileAt, match, era, last, tail, sock, ended, over, ending, waited, quiet, d, sv, fr, flipLive, flipping, unflip, wave, sheet, sink, found, reduce,
    pre: over || (waited && pre === wv.n) };
}

// Рядок дошки на телефоні: менше за 52 px фішки меншають (data-tight), нижче 46 px слово й фішка вже не розійдуться
const ROW_TIGHT = 52, ROW_FLOOR = 46;
// Телефон з доком: рядок дошки не вищий за місце, що справді лишилось між верхом дошки й кнопками дока (--row-fit, CSS бере min
// зі своєю висотою). Довга підказка, «Спроби» окремим рядком і стрічка попередніх підказок інакше ховали нижній ряд під док
// (аудит F03). Верх дошки від її рядків не залежить, тож вимір не ходить по колу
/** key: з ним міняється висота дока в тому самому коміті. Пише просто в стиль, тож другого рендера екрана на старті немає; стоїть перед
 *  useTable, щоб міряти до того, як роздача почне писати. */
export function useRow(v: View, docked: boolean, key: unknown, mainRef: RefObject<HTMLElement | null>, boardRef: RefObject<HTMLElement | null>, dockRef: RefObject<HTMLElement | null>, floor = ROW_FLOOR) {
  useBlank(boardRef, { match: matchOf(v), sock: epochNow(), tree: docked });
  useLayoutEffect(() => {
    if (!docked) return;
    let dead = false, lastDock = '', lastRow = '';
    const fit = () => {
      if (dead) return;
      // клавіатура Android зменшує innerHeight і піднімає док: тримаємо останній вимір, інакше дошка стискалась би на кожен фокус поля
      if (document.activeElement?.matches('input, textarea')) return;
      if (mainRef.current?.dataset.phase === 'over' && boardRef.current?.style.getPropertyValue('--row-fit')) return;   // у підсумках поле того самого розміру
      const b = boardRef.current, dock = dockRef.current?.firstElementChild, m = mainRef.current;
      if (!b || !dock || !m) return;
      // дошка сама плита: її відступи й грань знизу теж стоять між верхом дошки й доком
      const cs = getComputedStyle(b), gap = parseFloat(cs.rowGap) || 0, pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const br = restRect(b, m), dr = dock.getBoundingClientRect();
      // що стоїть під дошкою в потоці (стрічка попередніх підказок, рядок стану) від висоти рядків не залежить
      let maxB = br.bottom;
      for (const x of m.children) {
        if (x === dockRef.current || x === b) continue;
        const xr = x.getBoundingClientRect();
        if ((xr.width || xr.height) && xr.bottom > maxB) maxB = xr.bottom;
      }
      const below = maxB - br.bottom;
      const free = dr.top - (br.top + scrollY - (parseFloat(cs.marginTop) || 0)) - 4 * gap - pad - below - 12;
      const dh = `${Math.ceil(dr.height)}px`;
      if (dh !== lastDock) { lastDock = dh; m.style.setProperty('--cn-dock', dh); }
      const row = Math.max(floor, Math.floor(free / 5)), rh = `${row}px`;
      if (rh !== lastRow || !b.style.getPropertyValue('--row-fit')) { lastRow = rh; b.style.setProperty('--row-fit', rh); b.toggleAttribute('data-tight', row < ROW_TIGHT); }
    };
    fit();
    // перший вимір буває до шрифтів і до того, як док набрав висоту: ще раз наступним кадром і коли шрифти готові
    const raf = requestAnimationFrame(fit);
    document.fonts?.ready.then(fit);
    // кадром пізніше: запис у стиль прямо з ResizeObserver міняв би розмір того, за ким він стежить
    let late = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(late); late = requestAnimationFrame(fit); });
    if (mainRef.current) ro.observe(mainRef.current);
    if (dockRef.current) ro.observe(dockRef.current);
    addEventListener('resize', fit);
    return () => { dead = true; cancelAnimationFrame(raf); cancelAnimationFrame(late); ro.disconnect(); removeEventListener('resize', fit); };
  }, [docked, key]);   // «Ще раз» міняє ролі, а з ними й висоту дока: новий рядок у тому самому кадрі
}

/** Чип перелітає на нову плитку, коли гравець передумав: React ставить новий вузол в іншу плитку, тож FLIP від того, де чип лежав на старій
 *  (місце відносно плитки: рядок поля міг змінитись). */
export function useChips(boardRef: RefObject<HTMLElement | null>, marks: View['marks'], tree: unknown) {
  const key = Object.entries(marks).sort().map(([k, x]) => `${k}:${x}`).join(',');
  const chips = useRef(new Map<string, { i: number; x: number; y: number }>());
  useLayoutEffect(() => {
    const next = new Map<string, { i: number; x: number; y: number }>(), moves: [HTMLElement, number, number][] = [];
    for (const el of boardRef.current?.querySelectorAll<HTMLElement>('.marks .av[data-id]') ?? []) {
      const t = el.closest<HTMLElement>('.tile')!, i = Number(t.dataset.i), r = el.getBoundingClientRect(), b = t.getBoundingClientRect(), was = chips.current.get(el.dataset.id!);
      if (was && was.i !== i) {
        const o = boardRef.current!.children[was.i].getBoundingClientRect();
        moves.push([el, o.left + was.x, o.top + was.y]);
      }
      next.set(el.dataset.id!, { i, x: r.left - b.left, y: r.top - b.top });
    }
    chips.current = next;
    for (const [el, left, top] of moves) flipFrom(el, { left, top }, 420);
  }, [key, tree]);
}

/** Поле одним Tab-зупином (spec 4.10): roving tabindex, стрілки по сітці, Space ставить чип чи задумує (рідний click кнопки),
 *  Enter на своїй позначеній плитці (mine, поки я відгадую) відкриває її. */
export function boardKeys(tileAt: (i: number) => HTMLElement | undefined, mine: number | null, reveal: () => void) {
  return (e: KeyEv<HTMLDivElement>) => {
    const i = Number((e.target as HTMLElement).dataset.i);
    if (Number.isNaN(i) || e.nativeEvent.isComposing) return;
    // з модифікаторами дошка не ходить і не відкриває (Alt+← це «Назад» браузера); Enter з ними й рідного кліку не робить
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const n = gridStep(i, e.key);
      if (n !== null) tileAt(n)?.focus();
    } else if (e.key === 'Enter' && (e.repeat || i === mine)) {
      e.preventDefault();
      if (!e.repeat) reveal();
    }
  };
}

/** E: «Завершити хід» (spec 4.9); keyAction не ловить у полях вводу і з модифікаторами. */
export function useEndKey(mainRef: RefObject<HTMLElement | null>, end: () => unknown) {
  const cur = useRef(end);
  cur.current = end;
  useEffect(() => {
    // не за модальним діалогом (профіль, меню) і не в грі під inert: слухач на window inert не зупиняє
    const k = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || keyAction(e) !== 'endTurn') return;
      if (document.querySelector('dialog:modal') || mainRef.current?.closest('[inert]')) return;
      cur.current();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
}

/** Лиця поля (deal.ts Face). */
export const facesOf = (v: View): Face[] => v.board.map((t) => [t.by !== null ? `is-${t.key}` : t.key ? `k-${t.key}` : '', tileWord(t.word)]);
