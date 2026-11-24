// Збирає HTML-макети з kit.mjs і screens.mjs: node build.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { page } from './kit.mjs';
import { SCREENS } from './screens.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
for (const [name, make] of Object.entries(SCREENS)) {
  const s = make();
  writeFileSync(`${dir}${name}.html`, page(`коробка · ${s.title}`, s.cls, s.css, s.body));
}
console.log('зібрано: ' + Object.keys(SCREENS).join(', '));
