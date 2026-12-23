// Сокет кімнати (spec v2 2.9, 4.2; v1 3.4, 3.5): /ws?room=CODE, welcome, room.state, ack, hb, bye,
// send() з id і обіцянкою ack, перепідключення з backoff, watchdog, visibilitychange, online, pageshow, перевірка build.
import { rebase } from '../shared/attention.ts';
import { reader } from '../shared/delta.ts';
import { play } from '../shared/audio.ts';
import { isCode } from '../shared/text.ts';
import { CLOSE, type ClientMsg, type Profile, type ProfileUpdate, type RoomView, type ServerMsg } from '../shared/protocol.ts';
import * as chat from './chat.ts';
import { skewClock } from './clock.ts';
import { arrivals } from './presence.ts';
import { get, reloadable, set, unpeek, type State } from './store.ts';

declare const __BUILD__: string;

export type Ack = { ok: true } | { ok: false; code: string };
type Out = Exclude<ClientMsg, { t: 'hb' }>;
type NoId<T> = T extends unknown ? Omit<T, 'id'> : never;

const BACKOFF = [300, 1000, 2000, 4000];
const RESTART = 500;          // 1012: сервер перезапускається
const WATCHDOG = 60_000;      // без жодного повідомлення: half-open після сну телефона
const STALE = 30_000;         // повернення у вкладку з таким мовчанням перепідключає одразу
const OFFLINE_AFTER = 1500;   // смуга зв’язку
const BACK = 1200;            // м’ятна смуга після повернення зв’язку
const RESTART_AFTER = 10_000; // після bye: заміна контейнера займає 2–3 с, тривога лише якщо сервер не повернувся
const ACK_TIMEOUT = 5000;
const LIMIT_RETRY = 60_000;   // 4430: вікно ліміту кодів сервера
const FLOOD_RETRY = 5000;     // 4429: пауза, щоб справді зламаний клієнт не крутився в петлі
const FINAL: number[] = [CLOSE.NO_PROFILE, CLOSE.KICKED, CLOSE.NO_ROOM, CLOSE.BAD_MSG, CLOSE.FULL];

let ws: WebSocket | null = null;
/** Сесія в підготовці (екран кімнати). */
const setupOf = (s: NonNullable<RoomView['session']>) => (s.view as { phase?: unknown }).phase === 'setup';
let tries = 0, seq = 0, heard = 0, stopped = true, stale = false, first = true, build = '';
const clock = skewClock();   // зсув годинника від серверного, найменший зразок сокета (clock.ts)
let fresh = false;   // welcome (новий сокет або злиття гостя з акаунтом, тоді й новий me): перший знімок після нього «твій хід» не сигналить
let retry: ReturnType<typeof setTimeout> | undefined, dog: ReturnType<typeof setTimeout> | undefined, dark: ReturnType<typeof setTimeout> | undefined;
let calm: ReturnType<typeof setTimeout> | undefined, mint: ReturnType<typeof setTimeout> | undefined;
const pending = new Map<string, { done: (a: Ack) => void; timer: ReturnType<typeof setTimeout> }>();
const afterRev: { rev: number; done: (a: Ack) => void }[] = [];

/** Моя правка профілю, якої сервер ще не підтвердив (Profile.tsx). Доти профіль із сокета (кожна зміна на будь-якому пристрої,
 *  і луна власної) чекає в server, щоб старіший не відкотив її. echo: відправлене, чия луна ще не дійшла. Сокет буває повільніший
 *  за відповідь POST, а профілі шле в порядку сервера: усе, що прийшло перед луною, старіше за відправлене. */
export const edit = { mine: null as ProfileUpdate | null, server: null as Profile | null, echo: null as ProfileUpdate | null };
const sig = ({ name, avatar: a }: ProfileUpdate) => JSON.stringify([name, a.c, a.s, a.p]);
function own(me: Profile): Profile {
  const now = get().me;
  if (edit.echo && sig(edit.echo) === sig(me)) edit.echo = null;
  if (!now || !edit.mine && !edit.echo) return me;
  if (edit.mine) edit.server = me;
  return { ...me, name: now.name, avatar: now.avatar };
}

type Early = { id: string; ws: WebSocket; queue: [string, number][] };
function takeEarly() {
  const early = (window as Window & { kbSocket?: () => Early }).kbSocket?.();
  if (!early) return;
  if (early.id === get().id && early.ws.readyState <= WebSocket.OPEN) return early;
  early.ws.close();
}

/** Відкриває сокет; старий закривається без обробників, тож запізнілий знімок «зомбі» не перетре свіжий. */
export function connect() {
  stopped = false;
  clearTimeout(retry);
  drop();
  if (get().back) set(noBack());   // зв’язок знову рветься посеред м’ятної смуги: вона ховається одразу
  first = true;   // перший знімок нового сокета без руху: хто прийшов, поки зв’язку не було, просто вже сидить
  clock.reset();
  const early = takeEarly();
  const s = early?.ws ?? new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${get().id}&v=2`);
  const read = reader();
  ws = s;
  heard = Date.now();
  watch();
  soonOffline();
  s.onopen = () => { tries = 0; };
  s.onmessage = (e) => {
    if (ws !== s) return;
    const m = read(JSON.parse(String(e.data)) as ServerMsg);
    if (m) onMessage(m);
    else connect();
  };
  s.onclose = (e) => { if (ws === s) onClose(e.code, e.reason); };
  // За час завантаження могли змінитися гра або роль. У React віддаємо лише останній
  // відновлений знімок, а годиннику зараховуємо час прийому, без очікування JS.
  if (early) {
    let latest: RoomView | null = null;
    for (const [data, at] of early.queue) {
      const m = read(JSON.parse(data) as ServerMsg);
      if (!m || m.t === 'bye') return connect();
      if (m.t === 'room.state') { latest = { ...m.room, now: m.room.now + Date.now() - at }; continue; }
      if (m.t === 'welcome') { latest = null; m.now += Date.now() - at; }
      onMessage(m);
    }
    early.queue.length = 0;
    if (latest) onMessage({ t: 'room.state', room: latest });
  }
}

/** Гість чекає злиття з акаунтом (вхід Google посеред партії): будь-який HTTP-запит цього браузера дає серверу злити його й видати
 *  sid акаунта (main.ts identify). Сокет тоді отримує новий welcome з me акаунта, перепідключатися не треба. Партія ще йде:
 *  сервер знову відкладе, і наступну спробу дасть повідомлення merge, коли вона скінчиться. */
let merging = false;
async function merge() {
  if (merging) return;
  merging = true;
  try { await fetch(`/api/boot?room=${encodeURIComponent(get().id)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) }); } catch { /* мережа: спробуємо з наступним welcome */ }
  merging = false;
}

function drop() {
  if (ws) {
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    ws = null;
  }
  for (const [id, p] of pending) { clearTimeout(p.timer); p.done({ ok: false, code: 'OFFLINE' }); pending.delete(id); }
  for (const w of afterRev.splice(0)) w.done({ ok: true });
}

/** Смуга «Немає зв’язку» і запечатані кнопки лише після 1.5 с без знімка, щоб швидкий reconnect не блимав;
 *  під час рестарту (bye) лише після 10 с, а доти тиха іскра. */
function soonOffline() {
  if (dark === undefined && !get().offline) {
    dark = setTimeout(() => { dark = undefined; set({ offline: true, restarting: false, ...noBack() }); }, get().restarting ? RESTART_AFTER : OFFLINE_AFTER);
  }
}
/** Зв’язок знову пропав чи сервер прощається: м’ятна смуга не дограє поверх. */
function noBack() {
  clearTimeout(mint);
  return { back: false };
}

function backOnline() {
  clearTimeout(dark);
  dark = undefined;
  if (get().restarting) set({ restarting: false });
}

function watch() {
  clearTimeout(dog);
  dog = setTimeout(connect, WATCHDOG);
}

function onMessage(m: ServerMsg) {
  heard = Date.now();
  watch();
  switch (m.t) {
    case 'welcome':
      stale = m.build !== __BUILD__;
      build = m.build;
      fresh = true;
      edit.echo = null;   // луна могла загубитися зі старим сокетом
      set({ me: own(m.me), limited: false, acct: m.acct && (get().acct ?? 0) + 1, ...skew(m.now) });
      if (m.pending) void merge();
      break;
    case 'me':
      set({ me: own(m.me) });
      break;
    case 'friends':
      set({ acct: (get().acct ?? 0) + 1 });
      break;
    case 'merge':
      void merge();
      break;
    case 'room.state': {
      const live = !fresh && !first;   // знімок того самого сокета: його зміна це подія, яку чути
      if (fresh) rebase();
      fresh = false;
      backOnline();
      // хто прийшов, тримається 1.5 с: наступний знімок (зміна профілю, вибір гри) не обриває рух посередині,
      // а після паузи «← Кімната» поверх сесії не повторює його
      const was = get().room?.session, now = m.room.session;
      const still = first, came = first ? [] : arrivals(get().room, m.room), renew = first || came.length > 0;
      if (renew) clearTimeout(calm);
      if (came.length) calm = setTimeout(() => set({ arrived: [] }), 1500);
      const arrived = first ? [] : [...get().arrived.filter((id) => !came.includes(id)), ...came];   // останній у кінці: його колір на плитці
      first = false;
      // повернення після «Немає зв’язку» (не тихий рестарт): смуга 1.2 с м’ятна з галочкою й ховається
      const back = get().offline;
      if (back) {
        clearTimeout(mint);
        mint = setTimeout(() => set({ back: false }), BACK);
      }
      // перший знімок нового сокета міняє екран без переходу (гра скінчилась, поки зв’язку не було)
      set({ ...track(get().room, m.room), room: m.room, offline: false, ...(back ? { back } : {}), ...(renew ? { arrived } : {}) }, still);
      // звук столу (audio.ts): партія почалась (з підготовки чи «Ще раз») це роздача; прихід гостя мовчить, його видно в смузі
      if (live && now && !setupOf(now) && (!was || was.id !== now.id || setupOf(was) || was.match !== now.match)) play('shuffle');
      for (let i = afterRev.length - 1; i >= 0; i--) if (m.room.rev >= afterRev[i].rev) afterRev.splice(i, 1)[0].done({ ok: true });
      maybeReload();
      break;
    }
    case 'ack': {
      const p = pending.get(m.id);
      if (!p) break;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (!m.ok) p.done({ ok: false, code: m.code });
      // Кнопка відпускає очікування, коли знімок уже має rev дії (v1 3.4): ack приходить раніше за room.state
      else if ((get().room?.rev ?? -1) >= m.rev) p.done({ ok: true });
      else afterRev.push({ rev: m.rev, done: p.done });
      break;
    }
    case 'hb':
      { const k = skew(m.now); if (k.skew !== undefined) set(k); }
      ws?.send(JSON.stringify({ t: 'hb' } satisfies ClientMsg));   // сервер рве сокет без вхідних 60 с
      break;
    case 'chat.history':
      chat.history(m.lines);
      break;
    case 'chat':
      chat.line(m.line);
      break;
    case 'react':
      chat.react(m.by, m.e, m.to);
      break;
    case 'status.all':
      chat.statusAll(m.all);
      break;
    case 'status':
      if (m.by !== get().me?.id) chat.status(m.by, m.s);
      break;
    case 'want':
      chat.setWant(m.key, m.all, m.games);
      break;
    case 'bye':
      clearTimeout(dark);   // таймер 1.5 с від можливого попереднього обриву поступається запасу рестарту
      dark = undefined;
      set({ restarting: true, ...noBack() });
      // дедлайн 10 с і перепідключення не чекають close: без нього (напіввідкрите з’єднання) інакше лише watchdog за 60 с.
      // Звичайно далі 1012, і onClose ставить ту саму спробу за 500 мс замість цієї
      soonOffline();
      clearTimeout(retry);
      retry = setTimeout(connect, RESTART);
      break;
  }
}

function onClose(code: number, why: string) {
  ws = null;
  drop();
  if (get().back) set(noBack());
  if (code === CLOSE.LIMIT) {   // ліміт кодів до welcome: не ламаний клієнт, а чужий перебір з тієї самої IP
    backOnline();
    set({ limited: true });
    clearTimeout(retry);
    clearTimeout(dog);   // інакше watchdog (теж 60 с) відкрив би другий сокет поруч зі спробою
    retry = setTimeout(connect, LIMIT_RETRY);
    return;
  }
  if (FINAL.includes(code)) {
    stopped = true;
    clearTimeout(dog);
    backOnline();
    if (code === CLOSE.KICKED) return void location.replace(why === 'left' ? '/' : '/?out=1');   // прибраному головна скаже, що сталося, а не мовчки покаже порожній слот
    if (code === CLOSE.NO_ROOM) return void location.replace(`/?gone=${isCode(get().id) ? get().id : ''}`);
    // посадку теж скасовує; кешована кімната йде разом із профілем, інакше крок профілю тримав би увагу сесії й Wake Lock
    if (code === CLOSE.NO_PROFILE) return set({ me: null, room: null, peek: null, arrived: [], landing: false, offline: false });
    if (code === CLOSE.FULL) return set({ full: true });
    return set({ offline: true, ...noBack() });   // 4400: клієнт зламаний, не перепідключаємось (v1 3.4)
  }
  soonOffline();
  clearTimeout(retry);
  // без мережі спроби лише сиплють помилками в консоль: повертає слухач online (і watchdog, якщо події не буде)
  if (navigator.onLine === false) return;
  // поки сервер піднімається, сокет закривається 1006, а не 1012: кожні 500 мс, щоб повернутися за пів секунди, а не за backoff
  // 4429 дає й звичайний клієнт: тапи, що накопичились у завислій мережі, приходять разом. Черга не перевідправляється
  retry = setTimeout(connect, code === CLOSE.FLOOD ? FLOOD_RETRY : code === 1012 || get().restarting ? RESTART : (BACKOFF[tries++] ?? 5000 + Math.random() * 1000));
}

/** Повідомлення з id; обіцянка ack. Без сокета одразу OFFLINE, без відповіді 5 с TIMEOUT. Після обриву не перевідправляємо.
 *  Відтоді не прийшло взагалі нічого: з’єднання напіввідкрите, і новий сокет не чекає 60 с watchdog. */
export function send(m: NoId<Out>): Promise<Ack> {
  if (ws?.readyState !== WebSocket.OPEN) return Promise.resolve({ ok: false, code: 'OFFLINE' });
  const id = String(++seq), s = ws, at = Date.now();
  s.send(JSON.stringify({ ...m, id }));
  return new Promise((done) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      done({ ok: false, code: 'TIMEOUT' });
      if (ws === s && heard < at) connect();
    }, ACK_TIMEOUT);
    pending.set(id, { done, timer });
  });
}

// ---------- поверх сесії ----------
/** Нова сесія, кінець сесії, нова партія чи вихід з підсумків скидають «дивлюсь на кімнату» (store.ts unpeek). */
function track(prev: RoomView | null, next: RoomView): Partial<State> {
  return { ...(unpeek(prev, next) ? { peek: null } : {}), ...skew(next.now) };
}

/** Зсув годинника з now сервера (welcome, знімок, heartbeat): найменший зразок сокета за 2 хв (clock.ts). У стор лише зміна від 100 мс,
 *  інакше кожен трохи швидший знімок перезаводив би таймер хвилин пігулки. */
function skew(now: number): Partial<State> {
  const k = clock.see(now);
  return k !== null && Math.abs(k - get().skew) >= 100 ? { skew: k } : {};
}

// ---------- версія і повернення у вкладку ----------
/** Нова збірка: перезавантаження лише в кімнаті (підготовка гри) або в прихованій вкладці (v1 3.4, store.ts reloadable). */
function maybeReload() {
  if (!stale || !reloadable(get().room, document.hidden)) return;
  // раз на збірку сервера: якщо й після перезавантаження збірки різняться (кеш посередника), не крутимось у петлі
  try {
    if (sessionStorage.getItem('korobka:reload') === build) return;
    sessionStorage.setItem('korobka:reload', build);
  } catch { return; }
  location.reload();
}

function wake() {
  // телефон, що прокинувся, шле visibilitychange, online і pageshow разом: сокет, що вже з’єднується, не рвемо
  if (stopped || ws?.readyState === WebSocket.CONNECTING) return;
  if (ws?.readyState !== WebSocket.OPEN || Date.now() - heard > STALE) connect();
}
addEventListener('online', wake);
// Мережа зникла: сокет, найімовірніше, мертвий, тож одразу на backoff і рядок зв’язку замість 60 с watchdog
addEventListener('offline', () => { if (!stopped) connect(); });
addEventListener('pageshow', (e) => { if (e.persisted) wake(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) maybeReload();
  else wake();
});
