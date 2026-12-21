// Спільний каркас лобі всіх ігор (скрін власника 07.12: «деякі кнопки це не кнопки», «консистентність в усіх іграх»).
// Три шари з однаковим місцем і виглядом у кожній грі:
//  1. факти гри рядком (гравці, хвилини, глядачі, обране тим, хто керує): сірий текст без плашки, бо це не дії; праворуч «Правила»
//     плашкою;
//  2. налаштування того, хто керує, окремим рядком: ямки вибору й «Свої слова»; решта бачить обране серед фактів;
//  3. док: я і мій стан, мої дії тихими плашками, праворуч інструменти того, хто керує, і головна дія.
import type { ReactNode } from 'react';
import type { GameId } from '../games/meta.ts';
import { openRules, plainClick } from '../shared/rules.ts';
import type { RoomView } from '../shared/protocol.ts';
import { S } from '../shared/strings/index.ts';
import { Evening } from './Evening.tsx';
import { cls } from './ui.tsx';

/** «Правила» в лобі: одна кнопка на всі ігри, шторка поверх кімнати; Cmd/Ctrl-клік лишає пряме посилання. */
export const RulesBtn = ({ game }: { game: GameId }) => (
  <a className="btn btn--quiet btn--sm" href={`/rules/${game}`} aria-label={S.rulesAria(game)}
    onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); openRules(game, e.currentTarget); }}>
    <i className="i i-rules" /><span className="meta__l">{S.rules}</span>
  </a>
);

/** Факти гри: гравці й хвилини з опису гри (clock: іконка хвилин, у Балі масок годинник зайнятий Північчю), глядачі, далі свої факти гри (children), наприкінці «Правила». */
export function Facts({ game, room, watchers, children, clock = 'clock' }: { game: GameId; room: RoomView; watchers: number; children?: ReactNode; clock?: string }) {
  return (
    <div className="meta">
      <span><i className="i i-users" />{S.gamePlayers(game)}</span>
      <span><i className={`i i-${clock}`} />{S.minutes(game)}</span>
      {watchers > 0 && <span><i className="i i-eye" />{S.watching(watchers)}</span>}
      {children}
      <RulesBtn game={game} />
      <Evening room={room} className="btn btn--quiet btn--sm btn--icon" />
    </div>
  );
}

/** Факт з іконкою: те саме, що гравці й хвилини (обране тим, хто керує, для решти). */
export const Fact = ({ icon, label, children }: { icon: string; label?: string; children: ReactNode }) => (
  <span role={label ? 'img' : undefined} aria-label={label}><i className={`i i-${icon}`} />{children}</span>
);

/** Налаштування рядком під фактами: лише в того, хто керує, і лише в підготовці. */
export const Setup = ({ children }: { children: ReactNode }) => <div className="lset">{children}</div>;

/** Вибір одного з кількох: ямка, обраний пункт піднятий (той самий вигляд у таймері, годиннику, тривалості й наборах). */
export function Seg<T extends string | number>({ label, icon, items, value, text, onPick, className }:
  { label: string; icon?: string; items: readonly T[]; value: T; text: (t: T) => ReactNode; onPick: (t: T) => void; className?: string }) {
  return (
    <span className={cls('lseg', className)} role="radiogroup" aria-label={label}>
      {icon && <i className={`i i-${icon}`} aria-hidden="true" />}
      {items.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} className={value === t ? 'is-on' : undefined}
          onClick={() => value !== t && onPick(t)}>{text(t)}</button>
      ))}
    </span>
  );
}

/** Мій стан у доці: фішка, жирний перший рядок (команда чи «За столом»), другий тихіше; не кнопка, тож без плашки. */
export const Me = ({ av, head, sub, className }: { av: ReactNode; head: ReactNode; sub?: ReactNode; className?: string }) => (
  <span className={cls('ldock__me', className)}>{av}<span className="ldock__t"><b>{head}</b>{sub && <span>{sub}</span>}</span></span>
);

/**
 * Док лобі. Десктоп: смуга внизу вікна, ліворуч я з моїми діями, праворуч end (інструменти й головна дія).
 * Телефон: та сама смуга без тла в потоці під місцями (я й мої дії), головна дія в доці під пальцем (PhoneDock).
 */
export function LobbyDock({ className, me, acts, end, phone }: { className?: string; me?: ReactNode; acts?: ReactNode; end?: ReactNode; phone: boolean }) {
  return (
    <footer className={cls('ldock', className)}>
      {me}
      {acts && <span className="ldock__acts">{acts}</span>}
      {!phone && <><span className="ldock__sp" />{end}</>}
    </footer>
  );
}

/** Док телефона: головна дія (чи хто запускає) на всю ширину під пальцем. */
export const PhoneDock = ({ children }: { children: ReactNode }) => <div className="dock"><div className="dock__in">{children}</div></div>;

/** Гість: на місці «Почати» хто запускає; стан, а не кнопка, тож без плашки (той самий у доці десктопа й телефона). */
export const Hold = ({ av, text, name }: { av: ReactNode; text: string; name: string }) => (
  <span className="hold">{av}<span className="hold__t">{text} <b>{name}</b></span></span>
);
