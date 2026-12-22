import { useId, type ReactNode } from 'react';
import { COLORS, PATTERNS, SHAPES, type Avatar } from '../shared/avatar.ts';
import { GAME_IDS, READY } from '../games/meta.ts';
import { S } from '../shared/strings/index.ts';
import { clipNick } from '../shared/text.ts';
import { Cover, Ring, SoonTile, Who, cls, paint } from './ui.tsx';

function Row({ field, label, value, grid, children }: { field: keyof Avatar; label: string; value: string; grid: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="mk-row" data-field={field} role="group" aria-labelledby={id}>
      <span className="mk-row__h"><span className="t-label" id={id}>{label}</span><em>{value.toLocaleLowerCase('uk')}</em></span>
      <div className={cls('mk-grid', grid)}>{children}</div>
    </div>
  );
}

/** Колір, форма, візерунок; гліфи й латки мають колір, обраний зараз (data-c на .maker). children: ряд ніка в панелі 04. */
export function Maker({ a, pick, children }: { a: Avatar; pick: (a: Avatar) => void; children?: ReactNode }) {
  const opt = (on: boolean, label: string, click: () => void, inner: ReactNode) => (
    <button key={label} className={cls('opt', on && 'is-on')} type="button" aria-label={label} aria-pressed={on} onClick={click}>{inner}</button>
  );
  return (
    <div className="maker" data-c={a.c}>
      {children}
      <Row field="c" label={S.avColor} value={S.colorNames[a.c]} grid="mk-grid--sw">
        {COLORS.map((c) => (
          <button key={c} className={cls('swatch', a.c === c && 'is-on')} data-c={c} type="button" aria-label={S.colorNames[c]} aria-pressed={a.c === c}
            onClick={() => pick({ ...a, c })} />
        ))}
      </Row>
      <Row field="s" label={S.avShape} value={S.shapeNames[a.s]} grid="">
        {SHAPES.map((s) => opt(a.s === s, S.shapeNames[s], () => pick({ ...a, s }), <i className="glyph" data-shape={s} />))}
      </Row>
      <Row field="p" label={S.avPattern} value={S.patternNames[a.p]} grid="mk-grid--pat">
        {PATTERNS.map((p) => opt(a.p === p, S.patternNames[p], () => pick({ ...a, p }), <i className="patch" data-pat={p === 'solid' ? undefined : p} />))}
      </Row>
    </div>
  );
}

export function NameBar({ id, name, setName, dice, onEnter }: { id: string; name: string; setName: (n: string) => void; dice: () => void; onEnter?: () => void }) {
  return (
    <div className="namebar">
      <input id={id} className="field" value={name} placeholder={S.nick} maxLength={64} autoComplete="nickname" spellCheck={false}
        enterKeyHint={onEnter ? 'go' : 'done'} onChange={(e) => setName(clipNick(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.(); }} />
      <button className="btn btn--secondary btn--icon" type="button" aria-label={S.dice} onClick={dice}><i className="i i-dice" /></button>
    </div>
  );
}

const noop = () => {};
export function Door() {
  const p = { name: '', avatar: { c: 1, s: 'leaf', p: 'solid' } satisfies Avatar };
  const go = <button className="btn btn--primary btn--lg" type="button" disabled>{S.needNick}</button>;
  return (
    <div className="app app--invite">
      <header className="bar"><a className="logo" href="/" aria-label={S.homeAria} /></header>
      <main className="entry entry--invite">
        <section className="door door--room" aria-labelledby="door-t" data-c={p.avatar.c}>
          <Ring me={p.avatar} others={[]} name="" />
          <div className="door__t">
            <h1 className="door__title" id="door-t"><span /><br /><span /></h1>
            <p className="door__room num"></p>
            <p className="door__live"><i className="dot dot--live" aria-hidden="true" /><span><b /></span></p>
            <div className="me">
              <NameBar id="nick" name="" setName={noop} onEnter={noop} dice={noop} />
            </div>
            <div className="door__cta">{go}</div>
            <p className="door__msg" role="status"></p>
          </div>
          <div className="door__party" role="group"><div className="player"><Who a={p.avatar} host name="" /><span className="player__n" /></div></div>
        </section>
        <section className="shelf">
          <div className="door__games">
            <h2 className="sr-only">{S.games}</h2>
            <div className="switcher">
              {READY.map((id) => (
                <div className="switch" data-game={id} style={paint(id)} key={id}><Cover game={id} /><span className="switch__l"><b>{S.title(id)}</b><span>{S.gameMeta(id)}</span></span></div>
              ))}
              {GAME_IDS.filter(id => !READY.includes(id)).map((id) => <SoonTile key={id} game={id} />)}
            </div>
          </div>
          <div className="eside">
            <Maker a={p.avatar} pick={noop} />
          </div>
        </section>
      </main>
      <div className="dock dock--kb"><div className="dock__in" /></div>
    </div>
  );
}
