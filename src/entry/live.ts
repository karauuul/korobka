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
  let ws: WebSocket | null = null, tries = 0, stopped = false, lastSig = '', heard = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function open() {
    clearTimeout(retry);
    if (stopped || ws) return;
    const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${encodeURIComponent(id)}&home=1&signals=1`);
    ws = s;
    heard = Date.now();
    let last: string | null | undefined;
    s.onopen = () => { tries = 0; };
    s.onmessage = (e) => {
      if (ws !== s) return;
      heard = Date.now();
      const m = JSON.parse(String(e.data)) as ServerMsg;
      if (m.t === 'hb') s.send(JSON.stringify({ t: 'hb' } satisfies ClientMsg));   // сервер рве сокет без вхідних 60 с
      else if (m.t === 'gather') on.enter();
      else if (m.t === 'bye') { drop(); retry = setTimeout(open, 600); }
      else if (m.t === 'merge') on.changed();
      else if (m.t === 'home' || m.t === 'room.state') {
        // Старий сервер ще шле повні знімки. Перший кадр після відкриття не тягне з головної назад у гру.
        let key: string | null;
        if (m.t === 'home') key = m.match;
        else {
          const now = m.room.session, k = sig(m.room);
          if (last !== undefined && k === lastSig) return;
          lastSig = k;
          key = now && !setupOf(now) ? `${now.id}:${now.match}` : null;
        }
        if (last !== undefined && key && last !== key) on.enter();
        else on.changed();
        last = key;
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
  function fresh() {
    if (ws && Date.now() - heard > 60000) { drop(); open(); }
    return ws?.readyState === WebSocket.OPEN;
  }
  const vis = () => { if (!document.hidden && !fresh() && !ws) { tries = 0; open(); } };
  // bfcache: сторінка з відкритим сокетом туди не потрапляє, тож закриваємо, а повернення відкриває знову
  const hide = () => { clearTimeout(retry); drop(); };
  const show = (e: PageTransitionEvent) => { if (e.persisted && !stopped) open(); };
  document.addEventListener('visibilitychange', vis);
  addEventListener('online', vis);
  addEventListener('pagehide', hide);
  addEventListener('pageshow', show);
  open();
  return { fresh, close() {
    stopped = true;
    clearTimeout(retry);
    drop();
    document.removeEventListener('visibilitychange', vis);
    removeEventListener('online', vis);
    removeEventListener('pagehide', hide);
    removeEventListener('pageshow', show);
  } };
}
