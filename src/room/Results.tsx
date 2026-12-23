// Підсумки партії картонною коробкою у світі гри, одні на всі ігри: від 1024 під столом, нижче аркуш знизу. Не модальні, стіл живий.
// Переможець це плита свого кольору зі зрізаним знаком, що стоїть у коробці; двоє й троє колонками, більше меншими плитами. Поруч
// герой гри. Команда чи ніхто: низька коробка з назвою. Решта фішками на лиці коробки, не обрізана. Дії лише в того, хто керує (spec 2.7); решта бачить, хто вирішує.
// Ручка (лише в аркуша) згортає його до рядка.
// live: кінець прийшов наживо (рух), rise: підсумки виїжджають самі, at: коли вони рушають (мс), fly: аватари з іменами переходу
// між екранами (shared/vt.ts), лише коли їх не несе власний рух підсумків.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameId } from '../games/meta.ts';
import type { MemberView, RoomView, UserId } from '../shared/protocol.ts';
import { streaks } from '../shared/evening.ts';
import { upperEm, wordEm } from '../shared/fit.ts';
import { off } from '../shared/motion.ts';
import { S } from '../shared/strings/index.ts';
import { Av, Cover, Nick, cls, paint, useMedia, who, vtAv } from './ui.tsx';
import { AGAIN, sendWant, useWant, type Vote } from './chat.ts';
import { PLAYABLE } from './games.ts';
import { Evening } from './Evening.tsx';
import { Friends } from './Friends.tsx';
import { Rail } from './Throw.tsx';
import { Carton, Hero } from './World.tsx';
import { victory } from './victory.ts';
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
  return on || (over && !was.current);   // вже в рендері, що приніс кінець: аркуш одразу знає, що він живий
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

/** Ширина ніка плакатним шрифтом, em: таблиця (fit.ts) знає лише великі літери, малі вужчі десь на десяту. */
const em = (s: string) => [...s].reduce((w, ch) => w + upperEm(ch) * (ch === ch.toLocaleUpperCase('uk') ? 1 : 0.9), 0);
/** Довгий нік з дефісом стає двома рядками, решта одним: [рядки, ширина найширшого]. */
const nickLines = (name: string): [string[], number] => {
  const i = name.indexOf('-') + 1, rows = i > 1 && i < name.length && em(name) > 5 ? [name.slice(0, i), name.slice(i)] : [name];
  return [rows, Math.max(1, ...rows.map(em))];
};
/** Те саме, коли рядок рветься ще й на пробілі (вузька плита): ширина ширшого з двох рядків. Номер однофамільця лишається з ніком. */
const nickEm2 = (name: string) => Math.max(1, ...(/^(.+?(?:-| (?!\d+$)))(.+)$/.exec(name)?.slice(1) ?? [name]).map(em));
/** Найширше слово (воно не рветься), em. */
const wordsEm = (t: string) => Math.max(1, ...t.split(/[ -]/).map((x) => upperEm(x) * 1.03));

/** Наживо аркуш рушає через at мс, тож будуємо його за дві третини цього часу: кадр, у якому кінець прийшов на стіл, не несе ще й його. */
export function Results(p: ResultsProps) {
  const late = useRef(p.rise && !off() ? Math.round(p.at * 2 / 3) : 0).current;
  const [on, setOn] = useState(!late);
  useEffect(() => {
    if (on) return;
    const t = setTimeout(() => setOn(true), late);
    return () => clearTimeout(t);
  }, []);
  return on ? <Sheet {...p} at={p.at - late} /> : null;
}

function Sheet(p: ResultsProps) {
  const { room, me, live, rise, at, fly } = p;
  // фокус на заголовок аркуша й далі в порядку сторінки: модальності немає, стіл під аркушем живий
  const head = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => { if (rise) return victory(box.current!, p.winners, me, at); }, [rise]);   // rise вмикається тим самим кадром (useEnding), а гасне, коли рух уже скінчився
  const [folded, setFolded] = useState(false), sheet = useMedia('(max-width: 1023px)'), low = useMedia('(max-height: 500px) and (max-width: 1023px)');
  // підсумки це знімок кінця партії: хто вийшов з кімнати після нього, лишається тут з тим, що було видно
  const seen = useRef(new Map<UserId, MemberView>());
  for (const m of room.members) seen.current.set(m.id, m);
  const here = (id: UserId) => room.members.find((m) => m.id === id);
  const whom = (id: UserId) => here(id) ?? seen.current.get(id);
  const isHost = room.hostId === me, host = here(room.hostId);
  const won = p.winners.length > 0, label = won ? S.resWin : p.over ?? S.resOver;
  const title = p.title ?? p.winners.flatMap((id) => whom(id)?.name ?? []).join(', ');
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
  const slim = !won || !!p.tone, n = p.winners.length;   // низька смуга: команда (поле з ключем видно) або ніхто
  const flat = low || (slim && !sheet);   // усе на лиці коробки; інакше плити стоять у ній за краєм
  const plates = won ? p.winners : p.rest;   // ніхто не виграв: плитами стоять усі, без приросту
  // один кегль на всі плити й один на всю решту: за найдовшим ніком
  const max = Math.max(1, ...plates.map((id) => nickLines(whom(id)?.name ?? '')[1])), restEm = Math.max(1, ...p.rest.map((id) => wordEm(whom(id)?.name ?? '')));
  const sub = p.sub && <p className="res__s">{p.sub}</p>;
  const rail = <Rail actor={p.winners.find((id) => id !== me) ?? null} compact />;
  const said = (x: ReactNode) => typeof x === 'string' && typeof p.sub === 'string' && p.sub.includes(x);   // очки переможця вже в рядку фактів
  const top = (
    <div className={cls('res__top', n === 1 && !slim && !p.last && 'is-bare')}>
      <h1 className={cls('res__t', tone, !slim && 'sr-only')} id={p.id} tabIndex={-1} ref={head}>{title}</h1>
      {p.describe && <p className="sr-only" id={`${p.id}-fin`}>{p.describe}</p>}
      {(n !== 1 || slim) && sub}
      {p.last && <p className="res__fact"><b className="res__fact-w">{p.last.word}</b><span className="nw">{p.last.text}</span></p>}
      {n !== 1 && rail}
    </div>
  );
  const plate = (id: UserId, i: number) => {
    const m = whom(id), x = p.of?.(id);
    if (!m) return null;
    const [rows, w] = nickLines(m.name);
    const hasX = !!x?.art || (x?.pts !== undefined && !said(x.pts));   // клас, а не :has(…)>*: такий :has перераховує стилі всієї сторінки на кожен новий вузол
    return (
      <li key={id} className={cls('pp', hasX && 'has-x', id === me && 'is-me', !m.online && 'is-away')} style={{ '--i': i, '--em': w, '--em1': Math.max(1, em(m.name)), '--em2': nickEm2(m.name) } as CSSProperties} data-c={m.avatar.c} data-pat={m.avatar.p === 'solid' ? undefined : m.avatar.p}>
        <span className="pp__cut"><i className="sign" data-shape={m.avatar.s} {...(fly ? vtAv(id) : who(id))} /></span>
        <b className="res__n">{rows.length > 1 ? <>{rows[0]}<wbr />{rows[1]}</> : <Nick name={m.name} />}</b>
        {x?.word && <span className="res__word" style={{ '--em': wordsEm(x.word) } as CSSProperties}>{x.word}</span>}
        {hasX && <span className="res__x">{x.art && <span className="res__art">{x.art}</span>}{!said(x.pts) && x.pts}</span>}
        {won && <span className="res__end">
          {n === 1 && !slim && sub}
          <span className="res__w" role="img" aria-label={`+1, ${S.winsN(m.wins)}`}><span className="delta">+1</span><span className="res__cup"><i className="i i-cup" /><span className="res__cn" data-was={m.wins - 1}><span>{m.wins}</span></span></span></span>
          {(streak[id] ?? 0) >= 2 && <span className="streak" role="img" aria-label={S.streakN(streak[id])}><i className="i i-flame" />{streak[id]}</span>}
          {x?.capt && <span className="capt" role="img" aria-label={S.cnGives} title={S.cnGives}><i className="i i-eye" /></span>}
        </span>}
      </li>
    );
  };
  return (
    // sealed: підсумки в дереві гри, тож inert предка їх уже запечатує; атрибут тут для певності
    <dialog ref={box} open className={cls('res', slim && 'is-slim', flat && 'is-flat', !won && 'is-none', folded && 'is-folded', live && 'is-live', rise && 'is-rise')} style={{ '--res-at': `${at}ms` } as CSSProperties} inert={p.sealed}
      aria-labelledby={p.id} aria-describedby={p.describe ? `${p.id}-fin` : undefined}>
      <button className="res__handle" type="button" aria-expanded={!folded} aria-controls={`${p.id}-in`} onClick={() => setFolded((f) => !f)}>
        <i className="res__grip" aria-hidden="true" /><span className="res__line">{line}</span>
      </button>
      <div className="res__in" id={`${p.id}-in`} inert={folded}>
        <div className="res__body">
          {slim && top}
          {p.move && <div className="res__move" aria-hidden="true">{p.move}</div>}
          {plates.length > 0 && <ul className={cls('res__win', tone)} aria-label={won ? label : undefined} data-n={plates.length} style={{ '--max': max, '--off': Math.min(0.42, 0.2 + Math.max(0, max - 4.5) * 0.055) } as CSSProperties}>{plates.map(plate)}</ul>}
          {n === 1 && rail}
          {!slim && n < 4 && !sheet && room.session && <Hero game={room.session.game} cheer={rise ? at + 1300 : undefined} />}
        </div>
        <i className="ct ct--back" aria-hidden="true" />
        <div className="res__foot">
          {!slim && top}
          {won && p.rest.length > 0 && !p.tone && (   /* команди: суперники стоять у своїй рейці над полем */
            <div className="res__rest" data-n={p.rest.length} style={{ '--em': restEm, '--wm': Math.max(1, ...p.rest.map((id) => wordsEm(p.of?.(id).word ?? ''))) } as CSSProperties}><div className="res__rl">
              {p.rest.map((id) => {
                const m = whom(id), x = p.of?.(id);
                return m && <span key={id} className="who"><Av a={m.avatar} me={id === me} className={m.online ? undefined : 'is-away'} vt={fly ? id : undefined} {...who(id)} />
                  <span className="who__t"><span className="who__n"><Nick name={m.name} /></span>
                    {x?.word && <span className="res__word is-rest">{x.word}</span>}
                    {x?.pts !== undefined && <span className="res__pts">{x.pts}</span>}</span></span>;
              })}
            </div></div>
          )}
          <div className="res__acts">
          {/* відмова «Ще раз» чи «До кімнати» (без зв’язку, без відповіді): тут, біля кнопок, а не під аркушем */}
          <p className="res__msg" role="status">{p.msg}</p>
          {others.length > 0 && (
            <div className="res__next" role="group" aria-label={S.resNext}>
              {others.map((g) => {
                const all = fans(g);
                return (
                  <button key={g} className="res__game" type="button" aria-pressed={isHost ? undefined : mine === g} style={paint(g)}
                    aria-label={all.length ? `${S.title(g)}, ${S.resFans(all.length)}` : undefined} onClick={() => (isHost ? p.next(g) : vote(g))}>
                    <span className="res__film"><Cover game={g} /></span><span className="res__gt">{S.title(g)}</span>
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
                  <Friends room={room} className="btn btn--secondary btn--lg btn--icon" />
                  <button className={cls('btn btn--primary btn--lg res__again', guests.length > 0 && wants.length === guests.length && 'is-all')} type="button" onClick={p.again.onClick}
                    aria-describedby={guests.length ? `${p.id}-want` : undefined}>
                    <span className="res__go"><i className="i i-play" />{p.again.label}</span>
                    {guests.length > 0 && <span className="res__socks" aria-hidden="true" style={{ '--n': guests.length } as CSSProperties}>
                      {guests.map((_, i) => { const s = socks[i], m = s && here(s.id); return <span key={i} className="res__sock">{m && <Av key={s.id} a={m.avatar} className={s.out ? 'is-out' : undefined} />}</span>; })}
                    </span>}
                  </button>
                  {guests.length > 0 && <span className="sr-only" id={`${p.id}-want`}>{S.resWants(wants.length, guests.length)}</span>}
                </>
              : <>
                  {host && <span className="hold res__hold"><span className="av-wrap"><Av a={host.avatar} /><span className="host" aria-hidden="true"><i className="i i-crown" /></span></span><span className="hold__t">{S.resDecides(host.name)}</span></span>}
                  <Friends room={room} className="btn btn--secondary btn--lg btn--icon" />
                  {guests.includes(me) && <button className={cls('btn btn--primary btn--lg res__want', mine === AGAIN && 'is-on')} type="button" aria-pressed={mine === AGAIN} onClick={() => vote(AGAIN)}>{S.resWant}</button>}
                </>}
          </div>
          </div>
          <Carton phone={sheet} fixed />
        </div>
      </div>
    </dialog>
  );
}
