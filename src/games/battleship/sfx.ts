// Звук Морського бою: флот на воді, промах, влучання, корабель на дні, кінець.
import { feel, play } from '../../shared/audio.ts';

export const deal = () => play('shuffle');
export const miss = () => play('tuk');
export const hit = () => play('wood');
export const sunk = () => feel('stamp');
export const end = (after: number) => { const t = setTimeout(() => play('end'), after); return () => clearTimeout(t); };
