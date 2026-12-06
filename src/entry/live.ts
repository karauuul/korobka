// Сокет кімнати з головної (decisions-log 2026-12-06): головна учасника теж «у кімнаті». Сервер рахує її присутньою (не сіра,
// корона не тікає, у лобі за столом), шле зміни кімнати (вибір гри, хто прийшов) і «усі в кімнату», коли той, хто керує, тисне
// «Грати» чи партія починається. Дані головна й далі бере з boot: знімок тут лише каже, що щось змінилось.
import { CLOSE, type ClientMsg, type RoomView, type ServerMsg } from '../shared/protocol.ts';

type Hooks = {
  /** Кімната змінилась (гра, люди, корона): головна перечитує boot. */
  changed(): void;
  /** Партія почалась або той, хто керує, натиснув «Грати»: усі в кімнату. */
  enter(): void;
  /** Сокет закрито назавжди (прибрали, кімната закрилась, профілю немає): головна перечитує boot. */
  gone(): void;
};

const FINAL: number[] = [CLOSE.NO_PROFILE, CLOSE.KICKED, CLOSE.NO_ROOM, CLOSE.BAD_MSG, CLOSE.FULL, CLOSE.FLOOD];
const BACKOFF = [500, 1500, 3000, 6000];
const setupOf = (s: NonNullable<RoomView['session']>) => (s.view as { phase?: unknown }).phase === 'setup';

/** Що з кімнати бачить головна: зміна цього підпису перечитує boot. */
const sig = (r: RoomView) => JSON.stringify([r.pick, r.hostId, r.ownerId, r.members.map((m) => [m.id, m.online, m.name, m.avatar, m.wins]),
  r.session && [r.session.id, r.session.match, setupOf(r.session), r.session.matchEndedAt]]);

export function linkRoom(id: string, on: Hooks) {
  let ws: WebSocket | null = null, tries = 0, stopped = false, last: RoomView | null = null, lastSig = '';
  let retry: ReturnType<typeof setTimeout> | undefined;

  function open() {
    clearTimeout(retry);
    if (stopped || ws) return;
    const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${encodeURIComponent(id)}&home=1`);
    ws = s;
    let first = true;
    s.onopen = () => { tries = 0; };
    s.onmessage = (e) => {
      if (ws !== s) return;
      const m = JSON.parse(String(e.data)) as ServerMsg;
      if (m.t === 'hb') s.send(JSON.stringify({ t: 'hb' } satisfies ClientMsg));   // сервер рве сокет без вхідних 60 с
      else if (m.t === 'gather') on.enter();
      else if (m.t === 'bye') { drop(); retry = setTimeout(open, 600); }
      else if (m.t === 'room.state') {
        const was = last?.session, now = m.room.session, k = sig(m.room);
        // партія почалась на очах цього сокета (з підготовки, «Ще раз», нова сесія): усі за стіл. Перший знімок нового сокета
        // не рахується: хто пішов на головну посеред партії, назад не затягується
        const started = !first && !!now && !setupOf(now) && (!was || was.id !== now.id || setupOf(was) || was.match !== now.match);
        last = m.room;
        if (started) on.enter();
        // і перший знімок: між boot сторінки й відкриттям сокета хтось міг зайти чи гра змінитись
        else if (k !== lastSig) on.changed();
        lastSig = k;
        first = false;
      }
    };
    s.onclose = (e) => {
      if (ws !== s) return;
      ws = null;
      if (FINAL.includes(e.code)) { stopped = true; on.gone(); return; }
      if (!document.hidden) retry = setTimeout(open, BACKOFF[Math.min(tries++, BACKOFF.length - 1)]);
    };
  }
  function drop() {
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    ws = null;
  }
  // схована вкладка тримає сокет, доки його не вб’є сама система (телефон); повернення відкриває знову, якщо його немає
  const vis = () => { if (!document.hidden && !ws) { tries = 0; open(); } };
  // bfcache: сторінка з відкритим сокетом туди не потрапляє, тож закриваємо, а повернення відкриває знову
  const hide = () => { clearTimeout(retry); drop(); };
  const show = (e: PageTransitionEvent) => { if (e.persisted && !stopped) open(); };
  document.addEventListener('visibilitychange', vis);
  addEventListener('pagehide', hide);
  addEventListener('pageshow', show);
  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    drop();
    document.removeEventListener('visibilitychange', vis);
    removeEventListener('pagehide', hide);
    removeEventListener('pageshow', show);
  };
}
