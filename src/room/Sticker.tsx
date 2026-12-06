// Наліпка реакції як React-SVG з тих самих даних, що й рядок (shared/stickers.ts). Вузли будуються раз на модуль: дані статичні.
import { createElement, memo, type ReactNode } from 'react';
import { STICKERS, type El } from '../shared/stickers.ts';

const camel = (a: Record<string, string | number>) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), v]));
const node = (e: El, k: number): ReactNode => createElement(e[0], { key: k, ...camel(e[1]) }, ...(e[2] ?? []).map(node));
const NODES = STICKERS.map((s) => s.els.map(node));

export const Sticker = memo(function Sticker({ i, className }: { i: number; className?: string }) {
  return <svg className={className ?? 'stk'} viewBox="0 0 100 100" aria-hidden="true">{NODES[i]}</svg>;
});
