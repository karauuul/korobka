// Аркуш підсумків партії, один на всі ігри (council-12, хвиля 2): виїжджає знизу над живим столом, не модальний, ручка згортає
// його до рядка. Заголовок (команда чи переможець своїм кольором), рядок фактів, слот вирішального моменту гри, переможці
// картками свого кольору з «+1», кубком і серією, решта рядком. Дії лише в того, хто керує (spec 2.7); решта бачить, хто вирішує.
// live: кінець прийшов наживо (рух), rise: аркуш виїжджає сам, переможці сідають по черзі, at: коли аркуш на місці (мс),
// fly: аватари з іменами переходу між екранами (shared/vt.ts), лише коли їх не несе власний рух аркуша.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { GAMES, type GameId } from '../games/meta.ts';
import type { MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { streaks } from '../shared/evening.ts';
import { S } from '../shared/strings/index.ts';
import { Av, Nick, cls, who } from './ui.tsx';
import { AGAIN, sendWant, useWant, type Vote } from './chat.ts';
import { PLAYABLE } from './games.ts';
import { Evening } from './Evening.tsx';
import { Rail } from './Throw.tsx';
import '../styles/results.css';

/** Кінець прийшов наживо (фаза стала over на цьому екрані, не перший знімок): true на ms, поки йде рух аркуша. */
export function useEnding(over: boolean, ms = 4200) {
  const was = useRef(over);
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    if (was.current === over) return;
    was.current = over;
    setOn(over);
  }, [over]);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [on]);
  return on;
}

/** Список, з якого той, хто пішов, ще ms лишається з out: вихід дзеркалить вхід (аватар вистрибує з гнізда). Порядок входу. */
function useLeaving(ids: UserId[], ms: number) {
  const [gone, setGone] = useState<UserId[]>([]);
  const prev = useRef(ids), timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useLayoutEffect(() => {
    const left = prev.current.filter((id) => !ids.includes(id));
    prev.current = ids;
    if (!left.length) return;
    setGone((g) => [...g.filter((id) => !ids.includes(id)), ...left]);
    timers.current.push(setTimeout(() => setGone((g) => g.filter((id) => !left.includes(id))), ms));
  }, [ids.join()]);
  return [...ids.map((id) => ({ id, out: false })), ...gone.filter((id) => !ids.includes(id)).map((id) => ({ id, out: true }))];
}

/** Що в людини поруч з ніком: слово («Хто я?»), гаманець чи очки, картинка (маска), око того, хто підказував. Вигляд дає аркуш. */
export type Extra = { word?: string | null; pts?: ReactNode; art?: ReactNode; capt?: boolean };
/** Гра дає дані, а не розмітку: плакат, картки й рядки малює аркуш (винятком move: своя картинка вирішального ходу). */
export type ResultsProps = {
  id: string;                                   // id заголовка (і префікс опису): cn-res, wh-res…
  room: RoomView; me: UserId;
  winners: UserId[]; rest: UserId[];
  title?: string;                               // команда або що писати, коли ніхто не виграв; типово ніки переможців
  tone?: 'a' | 'b';                             // виграла команда; без неї один переможець дає колір своєї фішки
  over?: string;                                // над заголовком, коли переможця немає (типово «Кінець»)
  sub?: ReactNode;                              // рядок фактів під заголовком
  fact?: string;                                // те саме словами: хвіст згорнутого рядка (типово sub, якщо це рядок)
  of?: (p: UserId) => Extra;                    // дані кожного за столом
  describe?: string;                            // опис для скрінрідера (вирішальний хід словами)
  move?: ReactNode;                             // вирішальний момент картинкою (Кодові імена); скрінрідеру його каже describe
  last?: { word: string; text: string };        // або словом і рядком (Змовник: слово раунду, хто змовник і чи піймали)
  msg?: string | null;                          // відмова «Ще раз» чи «До кімнати»
  sealed?: boolean;
  back: { label: string; onClick: () => void }; // другорядна дія того, хто керує
  again: { label: string; onClick: () => void };
  next: (game: GameId) => void;                 // той, хто керує: одразу лобі іншої гри
  live: boolean; rise: boolean; at: number; fly: boolean;
};

export function Results(p: ResultsProps) {
  const { room, me, live, rise, at, fly } = p;
  // фокус на заголовок аркуша й далі в порядку сторінки: модальності немає, стіл під аркушем живий
  const head = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  const [folded, setFolded] = useState(false);
  // підсумки це знімок кінця партії: хто вийшов з кімнати після нього, лишається тут з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const here = (id: UserId) => room.members.find((m) => m.id === id);
  const whom = (id: UserId) => here(id) ?? seen.current.get(id);
  const isHost = room.hostId === me, host = here(room.hostId);
  const won = p.winners.length > 0, label = won ? S.resWin : p.over ?? S.resOver;
  const title = p.title ?? p.winners.flatMap((id) => whom(id)?.name ?? []).join(', ');
  const solo = !p.tone && p.winners.length === 1 ? whom(p.winners[0]) : undefined;
  const fact = p.fact ?? (typeof p.sub === 'string' ? p.sub : '');
  const line = [label, (won || !fact) && title, fact].filter(Boolean).join(' · ');
  const tone = p.tone && `is-${p.tone}`;
  // «Ще раз» спільним жестом: гості на зв’язку голосують, у кнопці того, хто керує, гнізда за їх числом, аватар застрибує в гніздо
  const key = room.session ? `${room.session.id}:${room.session.match}` : '';
  const guests = [...p.winners, ...p.rest].filter((id) => id !== room.hostId && here(id)?.online);
  const votes = useWant(key), mine = votes[me];
  const wants = Object.keys(votes).filter((id) => votes[id] === AGAIN && guests.includes(id));   // за чергою голосів
  const vote = (v: Vote) => { sendWant(key, me, mine === v ? undefined : v); };   // одразу під пальцем; відмова сервера поверне голос назад
  // інші ігри плитками: гість (і глядач) голосує, той, хто керує, одним тапом веде всіх у лобі цієї гри
  const others = PLAYABLE.filter((g) => g !== room.session?.game);
  const fans = (g: GameId) => room.members.filter((m) => m.online && m.id !== room.hostId && votes[m.id] === g);
  const socks = useLeaving(wants, 280);
  // серія з історії вечора: партія, що щойно скінчилась, у ній уже є (сервер пише її в мить over)
  const streak = streaks(room.evening);
  const badge = (id: UserId, m: MemberView) => (
    <span className="av-wrap">
      <Av a={m.avatar} me={id === me} className={m.online ? undefined : 'is-away'} vt={fly ? id : undefined} {...who(id)} />
      {id === room.hostId && <span className="host" role="img" aria-label={S.resHostBy(m.name)} title={S.resHostBy(m.name)}><i className="i i-crown" /></span>}
      {p.of?.(id).capt && <span className="capt" role="img" aria-label={S.cnGives} title={S.cnGives}><i className="i i-eye" /></span>}
    </span>
  );
  return (
    // sealed: аркуш у дереві гри, тож inert предка його вже запечатує; атрибут тут для певності
    <dialog open className={cls('res glass', folded && 'is-folded', live && 'is-live', rise && 'is-rise')} style={{ '--res-at': `${at}ms` } as CSSProperties} inert={p.sealed}
      aria-labelledby={p.id} aria-describedby={p.describe ? `${p.id}-fin` : undefined}>
      <button className="res__handle" type="button" aria-expanded={!folded} aria-controls={`${p.id}-in`} onClick={() => setFolded((f) => !f)}>
        <i className="res__grip" aria-hidden="true" />
        <span className="t-label res__lab" aria-hidden="true">{label}</span>
        <span className="res__line">{line}</span>
      </button>
      <div className="res__in" id={`${p.id}-in`} inert={folded}>
        <div className="res__body">
          <div className="res__top">
            <h1 className={cls('res__t', tone)} style={solo && { color: `var(--av-${solo.avatar.c})` }} id={p.id} tabIndex={-1} ref={head}>{title}</h1>
            {p.describe && <p className="sr-only" id={`${p.id}-fin`}>{p.describe}</p>}
            {p.sub && <p className="res__s">{p.sub}</p>}
            <Rail actor={p.winners.find((id) => id !== me) ?? null} compact />
          </div>
          {p.move && <div className="res__move" aria-hidden="true">{p.move}</div>}
          {p.last && <p className="res__fact"><b className="res__fact-w">{p.last.word}</b><span className="nw">{p.last.text}</span></p>}
          {p.winners.length > 0 && (
            <ul className={cls('res__win', tone)} aria-label={label}>
              {p.winners.map((id, i) => {
                const m = whom(id), x = p.of?.(id);
                return m && (
                  <li key={id} className={id === me ? 'is-me' : undefined} style={{ '--i': i } as CSSProperties} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>
                    {(streak[id] ?? 0) >= 2 && <span className="streak" role="img" aria-label={S.streakN(streak[id])}><i className="i i-flame" />{streak[id]}</span>}
                    {badge(id, m)}
                    <span className="res__n"><Nick name={m.name} /></span>
                    {x?.word && <span className="res__word">{x.word}</span>}
                    {(x?.art || x?.pts !== undefined) && <span className="res__x">{x.art && <span className="res__art">{x.art}</span>}{x.pts}</span>}
                    <span className="res__w" role="img" aria-label={`+1, ${S.winsN(m.wins)}`}><span className="delta">+1</span><span className="res__cup"><i className="i i-cup" /><span className="res__cn">{m.wins}</span></span></span>
                  </li>
                );
              })}
            </ul>
          )}
          {p.rest.length > 0 && (
            <div className="res__rest">
              {p.rest.map((id) => {
                const m = whom(id), x = p.of?.(id);
                return m && <span key={id} className="who"><Av a={m.avatar} me={id === me} className={m.online ? undefined : 'is-away'} vt={fly ? id : undefined} {...who(id)} />
                  <span className="who__n"><Nick name={m.name} /></span>
                  {x?.word && <span className="res__word is-rest">{x.word}</span>}
                  {x?.pts !== undefined ? <span className="res__pts">{x.pts}</span> : !x?.word && <span className="cup" role="img" aria-label={S.winsN(m.wins)}><i className="i i-cup" />{m.wins}</span>}</span>;
              })}
            </div>
          )}
        </div>
        <div className="res__foot">
          {/* відмова «Ще раз» чи «До кімнати» (без зв’язку, без відповіді): тут, біля кнопок, а не під аркушем */}
          <p className="res__msg" role="status">{p.msg}</p>
          {others.length > 0 && (
            <div className="res__next" role="group" aria-label={S.resNext}>
              {others.map((g) => {
                const all = fans(g);
                return (
                  <button key={g} className="res__game" type="button" aria-pressed={isHost ? undefined : mine === g} style={{ '--f': GAMES[g].paint.face, '--e': GAMES[g].paint.edge } as CSSProperties}
                    aria-label={all.length ? `${S.title(g)}, ${S.resFans(all.length)}` : undefined} onClick={() => (isHost ? p.next(g) : vote(g))}>
                    {S.title(g)}
                    {all.length > 0 && <span className="res__fans" aria-hidden="true" style={{ '--n': all.length } as CSSProperties}>{all.map((m) => <Av key={m.id} a={m.avatar} />)}</span>}
                  </button>
                );
              })}
              <Evening room={room} className="res__game res__eve" />
            </div>
          )}
          <div className="res__cta">
            {isHost
              ? <>
                  {/* місця ті самі, що в доці гри: другорядна ліворуч, головна праворуч */}
                  <button className="btn btn--secondary btn--lg" type="button" onClick={p.back.onClick}>{p.back.label}</button>
                  <button className={cls('btn btn--primary btn--lg res__again', guests.length > 0 && wants.length === guests.length && 'is-all')} type="button" onClick={p.again.onClick}
                    aria-describedby={guests.length ? `${p.id}-want` : undefined}>
                    <i className="i i-play" />{p.again.label}
                    {guests.length > 0 && <span className="res__socks" aria-hidden="true" style={{ '--n': guests.length } as CSSProperties}>
                      {guests.map((_, i) => { const s = socks[i], m = s && here(s.id); return <span key={i} className="res__sock">{m && <Av key={s.id} a={m.avatar} className={s.out ? 'is-out' : undefined} />}</span>; })}
                    </span>}
                  </button>
                  {guests.length > 0 && <span className="sr-only" id={`${p.id}-want`}>{S.resWants(wants.length, guests.length)}</span>}
                </>
              : <>
                  {host && <span className="hold res__hold"><span className="av-wrap"><Av a={host.avatar} /><span className="host" aria-hidden="true"><i className="i i-crown" /></span></span><span className="hold__t">{S.resDecides(host.name)}</span></span>}
                  {guests.includes(me) && <button className={cls('btn btn--secondary btn--lg res__want', mine === AGAIN && 'is-on')} type="button" aria-pressed={mine === AGAIN} onClick={() => vote(AGAIN)}>{S.resWant}</button>}
                </>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
