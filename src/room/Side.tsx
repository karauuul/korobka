// Те, що є лише в кімнаті (02-room «side», 03-room-m): «Перемоги» (рейтинг присутніх), «Гравці» (телефон),
// «Остання гра», блок коду, поки людей менше за 4 або гри ще не було.
import type { CSSProperties } from 'react';
import type { MemberView, Profile, RoomView, UserId } from '../shared/protocol.ts';
import { players } from '../shared/strings/common.ts';
import { S } from '../shared/strings/index.ts';
import { Invite, Art, Av, Ring, Who, cls, menuable } from './ui.tsx';
import type { Last } from './store.ts';

type Ctx = { room: RoomView; me: Profile; online: MemberView[]; delta: Record<UserId, number>; pick?: (id: UserId) => void };
const mine = (m: MemberView, me: Profile) => (m.id === me.id ? { ...m, avatar: me.avatar } : m);
const plus = (d?: number) => (d ? <span className="delta">+{d}</span> : null);

/** Рейтинг від більшої кількості перемог; однакові ділять місце (1, 2, 3, 4, 4). Повний склад (капсула показує не всіх),
 *  тож у того, хто керує, рядок відкриває меню гравця. Без кнопок у рядках список сам у порядку фокуса, щоб гортати клавіатурою. */
export function Wins({ room, me, online, delta, pick }: Ctx) {
  const rows = [...online].sort((a, b) => b.wins - a.wins), top = rows[0]?.wins ?? 0;
  return (
    <section className="block lb" aria-labelledby="lb-t">
      <div className="block__head"><span className="t-label" id="lb-t">{S.winsLabel}</span></div>
      <ol className="lb__list" tabIndex={pick ? undefined : 0} aria-labelledby={pick ? undefined : 'lb-t'}>
        {rows.map((m) => {
          const inner = <>
            <span className="lb__r">{top > 0 && rows.findIndex((x) => x.wins === m.wins) + 1}</span>
            <Who a={mine(m, me).avatar} host={m.id === room.hostId} me={m.id === me.id} name={m.name} />
            <span className="lb__b"><span className="lb__n">{m.name}</span>
              <i className="lb__bar" data-c={mine(m, me).avatar.c} style={{ '--w': `${top ? (m.wins / top) * 100 : 0}%` } as CSSProperties} /></span>
            {plus(delta[m.id])}
            <span className="lb__w num" role="img" aria-label={S.winsN(m.wins)}>{m.wins}</span>
          </>;
          return (
            <li key={m.id}>{pick && menuable(room, me.id, m.id)
              ? <button className="lb__row" type="button" aria-haspopup="dialog" onClick={() => pick(m.id)}>{inner}</button>
              : <div className="lb__row">{inner}</div>}</li>
          );
        })}
      </ol>
    </section>
  );
}

/** Телефон: присутні з перемогами, бо капсули немає. */
export function Players({ room, me, online, delta, pick }: Ctx) {
  return (
    <section className="block" aria-labelledby="pl-t">
      <div className="block__head"><span className="t-label" id="pl-t">{S.playersLabel}</span></div>
      <div className="party">
        {online.map((m) => {
          // переможцю «+1» стає на місце кубка, перед числом (як «+1 13» у 02-room-after): колонки однієї висоти
          const d = delta[m.id];
          const inner = <>
            <Who a={mine(m, me).avatar} host={m.id === room.hostId} me={m.id === me.id} name={m.name} />
            <span className="player__n">{m.name}</span>
            <span className="player__w" role="img" aria-label={d ? `+${d}, ${S.winsN(m.wins)}` : S.winsN(m.wins)}>
              {d ? <span className="delta">+{d}</span> : <i className="i i-cup" />}<span>{m.wins}</span>
            </span>
          </>;
          return pick && menuable(room, me.id, m.id)
            ? <button className="player" type="button" key={m.id} aria-haspopup="dialog" onClick={() => pick(m.id)}>{inner}</button>
            : <div className="player" key={m.id}>{inner}</div>;
        })}
      </div>
    </section>
  );
}

export function LastGame({ last, room }: { last: Last; room: RoomView }) {
  const winners = last.winners.flatMap((id) => room.members.find((m) => m.id === id) ?? []);
  const { team: w, found, total } = last;
  const o = w === 'a' ? 'b' : 'a';
  // рахунок тим самим рядком, що res__s у підсумках: «9 з 9 · Помаранчеві 6 з 8»
  const score = w && found && total ? `${found[w]} ${S.cnOf(total[w])} · ${S.cnTeam[o]} ${found[o]} ${S.cnOf(total[o])}` : players(last.players);
  return (
    <section className={cls('block last', w && `last--${w}`)} aria-label={S.lastGame}>
      <Art game={last.game} className="last__art" />
      <div className="last__b">
        <div className="block__head"><span className="t-label">{S.lastGame}</span></div>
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
      </div>
    </section>
  );
}

/** Код з 4 клавішами і «Посилання» (system.md «Кімната»: замість «Остання гра», поки людей менше за 4).
 *  Будова та сама, що в «Остання гра»: арт на вільну висоту (коло з тими, хто тут, як на кроці профілю), підпис і код знизу. */
export function CodeBlock({ code, me, online }: { code: string; me: Profile; online: MemberView[] }) {
  return (
    <section className="block roomcode" aria-labelledby="rc-t">
      <div className="roomcode__art"><Ring me={me.avatar} others={online.filter((m) => m.id !== me.id).map((m) => m.avatar)} /></div>
      <div className="roomcode__b">
        <div className="block__head">
          <span className="t-label" id="rc-t">{S.room}</span>
          <Invite code={code} label={S.link} />
        </div>
        <div className="code" aria-label={S.roomCodeAria(code)} role="img">{[...code].map((d, i) => <b className="key" key={i}>{d}</b>)}</div>
      </div>
    </section>
  );
}
