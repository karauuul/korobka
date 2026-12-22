// Вбудований у <head> room.html класичний скрипт (без запиту); сервер дозволяє саме його хешем у CSP.
import { createHash } from 'node:crypto';

// Поки їде React, уже йде рукостискання. Лише в пам’яті цього документа, до одного
// підхоплення в net.ts. Якщо модуль не доїхав або черга велика, з’єднання відкидаємо.
export const EARLY = "try{const id=document.documentElement.dataset.socket;function open(id){delete self.kbJoin;" +
  "const ws=new WebSocket((location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws?room='+encodeURIComponent(id)+'&v=2'),queue=[];" +
  "let n=0;const timer=setTimeout(stop,8000);function clear(){delete self.kbSocket;clearTimeout(timer);ws.onclose=ws.onmessage=null}" +
  "function stop(){clear();ws.close()}ws.onclose=stop;ws.onmessage=e=>{if((n+=e.data.length)>262144||queue.length>=64)stop();else queue.push([e.data,Date.now()])};" +
  "self.kbSocket=()=>{clear();return{id,ws,queue}}}if(!document.prerendering){if(id)open(id);else if(id==='')self.kbJoin=open}}catch{}";
/** Джерело CSP для цього скрипта: 'sha256-…' від точного тексту між тегами. */
export const EARLY_CSP = `'sha256-${createHash('sha256').update(EARLY).digest('base64')}'`;
