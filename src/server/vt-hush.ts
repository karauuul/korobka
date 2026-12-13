// Згода на перехід між сторінками вбудована в <head> до зовнішнього CSS: Chromium перевіряє @view-transition на оновленні стилю,
// що буває ще до того, як застосовано room.css чи entry.css, і тоді обриває перехід («opt-in disabled»). Відмову під
// prefers-reduced-motion дає base.css: він далі в каскаді, тож navigation:none перемагає.
export const VT_OPT_IN = '@view-transition{navigation:auto}';

// Перехід між сторінками (@view-transition) браузер пропускає чи обриває (прихована вкладка, швидкий клік, холодний вхід,
// коли перший кадр приходить раніше за модуль сторінки), і тоді його проміси падають у консоль як uncaught. Глушимо лише їх.
// Вбудованим класичним скриптом у <head> (без запиту, до pagereveal); сервер дозволяє саме його хешем у CSP. Це запобіжник:
// перехід, що мав відбутися, з VT_OPT_IN не обривається.
import { createHash } from 'node:crypto';

// Обірваний до pagereveal перехід подія вже не віддає, тож його відмову ловимо в unhandledrejection, лише DOMException переходу.
// html.is-nav-vt лише на час переходу між сторінками: тоді й тільки тоді в стола є ім’я (base.css). Стара сторінка ставить
// клас у pageswap (до знімка), нова в pagereveal (до першого кадру) і знімає, коли перехід скінчився чи його немає (зокрема
// повернення з bfcache). Поза переходом імен немає, як і в переходах усередині кімнати (html.is-vt, shared/vt.ts).
// self.kbVt: що сталося з переходом на цій сторінці (none без переходу; started → ready → done або aborted), для e2e; init-скрипт Playwright буває пізніший за pagereveal.
// Учасник щойно з плити гри головної (shared/fly.ts, sessionStorage kb-fly): до першого кадру кімнати на місці плити стоїть плита
// того самого кольору (.fly-ghost), і перехід між сторінками переносить стару плиту на неї. Тут, бо модуль кімнати буває пізніший
// за перший кадр; модуль (fly.ts hold) далі веде її сам. Лише раз: запис прибирає кімната, коли дошка вилетіла. Без «<»: тест
// знаходить скрипт у відданому HTML за [^<]*.
const FLY_GHOST = "try{const s=JSON.parse(sessionStorage.getItem('kb-fly')||'null');" +
  "if(s&&s.path===location.pathname&&5e3>Date.now()-s.t&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.querySelector('.fly-ghost')){" +
  "const g=document.createElement('div');g.className='fly-ghost';g.setAttribute('aria-hidden','true');" +
  "g.style.cssText='position:fixed;left:'+s.r[0]+'px;top:'+s.r[1]+'px;width:'+s.r[2]+'px;height:'+s.r[3]+'px;border-radius:'+s.rad+';background:'+s.bg+';z-index:50;pointer-events:none';" +
  "document.documentElement.append(g)}}catch{}";
// Поки їде React, уже йде рукостискання. Лише в пам’яті цього документа, до одного
// підхоплення в net.ts. Якщо модуль не доїхав або черга велика, з’єднання відкидаємо.
const EARLY = "try{const id=document.documentElement.dataset.socket;function open(id){delete self.kbJoin;" +
  "const ws=new WebSocket((location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws?room='+encodeURIComponent(id)+'&v=2'),queue=[];" +
  "let n=0;const timer=setTimeout(stop,8000);function clear(){delete self.kbSocket;clearTimeout(timer);ws.onclose=ws.onmessage=null}" +
  "function stop(){clear();ws.close()}ws.onclose=stop;ws.onmessage=e=>{if((n+=e.data.length)>262144||queue.length>=64)stop();else queue.push([e.data,Date.now()])};" +
  "self.kbSocket=()=>{clear();return{id,ws,queue}}}if(!document.prerendering){if(id)open(id);else if(id==='')self.kbJoin=open}}catch{}";
export const VT_HUSH = EARLY + "const c=document.documentElement.classList,q=()=>{};" +
  "addEventListener('pageswap',e=>{const v=e.viewTransition;if(!v)return;c.add('is-nav-vt');for(const k of['ready','finished','updateCallbackDone'])v[k].catch(q)});" +
  "addEventListener('pagereveal',e=>{" + FLY_GHOST + "const v=e.viewTransition;if(!v){c.remove('is-nav-vt');self.kbVt='none';return}c.add('is-nav-vt');self.kbVt='started';" +
  "const no=()=>{self.kbVt='aborted'},end=()=>c.remove('is-nav-vt');v.ready.then(()=>{if(self.kbVt==='started')self.kbVt='ready'},no);" +
  "v.finished.then(()=>{if(self.kbVt==='ready')self.kbVt='done'},no).finally(end);v.updateCallbackDone.catch(no)});" +
  "addEventListener('unhandledrejection',e=>{const r=e.reason;if(r instanceof DOMException&&/^Transition was /.test(r.message)){self.kbVt='aborted';c.remove('is-nav-vt');e.preventDefault()}})";
/** Джерело CSP для цього скрипта: 'sha256-…' від точного тексту між тегами. */
export const VT_HUSH_CSP = `'sha256-${createHash('sha256').update(VT_HUSH).digest('base64')}'`;
