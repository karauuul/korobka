// Маска балу як React-SVG з тих самих даних, що й рядок для головної (art.ts).
import { createElement, type ReactNode } from 'react';
import { ART, BACK, type El } from './art.ts';
import type { Mask } from './types.ts';

// stroke-width → strokeWidth: React чекає camelCase для SVG-атрибутів
const camel = (a: Record<string, string | number>) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), v]));
const node = (e: El, k: number): ReactNode => createElement(e[0], { key: k, ...camel(e[1]) }, ...(e[2] ?? []).map(node));

/** bg: з тлом картки (віяло, підсумки); без нього лише маска (лице картки має своє тло в CSS). */
export function MaskSvg({ m, bg = false, className }: { m: Mask | 'back'; bg?: boolean; className?: string }) {
  const els = m === 'back' ? BACK : bg ? [['rect', { width: 100, height: 100, fill: ART[m].bg }] as El, ...ART[m].els] : ART[m].els;
  return <svg className={className} viewBox="0 0 100 100" aria-hidden="true">{els.map(node)}</svg>;
}

/** Арт гри для плиток кімнати й перемикача: віяло з п’яти масок на тлі балу. */
export const FAN: Mask[] = ['fox', 'peacock', 'lion', 'cat', 'moth'];
export function MaskFan({ className }: { className?: string }) {
  return (
    <div className={className ? `art-mk ${className}` : 'art-mk'} aria-hidden="true">
      <div className="mkfan">{FAN.map((m) => <i key={m} style={{ background: ART[m].bg }}><MaskSvg m={m} /></i>)}</div>
    </div>
  );
}
