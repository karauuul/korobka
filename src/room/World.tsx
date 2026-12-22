// Лобі стоїть у світі своєї гри, а місця у картонній коробці, як на головній: той самий малюнок (games/scene.ts, shared/carton.ts),
// лише розміри тут дає CSS (styles/box.css). У партії той самий світ уночі: небо й шари майже в темряві, стіл читається першим.
// З кінцем партії світло вмикається.
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameId } from '../games/meta.ts';
import { drawHero, drawWorld, sceneOf } from '../games/scene.ts';
import { off } from '../shared/motion.ts';
import { boxUp } from './box.ts';

/** Небо й шари світу на весь екран; колір рядка стану телефону такий самий. night: іде партія (палітра html.is-night, її бачать і чат, і діалоги). */
export function World({ game, night }: { game: GameId; night: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    ref.current!.innerHTML = drawWorld(sceneOf(game).world);
  }, [game]);
  useLayoutEffect(() => {
    const { world } = sceneOf(game), root = document.documentElement, meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
    root.classList.toggle('is-night', night);
    root.style.setProperty('--hue', world.night ?? world.on);
    if (meta) meta.content = night ? getComputedStyle(root).backgroundColor : world.sky[0];
    return () => { root.classList.remove('is-night'); if (meta) meta.content = '#0b0b0f'; };
  }, [game, night]);
  return <i className="rw" aria-hidden="true" ref={ref} />;
}

/** Герой гри, що визирає з-за поля; із запрошення прилітає той самий (invite.ts, --vt: hero). cheer: за скільки мс зробити свій рух. */
export function Hero({ game, cheer }: { game: GameId; cheer?: number }) {
  const ref = useRef<HTMLElement>(null), { hero } = sceneOf(game);
  useLayoutEffect(() => { ref.current!.innerHTML = drawHero(hero); }, [hero]);
  useEffect(() => {
    if (!cheer) return;
    const t = setTimeout(() => { if (!off()) ref.current!.querySelectorAll('.tilt').forEach((e) => hero.act?.(e)); }, cheer);
    return () => clearTimeout(t);
  }, []);
  return <span className="hero rhero" aria-hidden="true" data-vt="" ref={ref} style={{ aspectRatio: hero.vb[2] / hero.vb[3], '--eye': ((hero.eye - hero.vb[1]) / hero.vb[3]).toFixed(3), '--vt': 'hero' } as CSSProperties} />;
}

/** Картон під доком (стоїть у ньому останнім); задня стінка це .ct--back просто перед доком, за місцями. fixed: низ коробки за краєм екрана. */
export function Carton({ phone, fixed = phone }: { phone: boolean; fixed?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const dock = ref.current!.parentElement!;
    return boxUp(dock, dock.previousElementSibling as HTMLElement, { phone, fixed, flap: phone ? 9 : innerHeight < 520 ? 7 : 15 });
  }, [phone, fixed]);
  return <i className="ct" ref={ref} aria-hidden="true" />;
}
