// Звук «Свідків»: роздача, відповідь, хибно назвали, кінець.
import { play } from '../../shared/audio.ts';

export const deal = () => play('shuffle');
export const said = () => play('tuk');
export const wrong = () => play('wood');
export const end = (after: number) => { const t = setTimeout(() => play('end'), after); return () => clearTimeout(t); };
