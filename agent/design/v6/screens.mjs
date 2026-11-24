// коробка · дизайн v6 · екрани. Кожна функція повертає { title, cls, css, body }.
import { P, KEY, chip, ic, logo, spark, board, tilt, ART_KEY, artDetective, artAridnyk, btn, btnP } from './kit.mjs';

/* ---------- стан партії (одна партія на всі ігрові кадри) ---------- */
// хід 3 (сині): відкрито ПЕРО, КРИЛО (ПТАХ 2), ВОВК, ГРИБ (ЛІС 2); підказка РІКА 2
const G3 = { open: ['ПЕРО', 'КРИЛО', 'ВОВК', 'ГРИБ'], props: { ПІСОК: ['katia'], МІСТ: ['ivan'] }, mine: 'МІСТ' };
// хід 5 (сині): ще МІСТ, ПІСОК (РІКА 2), ШАХИ (ТУРНІР 1); Оля набирає ПОЛІТ 2
const G5 = { open: ['ПЕРО', 'КРИЛО', 'ВОВК', 'ГРИБ', 'МІСТ', 'ПІСОК', 'ШАХИ'], want: ['НЕБО', 'ПАРАШУТ'] };

/* ======================= ДЕСКТОП 1440×900 ======================= */
const D_CSS = `
.d{width:1440px;height:900px;margin:0 auto;padding:24px 40px 40px;display:grid;grid-template-rows:48px minmax(0,1fr);row-gap:32px}
.hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;min-width:0}
.hd-l,.hd-r{display:flex;align-items:center;gap:8px}
.hd-r{justify-content:flex-end}
.hd .bt{height:40px;border-radius:10px;padding:0 14px}
.hd .bt--icon{width:40px;padding:0}
.hd-l .spark{margin-right:8px}
.turn{height:40px;padding:0 16px;border-radius:999px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:center;gap:10px;font:600 15px/1 var(--fb);white-space:nowrap}
.turn i{width:8px;height:8px;border-radius:50%;background:var(--tc);flex:none}
.turn .num{color:var(--t2);font-weight:500}
.mechip{height:40px;padding:0 14px 0 6px;border-radius:10px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:center;gap:10px;font:600 15px/1 var(--fb);white-space:nowrap}
.mechip .tc{color:var(--tc-t)}
.mechip .sep{color:var(--t3);margin:0 -4px}
.invite{height:40px;border-radius:10px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:stretch;font:600 15px/1 var(--fb);white-space:nowrap}
.invite>*{display:inline-flex;align-items:center;gap:8px;padding:0 14px}
.invite .ic{color:var(--t2)}
.invite .code{border-left:1px solid var(--line);color:var(--t2);letter-spacing:.08em;padding-right:12px}
.invite .code .ic{color:var(--t3)}
`;

const meChip = (id, role) => `<button class="mechip">${chip(id, { size: 28 })}${role || `<span>${P[id].n}</span>`}</button>`;
const sound = () => btn('', { icon: 'sound', cls: 'bt--icon' });
const invite = () => `<div class="invite"><button>${ic('link', 18)}<span>Запросити</span></button><button class="code num"><span>6579</span>${ic('copy', 16)}</button></div>`;

/* ---------- гра: спільний каркас (рейка · поле · рейка) ---------- */
const GAME_CSS = D_CSS + `
.game{display:grid;grid-template-columns:224px 848px 224px;column-gap:32px;min-height:0}
.mid{display:grid;grid-template-rows:668px 72px;row-gap:16px;min-height:0}
.board{--tg:12px;--wp:10px;--fs-cap:18px}
/* рейка команди */
.rail{display:flex;flex-direction:column;min-height:0}
.rail-t{display:flex;align-items:center;gap:10px;height:24px;font:600 20px/1 var(--fb);letter-spacing:-.01em}
.rail-t i{width:10px;height:10px;border-radius:3px;background:var(--tc);flex:none}
.rail-n{display:flex;align-items:baseline;gap:10px;margin-top:24px;height:64px;font:600 64px/1 var(--fd);letter-spacing:-.04em;color:var(--tc)}
.rail-n small{font:500 15px/1 var(--fb);letter-spacing:0;color:var(--t2)}
.rail-p{list-style:none;display:flex;flex-direction:column;gap:16px;margin-top:32px}
.rail-p li{display:flex;align-items:center;gap:12px;height:44px;font:600 15px/1 var(--fb)}
.rail-h{list-style:none;display:flex;flex-direction:column;gap:16px;margin-top:32px;padding-top:24px;border-top:1px solid var(--line);align-self:stretch}
.rail-h li{display:flex;flex-direction:column;gap:8px}
.h-c{display:flex;align-items:baseline;gap:8px;font:600 13px/1 var(--fb);letter-spacing:.06em;color:var(--t1)}
.h-c b{font-weight:600;letter-spacing:0;color:var(--t2)}
.h-w{display:flex;flex-wrap:wrap;gap:6px 12px;font:500 13px/1 var(--fb);letter-spacing:.04em;color:var(--t2)}
.h-w span{display:inline-flex;align-items:center;gap:6px}
.h-w svg{width:8px;height:8px}
.h-w .k-a svg{color:var(--ta)} .h-w .k-b svg{color:var(--tb)} .h-w .k-n svg{color:var(--t3)}
.rail--r{align-items:flex-end}
.rail--r .rail-n span{margin-right:.04em}
.rail--r .rail-t,.rail--r .rail-p li{flex-direction:row-reverse}
.rail--r .rail-h li{align-items:flex-end}
.rail--r .h-w{justify-content:flex-end}
/* док під полем: тут капітан пише підказку, решта її читає */
.dock{height:72px;border-radius:20px;background:var(--s1);border:1px solid var(--line);display:flex;align-items:center;gap:12px;padding:0 10px 0 16px}
.dock .bp{--bh:48px;border-radius:12px;margin-bottom:-4px}
.dock .bp::before,.dock .bp-f{border-radius:12px}
.dock .bp-f{padding:0 24px}
.clue-w{font:600 32px/1 var(--fd);letter-spacing:-.02em;white-space:nowrap}
.clue-n{width:40px;height:40px;border-radius:10px;background:var(--tb);color:#070a1c;display:grid;place-items:center;font:700 20px/1 var(--fb);flex:none}
.clue-t{font:500 15px/1 var(--fb);color:var(--t2);white-space:nowrap;margin-left:12px;padding-left:24px;border-left:1px solid var(--line);height:32px;display:flex;align-items:center;gap:5px}
.clue-t b{color:var(--t1)}
.dock .sp{flex:1}
.dock{--on:var(--s1)}
/* композер */
.field{flex:1;min-width:0;height:52px;border-radius:12px;background:var(--bg);border:2px solid var(--tb);display:flex;align-items:center;padding:0 16px;margin-left:-6px}
.field span{font:600 32px/1 var(--fd);letter-spacing:-.02em}
.field i{width:2px;height:30px;background:var(--t1);margin-left:4px;border-radius:1px}
.nums{display:flex;gap:4px}
.nums button{width:40px;height:48px;border-radius:10px;background:var(--s2);border:1px solid var(--line);display:grid;place-items:center;font:600 20px/1 var(--fb);color:var(--t2)}
.nums button.is-on{background:var(--tb);border-color:transparent;color:#070a1c}
.nums .gap{width:8px}
`;

const gameHeader = ({ me, role, host }) => `
  <header class="hd">
    <div class="hd-l">${spark(28)}${btn('Кімната', { icon: 'back' })}${host ? btn('', { icon: 'crown', cls: 'bt--icon' }) : ''}</div>
    <div class="turn tb"><i></i><b>Хід синіх</b><span class="num">0:48</span></div>
    <div class="hd-r">${sound()}${meChip(me, `<span class="tb"><span class="tc">Сині</span></span><span class="sep">·</span><span>${role}</span>`)}</div>
  </header>`;

const MK = { b: '<circle cx="8" cy="8" r="6" fill="currentColor"/>', a: '<path d="M8 1 15 8 8 15 1 8z" fill="currentColor"/>', n: '<circle cx="8" cy="8" r="4.800" fill="none" stroke="currentColor" stroke-width="2.400"/>' };
const rails = ({ a, b, me, ha, hb }) => {
  const li = (id, eye) => `<li>${chip(id, { size: 40, eye, me: id === me })}<span>${P[id].n}</span></li>`;
  const hist = (list) => list.map(([w, n, opened]) => `<li><div class="h-c"><span>${w}</span><b>${n}</b></div><div class="h-w">${opened.map((o) => { const k = KEY[o] || 'n'; return `<span class="k-${k}"><svg viewBox="0 0 16 16" aria-hidden="true">${MK[k]}</svg>${o}</span>`; }).join('')}</div></li>`).join('');
  return {
    left: `<aside class="rail ta"><h2 class="rail-t"><i></i>Помаранчеві</h2><div class="rail-n num"><small>ще</small><span>${a}</span></div><ul class="rail-p">${li('marko', 'a')}${li('denys')}</ul><ul class="rail-h">${hist(ha)}</ul></aside>`,
    right: `<aside class="rail rail--r tb"><h2 class="rail-t"><i></i>Сині</h2><div class="rail-n num"><small>ще</small><span>${b}</span></div><ul class="rail-p">${li('olya', 'b')}${li('ivan')}${li('katia')}</ul><ul class="rail-h">${hist(hb)}</ul></aside>`,
  };
};

export function guesser() {
  const r = rails({ a: 7, b: 7, me: 'ivan', ha: [['ЛІС', 2, ['ВОВК', 'ГРИБ']]], hb: [['ПТАХ', 2, ['ПЕРО', 'КРИЛО']]] });
  const body = `
<div class="d is-blue">
  ${gameHeader({ me: 'ivan', role: 'відгадуєш', host: true })}
  <main class="game">
    ${r.left}
    <section class="mid">
      ${board({ ...G3 })}
      <div class="dock">${chip('olya', { size: 40, eye: 'b' })}<span class="clue-w">РІКА</span><span class="clue-n">2</span><span class="clue-t">ще <b>3</b> спроби</span><span class="sp"></span>${btn('Завершити хід')}${btnP('Відкрити МІСТ')}</div>
    </section>
    ${r.right}
  </main>
</div>`;
  return { title: 'Кодові імена · відгадуєш', cls: '', css: GAME_CSS, body };
}

export function captain() {
  const r = rails({ a: 6, b: 6, me: 'olya', ha: [['ЛІС', 2, ['ВОВК', 'ГРИБ']], ['ТУРНІР', 1, ['ШАХИ']]], hb: [['ПТАХ', 2, ['ПЕРО', 'КРИЛО']], ['РІКА', 2, ['МІСТ', 'ПІСОК']]] });
  const nums = [1, 2, 3, 4, 5, 6].map((n) => `<button${n === 2 ? ' class="is-on"' : ''}>${n}</button>`).join('') + `<span class="gap"></span><button>0</button><button aria-label="без ліміту">${ic('inf', 22)}</button>`;
  const body = `
<div class="d is-blue">
  ${gameHeader({ me: 'olya', role: 'підказуєш', host: false })}
  <main class="game">
    ${r.left}
    <section class="mid">
      ${board({ view: 'key', ...G5 })}
      <div class="dock"><div class="field"><span>ПОЛІТ</span><i></i></div><div class="nums num">${nums}</div>${btnP('Надіслати', { icon: 'send' })}</div>
    </section>
    ${r.right}
  </main>
</div>`;
  return { title: 'Кодові імена · підказуєш', cls: '', css: GAME_CSS, body };
}


/* ======================= ВХІД ======================= */
const ENTRY_CSS = D_CSS + `
.entry{display:grid;grid-template-rows:468px 256px;row-gap:32px;min-height:0}
.hero{display:grid;grid-template-columns:544px 784px;column-gap:32px;min-height:0}
.hero-l{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding-bottom:8px}
.hero-l h1{font:600 64px/1 var(--fd);letter-spacing:-.04em;margin-left:-3px}
.last{display:flex;align-items:center;gap:10px;margin-top:24px;height:28px;font:500 15px/1 var(--fb);color:var(--t2)}
.last .tc{color:var(--tb-t)}
.last .chips{display:flex;gap:4px}
.cta{display:flex;align-items:flex-start;gap:12px;margin-top:40px}
.cta .bp-f{padding:0 28px 0 36px;gap:12px}
.cta .invite{height:48px;border-radius:12px;margin-top:4px}
.cta .invite>*{padding:0 16px}
/* сцена: друзі навколо гри, твоє місце спереду */
.scene{position:relative}
.scene .tilt{position:absolute;left:132px;top:20px;width:520px;height:372px;--bh:440px;--rx:58deg}
.scene .tilt .board{--tg:8px}
.scene .tilt .tl{--h:9px;--tr:10px}
.pl{position:absolute;display:flex;flex-direction:column;align-items:center;gap:8px;transform:translateX(-50%);font:600 15px/1 var(--fb);white-space:nowrap}
.pl-n{display:flex;align-items:center;gap:6px;height:20px}
.pl small{font:500 13px/1 var(--fb);color:var(--t3)}
.pl.is-away .pl-n{color:var(--t3)}
/* ігри */
.shelf{display:grid;grid-template-columns:repeat(3,288px) 432px;column-gap:16px;min-height:0}
.shelf>.side{margin-left:16px;width:432px;display:flex;flex-direction:column;gap:16px}
.game-c{position:relative;border-radius:20px;overflow:hidden;border:1px solid var(--line);background:var(--s1);display:grid;grid-template-rows:minmax(0,1fr) 80px}
.game-c .pic{position:relative;overflow:hidden;background:#0e0f15}
.game-c .cap{display:flex;flex-direction:column;justify-content:center;gap:10px;padding:0 20px;border-top:1px solid var(--line)}
.game-c h3{font:600 20px/1 var(--fb);letter-spacing:-.01em}
.game-c p{display:flex;align-items:center;gap:12px;font:500 13px/1 var(--fb);color:var(--t2)}
.game-c p span{display:inline-flex;align-items:center;gap:5px}
.game-c p .ic{color:var(--t3)}
.game-c .pill{position:absolute;right:12px;top:12px}
.game-c.is-soon h3{color:var(--t2)}
.game-c.is-soon .art{opacity:.78}
/* арт Кодових імен: поле зблизька, пласко */
.cn-art{position:absolute;inset:20px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:8px}
.cn-art .tl{--h:5px;--tr:9px}
.cn-art .tl-f i{width:40%;height:5px;border-radius:999px;background:rgb(255 255 255/.12)}
.cn-art .c-b{--e:var(--tb-key-edge)} .cn-art .c-b .tl-f{background:var(--tb-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.2)} .cn-art .c-b i,.cn-art .c-a i{background:rgb(255 255 255/.55)}
.cn-art .c-a{--e:var(--ta-key-edge)} .cn-art .c-a .tl-f{background:var(--ta-key);box-shadow:inset 0 1px 0 rgb(255 255 255/.2)}
.cn-art .c-k{--e:#000} .cn-art .c-k .tl-f{background:#050507;outline:2px solid rgb(243 241 236/.9);outline-offset:-2px;box-shadow:none} .cn-art .c-k i{background:rgb(243 241 236/.85)}
/* інші кімнати, код, нова кімната */
.rcard{height:88px;border-radius:16px;background:var(--s1);border:1px solid var(--line);display:flex;align-items:center;gap:14px;padding:0 12px 0 16px}
.rcard .chips{display:flex;gap:4px}
.rcard .rc-t{display:flex;flex-direction:column;gap:8px;min-width:0;font:600 15px/1 var(--fb)}
.rcard .rc-t small{display:flex;align-items:center;gap:6px;font:500 13px/1 var(--fb);color:var(--t2)}
.rcard .rc-t small i{width:6px;height:6px;border-radius:50%;background:#6fd8ae}
.rcard .bt{margin-left:auto}
.side-b{display:flex;gap:8px}
.code-f{flex:1;min-width:0;height:48px;border-radius:12px;background:var(--bg);border:1px solid var(--line2);display:flex;align-items:center;justify-content:space-between;padding:0 6px 0 16px;font:500 15px/1 var(--fb);color:var(--t3)}
.code-f b{width:36px;height:36px;border-radius:8px;background:var(--s2);display:grid;place-items:center;color:var(--t2)}
`;

const pl = (id, x, y, size, { me = false, off = false, sub = '' } = {}) => `<div class="pl${off ? ' is-away' : ''}" style="left:${x}px;top:${y}px">${chip(id, { size, me, off })}<div class="pl-n"><span>${P[id].n}</span>${me ? '<span class="pill pill--me">ти</span>' : ''}${sub ? `<small>${sub}</small>` : ''}</div></div>`;
const cnArt = () => { const c = '.b.a' + 'a.k.' + '.b.b'; return `<div class="cn-art" aria-hidden="true">${[...c].map((k) => `<div class="tl${k !== '.' ? ' c-' + k : ''}"><div class="tl-f"><i></i></div></div>`).join('')}</div>`; };

export function entry() {
  const body = `
<div class="d">
  <header class="hd">
    <div class="hd-l">${logo()}</div>
    <span></span>
    <div class="hd-r">${sound()}${meChip('ivan')}</div>
  </header>
  <main class="entry">
    <section class="hero">
      <div class="hero-l">
        <h1>Троє<br>вже тут</h1>
        <div class="last"><span class="chips">${chip('olya', { size: 24 })}${chip('ivan', { size: 24 })}${chip('katia', { size: 24 })}</span><span>Вчора перемогли <span class="tc">Сині</span></span></div>
        <div class="cta">${btnP('Увійти', { after: 'right' })}${invite()}</div>
      </div>
      <div class="scene">
        ${tilt({ colors: ART_KEY })}
        ${pl('marko', 302, 16, 64)}
        ${pl('denys', 482, 16, 64)}
        ${pl('olya', 64, 208, 72)}
        ${pl('katia', 720, 208, 72, { off: true, sub: 'офлайн' })}
        ${pl('ivan', 392, 344, 88, { me: true })}
      </div>
    </section>
    <section class="shelf">
      <article class="game-c"><div class="pic">${cnArt()}</div><div class="cap"><h3>Кодові імена</h3><p><span>${ic('users', 14)}4–12</span><span>${ic('clock', 14)}15 хв</span></p></div></article>
      <article class="game-c is-soon"><div class="pic">${artDetective()}<span class="pill pill--tag">скоро</span></div><div class="cap"><h3>Детектив клуб</h3><p><span>${ic('users', 14)}4–8</span><span>${ic('clock', 14)}45 хв</span></p></div></article>
      <article class="game-c is-soon"><div class="pic">${artAridnyk()}<span class="pill pill--tag">у планах</span></div><div class="cap"><h3>Арідник</h3><p><span>${ic('users', 14)}1–4</span><span>${ic('clock', 14)}60 хв</span></p></div></article>
      <div class="side">
        <div class="rcard"><span class="chips">${chip('taras', { size: 32 })}${chip('lesia', { size: 32 })}${chip('solia', { size: 32 })}</span><div class="rc-t"><span>Тарас, Леся, Соля</span><small><i></i>двоє онлайн</small></div>${btn('Сховати', { cls: 'bt--sm bt--ghost' })}</div>
        <div class="rcard"><span class="chips">${chip('yulia', { size: 32 })}${chip('ostap', { size: 32 })}</span><div class="rc-t"><span>Юля, Остап</span><small>грали в суботу</small></div>${btn('Сховати', { cls: 'bt--sm bt--ghost' })}</div>
        <div class="side-b"><label class="code-f"><span>Код кімнати</span><b>${ic('right', 18)}</b></label>${btn('Нова кімната', { icon: 'plus' })}</div>
      </div>
    </section>
  </main>
</div>`;
  return { title: 'вхід', cls: '', css: ENTRY_CSS, body };
}

/* ======================= КІМНАТА ======================= */
const ROOM_CSS = D_CSS + `
.room{display:grid;grid-template-rows:104px minmax(0,1fr) 72px;row-gap:32px;min-height:0}
.rm-top{display:flex;justify-content:space-between;align-items:stretch}
.rm-title{display:flex;flex-direction:column;justify-content:space-between}
.rm-title h1{font:600 32px/40px var(--fd);letter-spacing:-.03em}
.rm-meta{display:flex;align-items:center;gap:8px;height:40px;font:500 15px/1 var(--fb);color:var(--t2)}
.rm-meta .fact{display:inline-flex;align-items:center;gap:8px;margin-right:12px}
.rm-meta .fact .ic{color:var(--t3)}
.rm-meta .vr{width:1px;height:24px;background:var(--line);margin:0 12px 0 4px}
.rm-games{display:flex;gap:16px}
.gcard{position:relative;width:208px;height:104px;border-radius:16px;color:var(--t1);overflow:hidden;border:1px solid var(--line);background:var(--s1);display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;padding:14px 16px;font:600 15px/1.2 var(--fb)}
.gcard .art{opacity:.78}
.gcard>span{position:relative}
.rm-stage{display:grid;grid-template-columns:224px 848px 224px;column-gap:32px;min-height:0}
.rm-stage .tilt{--bh:668px;--rx:51.650deg;align-self:end;height:372px;margin-bottom:28px}
.rm-stage .tilt .board{--tg:12px}
.rm-stage .tilt .tl{--h:12px}
/* місця команди */
.seat{display:flex;flex-direction:column;min-height:0}
.seat-t{display:flex;align-items:center;gap:10px;height:24px;font:600 20px/1 var(--fb);letter-spacing:-.01em}
.seat-t i{width:10px;height:10px;border-radius:3px;background:var(--tc);flex:none}
.seat-m{display:flex;align-items:center;gap:8px;margin-top:8px;height:24px;font:500 13px/1 var(--fb);color:var(--t2)}
.seat ul{list-style:none;display:flex;flex-direction:column;gap:20px;margin-top:28px}
.seat li{display:flex;align-items:center;gap:16px;height:78px;position:relative}
.who{display:flex;flex-direction:column;gap:8px;min-width:0}
.who-n{display:flex;align-items:center;gap:8px;font:600 20px/1 var(--fb);letter-spacing:-.01em;white-space:nowrap}
.who-s{display:flex;align-items:center;gap:10px;font:500 13px/1 var(--fb);color:var(--t2);white-space:nowrap}
.who-s .role{color:var(--tc-t)}
.who-s .wins{display:inline-flex;align-items:center;gap:4px}
.who-s .wins .ic{color:var(--t3)}
.is-away .who-n{color:var(--t3)}
.seat--r{align-items:flex-end}
.seat--r .seat-t,.seat--r li,.seat--r .who-n,.seat--r .who-s{flex-direction:row-reverse}
.seat--r .who{align-items:flex-end}
/* меню гравця у ведучого */
.seat li.is-open::before{content:"";position:absolute;inset:-8px -8px -6px;border-radius:16px;background:var(--s1);border:1px solid var(--line)}
.seat li.is-open>.pc,.seat li.is-open>.who,.seat li.is-open>.more{position:relative}
.seat li .more{margin-left:auto;width:32px;height:32px;border-radius:8px;display:grid;place-items:center;color:var(--t1);background:var(--s3)}
.pop{position:absolute;left:-8px;right:-8px;top:calc(100% + 12px);z-index:2;padding:6px;border-radius:16px;background:var(--s3);border:1px solid var(--line2);box-shadow:0 1px 0 rgb(0 0 0/.5),0 4px 8px rgb(0 0 0/.4);display:flex;flex-direction:column}
.pop button{height:40px;padding:0 10px;border-radius:10px;display:flex;align-items:center;gap:10px;font:500 15px/1 var(--fb);color:var(--t1)}
.pop button .ic{color:var(--t2)}
/* док: ліворуч моя роль, праворуч запуск */
.rm-dock{border-radius:20px;background:var(--s1);border:1px solid var(--line);display:flex;align-items:center;gap:8px;padding:0 10px 0 16px}
.rm-dock .bp{--bh:48px;border-radius:12px;margin-bottom:-4px}
.rm-dock .bp::before,.rm-dock .bp-f{border-radius:12px}
.rm-dock .bp-f{padding:0 28px 0 22px}
.myrole{display:flex;align-items:center;gap:12px;font:600 20px/1 var(--fb);letter-spacing:-.01em;white-space:nowrap;margin-right:16px}
.myrole .tc{color:var(--tc-t)} .myrole .sep{color:var(--t3);margin:0 -4px}
.rm-dock .sp{flex:1}
`;

const who = (id, { role = '', me = false, off = false } = {}) => `<div class="who"><div class="who-n"><span>${P[id].n}</span>${me ? '<span class="pill pill--me">ти</span>' : ''}</div><div class="who-s">${off ? '<span>офлайн</span>' : `${role ? `<span class="role">${role}</span>` : ''}<span class="wins num">${ic('cup', 14)}${P[id].w}</span>`}</div></div>`;

export function room() {
  const body = `
<div class="d">
  <header class="hd">
    <div class="hd-l">${logo()}</div>
    <span></span>
    <div class="hd-r">${invite()}${sound()}${meChip('ivan')}</div>
  </header>
  <main class="room">
    <section class="rm-top">
      <div class="rm-title">
        <h1>Кодові імена</h1>
        <div class="rm-meta">
          <span class="fact">${ic('users', 18)}4–12 гравців</span><span class="fact">${ic('clock', 18)}15 хв</span>
          ${btn('Правила', { icon: 'rules', cls: 'bt--sm' })}
          <span class="vr"></span>
          <div class="seg">${ic('timer', 18)}<button>вимк</button><button>60 с</button><button class="is-on">90 с</button><button>120 с</button></div>
          ${btn('Свої слова', { icon: 'words', cls: 'bt--sm' })}
        </div>
      </div>
      <div class="rm-games">
        <button class="gcard">${artDetective('-136 26 352 176')}<span>Детектив клуб</span><span class="pill pill--tag">скоро</span></button>
        <button class="gcard">${artAridnyk('-136 38 352 176')}<span>Арідник</span><span class="pill pill--tag">у планах</span></button>
      </div>
    </section>
    <section class="rm-stage">
      <aside class="seat ta">
        <h2 class="seat-t"><i></i>Помаранчеві</h2>
        <div class="seat-m"><span>8 слів</span></div>
        <ul>
          <li>${chip('marko', { size: 72, eye: 'a' })}${who('marko', { role: 'підказує' })}</li>
          <li class="is-open">${chip('denys', { size: 72 })}${who('denys')}<button class="more" aria-label="Денис">${ic('more', 18)}</button>
            <div class="pop"><button>${ic('eye', 18)}Підказуватиме</button><button>${ic('swap', 18)}До синіх</button><button>${ic('x', 18)}У глядачі</button></div>
          </li>
        </ul>
      </aside>
      ${tilt({ colors: ART_KEY })}
      <aside class="seat seat--r tb">
        <h2 class="seat-t"><i></i>Сині</h2>
        <div class="seat-m"><span>9 слів</span><span class="pill pill--team">починають</span></div>
        <ul>
          <li>${chip('olya', { size: 72, eye: 'b' })}${who('olya', { role: 'підказує' })}</li>
          <li>${chip('ivan', { size: 72, me: true, crown: true })}${who('ivan', { me: true })}</li>
          <li class="is-away">${chip('katia', { size: 72, off: true })}${who('katia', { off: true })}</li>
        </ul>
      </aside>
    </section>
    <footer class="rm-dock">
      <div class="myrole tb">${chip('ivan', { size: 40 })}<span class="tc">Сині</span><span class="sep">·</span><span>відгадуєш</span></div>
      ${btn('Підказувати', { icon: 'eye' })}${btn('Змінити команду', { icon: 'swap' })}${btn('Дивитися')}
      <span class="sp"></span>
      ${btn('Перемішати', { icon: 'shuffle' })}${btnP('Почати', { icon: 'play' })}
    </footer>
  </main>
</div>`;
  return { title: 'кімната', cls: '', css: ROOM_CSS, body };
}

/* ======================= ТЕЛЕФОН 390×844 ======================= */
const M_CSS = `
.m{width:100%;min-height:100vh;display:flex;flex-direction:column;padding:12px 12px 12px}
.mh{display:flex;align-items:center;gap:8px;height:44px;flex:none}
.mh .bt{height:44px;border-radius:12px}
.mh .bt--icon{width:44px}
.mh .sp{flex:1;min-width:0}
.me{width:44px;height:44px;display:grid;place-items:center;flex:none}
.turn{height:36px;padding:0 12px;border-radius:999px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:center;gap:8px;font:600 15px/1 var(--fb);white-space:nowrap;min-width:0}
.turn i{width:8px;height:8px;border-radius:50%;background:var(--tc);flex:none}
.turn .num{color:var(--t2);font-weight:500}
.bp{--bh:52px;border-radius:14px}
.bp::before,.bp-f{border-radius:14px}
.bp-f{font-size:17px;padding:0 16px}
@media (max-width:359px){.mh{gap:4px}.turn{padding:0 10px;gap:6px}}
`;

export function guesserM() {
  const css = M_CSS + `
.mscore{display:flex;justify-content:space-between;align-items:center;margin-top:16px;height:40px;flex:none}
.ms{display:flex;align-items:center;gap:10px}
.ms-n{display:flex;align-items:baseline;gap:6px;font:600 28px/1 var(--fd);letter-spacing:-.03em;color:var(--tc)}
.ms.tb .ms-n{margin-right:.03em}
.ms-n small{font:500 13px/1 var(--fb);letter-spacing:0;color:var(--t2)}
.ms-p{display:flex;gap:8px;align-items:center}
.board{--tg:4px;--wp:3px;--fs-cap:13px;--mi:7px;--ms:9px;--pi:5px;margin-top:16px;height:476px;flex:none}
.tl{--h:4px;--tr:10px}
.tl.is-mine{outline-offset:0}
.mhist{display:flex;gap:16px;margin-top:16px;font:600 13px/1 var(--fb);letter-spacing:.06em;flex:none}
.mhist span{display:inline-flex;align-items:center}
.mhist svg{width:8px;height:8px;margin-right:6px;color:var(--tc)}
.mhist b{font-weight:600;letter-spacing:0;color:var(--t2);margin-left:6px}
.mdock{--on:var(--s1);margin-top:auto;padding:12px;border-radius:20px;background:var(--s1);border:1px solid var(--line);display:flex;flex-direction:column;gap:12px;flex:none}
.clue{display:flex;align-items:center;gap:10px;height:44px;padding:0 4px}
.clue-w{font:600 28px/1 var(--fd);letter-spacing:-.02em;white-space:nowrap}
.clue-n{width:32px;height:32px;border-radius:8px;background:var(--tb);color:#070a1c;display:grid;place-items:center;font:700 17px/1 var(--fb);flex:none}
.clue-t{margin-left:auto;font:500 13px/1 var(--fb);color:var(--t2);white-space:nowrap}
.clue-t b{color:var(--t1)}
.acts{display:flex;gap:8px;align-items:flex-start}
.acts .bt{height:52px;border-radius:14px;padding:0 16px}
.acts .bp{flex:1;min-width:0}
@media (max-width:359px){.acts{flex-direction:column-reverse;align-items:stretch}.acts .bp{flex:none}.acts .bt{height:44px}.mh .me{display:none}.turn{padding:0 8px}}
`;
  const body = `
<div class="m is-blue">
  <header class="mh">
    ${btn('', { icon: 'back', cls: 'bt--icon', size: 20 })}
    ${btn('', { icon: 'crown', cls: 'bt--icon', size: 20 })}
    <span class="sp"></span>
    <div class="turn tb"><i></i><b>Хід синіх</b><span class="num">0:48</span></div>
    <span class="sp"></span>
    ${btn('', { icon: 'sound', cls: 'bt--icon', size: 20 })}
    <button class="me">${chip('ivan', { size: 32 })}</button>
  </header>
  <div class="mscore">
    <div class="ms ta"><span class="ms-n num"><small>ще</small>7</span><span class="ms-p">${chip('marko', { size: 28, eye: 'a' })}${chip('denys', { size: 28 })}</span></div>
    <div class="ms tb"><span class="ms-p">${chip('olya', { size: 28, eye: 'b' })}${chip('ivan', { size: 28, me: true })}${chip('katia', { size: 28 })}</span><span class="ms-n num"><small>ще</small>7</span></div>
  </div>
  ${board({ ...G3, lower: true, chipSize: 20 })}
  <div class="mhist"><span class="tb"><svg viewBox="0 0 16 16" aria-hidden="true">${MK.b}</svg>ПТАХ<b>2</b></span><span class="ta"><svg viewBox="0 0 16 16" aria-hidden="true">${MK.a}</svg>ЛІС<b>2</b></span></div>
  <div class="mdock">
    <div class="clue">${chip('olya', { size: 36, eye: 'b' })}<span class="clue-w">РІКА</span><span class="clue-n">2</span><span class="clue-t">ще <b>3</b> спроби</span></div>
    <div class="acts">${btn('Завершити хід')}${btnP('Відкрити МІСТ')}</div>
  </div>
</div>`;
  return { title: 'Кодові імена · відгадуєш', cls: 'is-m', css, body };
}

export function roomM() {
  const css = M_CSS + `
.mh .invite{height:44px;border-radius:12px;background:var(--s2);border:1px solid var(--line);display:inline-flex;align-items:stretch;font:600 15px/1 var(--fb);white-space:nowrap;min-width:0}
.mh .invite>*{display:inline-flex;align-items:center;gap:8px;padding:0 12px}
.mh .invite .ic{color:var(--t2)}
.mh .invite .code{border-left:1px solid var(--line);color:var(--t2);letter-spacing:.08em}
.mh .spark{margin-right:4px}
.mt{margin-top:20px;flex:none}
.mt h1{display:flex;align-items:center;gap:8px;font:600 28px/32px var(--fd);letter-spacing:-.03em}
.mt h1 .ic{color:var(--t2)}
.mt p{display:flex;align-items:center;gap:14px;margin-top:10px;height:20px;font:500 15px/1 var(--fb);color:var(--t2)}
.mt p span,.mt p button{display:inline-flex;align-items:center;gap:6px}
.mt p .ic{color:var(--t3)}
.mt p button{color:var(--t1);font-weight:600}
.tilt{--bh:300px;--rx:58deg;--pp:1100px;height:148px;margin-top:16px;flex:none}
.tilt .board{--tg:6px}
.tilt .tl{--h:7px;--tr:8px}
.mteams{display:grid;grid-template-columns:1fr 1fr;column-gap:12px;margin-top:20px;flex:none}
.seat-t{display:flex;align-items:center;gap:8px;height:20px;font:600 17px/1 var(--fb);letter-spacing:-.01em}
.seat-t i{width:9px;height:9px;border-radius:3px;background:var(--tc);flex:none}
.seat-m{display:flex;align-items:center;gap:8px;margin-top:8px;height:24px;font:500 13px/1 var(--fb);color:var(--t2)}
.seat ul{list-style:none;display:flex;flex-direction:column;gap:12px;margin-top:12px}
.seat li{display:flex;align-items:center;gap:14px;height:53px}
.who{display:flex;flex-direction:column;gap:7px;min-width:0}
.who-n{display:flex;align-items:center;gap:6px;font:600 15px/1 var(--fb);white-space:nowrap}
.who-s{display:flex;align-items:center;gap:8px;font:500 13px/1 var(--fb);color:var(--t2);white-space:nowrap}
.who-s .role{color:var(--tc-t)}
.who-s .wins{display:inline-flex;align-items:center;gap:4px}
.who-s .wins .ic{color:var(--t3)}
.is-away .who-n{color:var(--t3)}
.seat--r{display:flex;flex-direction:column;align-items:flex-end}
.seat--r .seat-t,.seat--r li,.seat--r .who-n,.seat--r .who-s{flex-direction:row-reverse}
.seat--r .who{align-items:flex-end}
.mrole{margin-top:auto;display:flex;flex-direction:column;gap:12px;flex:none}
.mopts{display:flex;gap:8px;margin-top:12px;flex:none}
.mopts .seg{height:44px;flex:none}
.mopts .seg>.ic{margin:0 4px 0 6px}
.mopts .seg button{height:34px;padding:0 7px}
.mopts .bt{height:44px;border-radius:10px;padding:0 12px;flex:1;min-width:0}
.myrole{display:flex;align-items:center;gap:10px;font:600 17px/1 var(--fb);letter-spacing:-.01em;white-space:nowrap}
.myrole .tc{color:var(--tc-t)} .myrole .sep{color:var(--t3);margin:0 -3px}
.mrole-a{display:flex;flex-wrap:wrap;gap:6px}
.mrole-a .bt{height:44px;border-radius:10px;padding:0 10px;flex:1 1 auto}
.mgo{display:flex;gap:8px;margin-top:12px;align-items:flex-start;flex:none}
.mgo .bt{height:52px;width:52px;border-radius:14px}
.mgo .bp{flex:1;min-width:0}
@media (max-width:359px){.mh .invite>*{padding:0 9px}.mh .invite>button:first-child span{display:none}.mopts .seg>.ic{display:none}.mopts{flex-wrap:wrap}.mopts .seg{flex:1 0 100%;justify-content:space-between}.mopts .bt{flex:1 0 100%}.who-s .role+.wins{display:none}.seat li{gap:8px}}
`;
  const body = `
<div class="m">
  <header class="mh">
    ${spark(28)}
    <div class="invite"><button>${ic('link', 18)}<span>Запросити</span></button><button class="code num">6579</button></div>
    <span class="sp"></span>
    ${btn('', { icon: 'sound', cls: 'bt--icon', size: 20 })}
    <button class="me">${chip('ivan', { size: 32 })}</button>
  </header>
  <div class="mt">
    <h1><span>Кодові імена</span>${ic('down', 22)}</h1>
    <p><span>${ic('users', 16)}4–12</span><span>${ic('clock', 16)}15 хв</span><button>${ic('rules', 16)}Правила</button></p>
  </div>
  ${tilt({ colors: ART_KEY })}
  <div class="mteams">
    <section class="seat ta">
      <h2 class="seat-t"><i></i>Помаранчеві</h2>
      <div class="seat-m"><span>8 слів</span></div>
      <ul>
        <li>${chip('marko', { size: 48, eye: 'a' })}${who('marko', { role: 'підказує' })}</li>
        <li>${chip('denys', { size: 48 })}${who('denys')}</li>
      </ul>
    </section>
    <section class="seat seat--r tb">
      <h2 class="seat-t"><i></i>Сині</h2>
      <div class="seat-m"><span>9 слів</span><span class="pill pill--team">починають</span></div>
      <ul>
        <li>${chip('olya', { size: 48, eye: 'b' })}${who('olya', { role: 'підказує' })}</li>
        <li>${chip('ivan', { size: 48, me: true, crown: true })}${who('ivan', { me: true })}</li>
        <li class="is-away">${chip('katia', { size: 48, off: true })}${who('katia', { off: true })}</li>
      </ul>
    </section>
  </div>
  <div class="mrole">
    <div class="myrole tb">${chip('ivan', { size: 28 })}<span class="tc">Сині</span><span class="sep">·</span><span>відгадуєш</span></div>
    <div class="mrole-a">${btn('Підказувати')}${btn('Змінити команду')}${btn('Дивитися')}</div>
  </div>
  <div class="mopts">
    <div class="seg">${ic('timer', 18)}<button>вимк</button><button>60 с</button><button class="is-on">90 с</button><button>120 с</button></div>
    ${btn('Свої слова', { icon: 'words' })}
  </div>
  <div class="mgo">${btn('', { icon: 'shuffle', cls: 'bt--icon', size: 22 })}${btnP('Почати', { icon: 'play' })}</div>
</div>`;
  return { title: 'кімната', cls: 'is-m', css, body };
}

export const SCREENS = { entry, room, captain, guesser, 'room-m': roomM, 'guesser-m': guesserM };
