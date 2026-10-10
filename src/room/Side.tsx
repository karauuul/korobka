// Те, що є лише в кімнаті (02-room «side», 03-room-m): «Перемоги» (рейтинг присутніх), «Гравці» (телефон),
// «Вечір» (остання партія і стрічка партій вечора з сервера), стіл з тими, хто тут, поки вечір порожній і перемог ще немає.
// Код кімнати лише в шапці.
import type { CSSProperties } from 'react';
import { gains, pip, spanMin, streaks } from '../shared/evening.ts';
import type { MemberView, Played, Profile, RoomView, UserId } from '../shared/protocol.ts';
import { players } from '../shared/strings/common.ts';
import { S } from '../shared/strings/index.ts';
import { Art, Av, Ring, Who, anchorOf, cls, menuable, type Anchor } from './ui.tsx';

type Ctx = { room: RoomView; me: Profile; online: MemberView[]; pick?: (id: UserId, at: Anchor) => void; fresh: readonly UserId[] };
const mine = (m: MemberView, me: Profile) => (m.id === me.id ? { ...m, avatar: me.avatar } : m);
const plus = (d?: number) => (d ? <span className="delta" role="img" aria-label={S.eveningGain(d)}>+{d}</span> : null);
/** Вогник серії біля ніка: від 2 перемог поспіль. */
const fire = (n?: number) => (n && n >= 2 ? <span className="streak" role="img" aria-label={S.streakN(n)}><i className="i i-flame" />{n}</span> : null);

/** Рейтинг від більшої кількості перемог; однакові ділять місце (1, 2, 3, 4, 4). Повний склад (капсула показує не всіх),
 *  тож у того, хто керує, рядок відкриває меню гравця. Без кнопок у рядках список сам у порядку фокуса, щоб гортати клавіатурою. */
export function Wins({ room, me, online, pick }: Ctx) {
  const rows = [...online].sort((a, b) => b.wins - a.wins), top = rows[0]?.wins ?? 0;
  const delta = gains(room.evening), streak = streaks(room.evening);
  return (
    <section className="block lb" aria-labelledby="lb-t">
      <div className="block__head"><span className="t-label" id="lb-t">{S.winsLabel}</span></div>
      <ol className="lb__list" tabIndex={pick ? undefined : 0} aria-labelledby={pick ? undefined : 'lb-t'}>
        {rows.map((m) => {
          const inner = <>
            <span className="lb__r">{top > 0 && rows.findIndex((x) => x.wins === m.wins) + 1}</span>
            <Who a={mine(m, me).avatar} host={m.id === room.hostId} me={m.id === me.id} name={m.name} />
            <span className="lb__b"><span className="lb__nm"><span className="lb__n">{m.name}</span>{fire(streak[m.id])}</span>
              <i className="lb__bar" data-c={mine(m, me).avatar.c} style={{ '--w': `${top ? (m.wins / top) * 100 : 0}%` } as CSSProperties} /></span>
            {plus(delta[m.id])}
            <span className="lb__w num" role="img" aria-label={S.winsN(m.wins)}>{m.wins}</span>
          </>;
          return (
            <li key={m.id}>{pick && menuable(room, me.id, m.id)
              ? <button className="lb__row" type="button" aria-haspopup="dialog" onClick={(e) => pick(m.id, anchorOf(e.currentTarget))}>{inner}</button>
              : <div className="lb__row">{inner}</div>}</li>
          );
        })}
      </ol>
    </section>
  );
}

/** Телефон: присутні з перемогами, бо капсули немає. */
export function Players({ room, me, online, pick, fresh }: Ctx) {
  const delta = gains(room.evening), streak = streaks(room.evening);
  return (
    <section className="block" aria-labelledby="pl-t">
      <div className="block__head"><span className="t-label" id="pl-t">{S.playersLabel}</span></div>
      <div className="party">
        {online.map((m) => {
          // переможцю «+1» стає на місце кубка, перед числом (як «+1 13» у 02-room-after): колонки однієї висоти
          const d = delta[m.id];
          const inner = <>
            {fire(streak[m.id])}
            <Who a={mine(m, me).avatar} host={m.id === room.hostId} me={m.id === me.id} name={m.name} />
            <span className="player__n">{m.name}</span>
            <span className="player__w" role="img" aria-label={d ? `${S.eveningGain(d)}, ${S.winsN(m.wins)}` : S.winsN(m.wins)}>
              {d ? <span className="delta">+{d}</span> : <i className="i i-cup" />}<span>{m.wins}</span>
            </span>
          </>;
          const c = cls('player', fresh.includes(m.id) && 'is-new');
          return pick && menuable(room, me.id, m.id)
            ? <button className={c} type="button" key={m.id} aria-haspopup="dialog" onClick={(e) => pick(m.id, anchorOf(e.currentTarget))}>{inner}</button>
            : <div className={c} key={m.id}>{inner}</div>;
        })}
      </div>
    </section>
  );
}

/** Підпис плитки стрічки для скрінрідера: «Сині», «Чорна картка», «Без переможця». */
const pipLabel = (p: Played, kind: ReturnType<typeof pip>['kind']) =>
  kind === 'a' || kind === 'b' ? S.chipTeam[kind] : kind === 'x' ? S.pipBlack : kind === 'n' ? S.pipNone : S.title(p.game);

/** «Вечір»: остання партія вечора з сервера (переможці, рахунок) і стрічка всіх партій кольором переможця, остання підсвічена. */
export function LastGame({ room }: { room: RoomView }) {
  const ev = room.evening, last = ev.at(-1);
  if (!last) return null;
  const winners = last.winners.flatMap((id) => room.members.find((m) => m.id === id) ?? []);
  const { team: w, found, total } = last;
  const o = w === 'a' ? 'b' : 'a';
  // рахунок тим самим рядком, що res__s у підсумках: «9 з 9 · Помаранчеві 6 з 8»
  const score = w && found && total ? `${found[w]} ${S.cnOf(total[w])} · ${S.cnTeam[o]} ${found[o]} ${S.cnOf(total[o])}` : players(last.players.length);
  return (
    <section className={cls('block last', w && `last--${w}`)} aria-labelledby="ev-t">
      <Art game={last.game} className="last__art" />
      <div className="last__b">
        <div className="block__head"><span className="t-label" id="ev-t">{S.evening}</span><span className="last__m">{S.eveningMeta(ev.length, spanMin(ev))}</span></div>
        <b className="last__g">{S.title(last.game)}</b>
        {winners.length > 0 && (
          <div className="last__w">
            {w && <span className={`chip chip--solid-${w}`}>{S.cnTeam[w]}</span>}
            <span className="avs" role="img" aria-label={winners.map((m) => m.name).join(', ')}>{winners.map((m) => <Av key={m.id} a={m.avatar} />)}</span>
            {winners.length === 1 && !w && <b>{winners[0].name}</b>}
            <span className="delta">+1</span>
          </div>
        )}
        <span className="last__s">{score}</span>
        <ol className="eve" aria-label={S.evening}>
          {ev.map((p, i) => {
            const x = pip(p);
            return <li key={p.finishedAt} className={cls('eve__p', `is-${x.kind}`, i === ev.length - 1 && 'is-now')} style={{ '--i': i } as CSSProperties}>
              <span className="sr-only">{pipLabel(p, x.kind)} </span>{x.score}
            </li>;
          })}
        </ol>
      </div>
    </section>
  );
}

/** Стіл (01-room): поки ні в кого з присутніх немає перемог, права колонка це коло з 12 місць, де сидять ті, хто тут.
 *  Хто прийшов, сідає на своє місце. Склад і так у капсулі, тож блок лише картинка. */
export function Table({ me, online, fresh }: { me: Profile; online: MemberView[]; fresh: readonly UserId[] }) {
  return (
    <div className="block gather" aria-hidden="true">
      <Ring me={me.avatar} others={online.flatMap((m) => (m.id === me.id ? [] : [{ id: m.id, a: m.avatar }]))} fresh={fresh} />
    </div>
  );
}
