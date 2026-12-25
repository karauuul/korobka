// Картонна коробка на елементі кімнати: лице з клапаном у .ct усередині box, задня стінка в .ct--back. Спільне для дока лобі й
// запрошення, тож без React. Розмір веде ResizeObserver: він спрацьовує і тоді, коли стилі прийшли пізніше за розмітку (WebKit на них не чекає).
import { carton } from '../shared/carton.ts';

/** box: елемент, у якому лежить .ct (розмір беремо з того, відносно чого він стоїть); back: задня стінка. flap: висота клапана в px; fixed: коробка завжди йде за нижній край екрана (док телефона). */
export function boxUp(box: HTMLElement, back: HTMLElement, o: { phone: boolean; flap: number; fixed?: boolean }) {
  const front = box.querySelector<HTMLElement>(':scope>.ct')!;
  let drawn = '';
  const draw = () => {
    const on = front.offsetParent as HTMLElement | null, w = on?.offsetWidth ?? 0, h = on?.offsetHeight ?? 0, { phone } = o, u = phone ? Math.min(w / 390, 1.2) : Math.max(0.36, Math.min(0.62, w / 2600));
    if (!w || !h) return;
    // низ коробки видно, коли сторінка влазить; коли гортається, лице йде за край, щоб під ним не миготіли місця
    const out = o.fixed || document.documentElement.scrollHeight > innerHeight + 1 ? 200 : 0;
    const at = on!.getBoundingClientRect(), side = Math.round(Math.min(at.left, document.documentElement.clientWidth - at.right));
    const sig = [w, h, out, side].join();
    if (sig === drawn) return;   // перший виклик ResizeObserver приходить одразу після draw() нижче з тими самими розмірами
    drawn = sig;
    const c = carton({ w, h: h + out, bw: phone ? w - 12 * u : w, fh: h + out, flap: o.flap, u, phone, side });
    front.innerHTML = c.front;
    back.innerHTML = c.back;
    back.style.height = `${h}px`;
    box.closest<HTMLElement>('.app')?.style.setProperty('--bh', `${h}px`);
  };
  let raf = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
  ro.observe(front);
  ro.observe(document.body);
  draw();
  return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}
