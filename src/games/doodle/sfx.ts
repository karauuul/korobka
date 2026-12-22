// Звук «Каляк»: новий аркуш у руках і на показі, останні секунди, сердечко, кінець. Малювання мовчить.
import { play } from '../../shared/audio.ts';

export const sheet = () => play('snap', 0.8);
export const deal = () => play('shuffle');
export const hurry = () => play('wood');
export const heart = () => play('tuk');
export const end = (after: number) => { const t = setTimeout(() => play('end'), after); return () => clearTimeout(t); };
