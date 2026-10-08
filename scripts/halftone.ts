// Один раз: напівтоновий конус світла на великій кришці (spec 1.4). Результат комітимо.
// Растр 7 px під 15deg, радіус точки йде від 3.0 px біля джерела до 0.6 px на краю. Замість тисяч кіл у розмітці
// 13 вкладених зон: кожна зона це візерунок з точками свого радіуса, обрізаний по ізолінії. Візерунки в одних координатах,
// тож більша точка лягає рівно на меншу, і градієнт читається безперервним. Біла маска: колір дає прямокутник під нею.
// Запуск: node scripts/halftone.ts (переписує блок між <!--cone--> і <!--/cone--> у index.html і room.html)
import { readFileSync, writeFileSync } from 'node:fs';

const APEX = [430, -110], TILT = 7, HALF = 17, LEN = 720; // вершина за верхнім краєм кришки, нахил осі, половина кута, довжина (px кришки)
const R0 = 0.6, R1 = 3.0, STEP = 0.2, SCREEN = 7;
const f = (t: number, u: number) => (1 - u * u) * (1 - 0.5 * t); // t: частка довжини від вершини, u: частка півширини від осі

const rad = (TILT * Math.PI) / 180, tan = Math.tan((HALF * Math.PI) / 180);
const toLid = (along: number, lat: number) => [APEX[0] + lat * Math.cos(rad) - along * Math.sin(rad), APEX[1] + lat * Math.sin(rad) + along * Math.cos(rad)];
const n = (v: number) => String(Math.round(v * 10) / 10);

const levels = Math.round((R1 - R0) / STEP);
let defs = '';
let uses = '';
for (let k = 0; k <= levels; k++) {
  const r = R0 + k * STEP, need = k / levels; // зона, де f ≥ need
  const right: number[][] = [], left: number[][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, room = 1 - 0.5 * t;
    if (room < need) break;
    const u = Math.sqrt(Math.max(0, 1 - need / room)), w = t * LEN * tan * u;
    right.push(toLid(t * LEN, w)); left.unshift(toLid(t * LEN, -w));
  }
  if (right.length < 2) continue;
  const pts = [...right, ...left].map(([x, y]) => `${n(x)} ${n(y)}`).join(' ');
  defs += `<pattern id="ht${k}" width="${SCREEN}" height="${SCREEN}" patternUnits="userSpaceOnUse" patternTransform="rotate(15)"><circle cx="3.5" cy="3.5" r="${n(r)}" fill="#fff"/></pattern>`;
  uses += `<path fill="url(#ht${k})" d="M${pts}z"/>`;
}
const block = `<!--cone--><defs>${defs}<mask id="cone" maskUnits="userSpaceOnUse" x="0" y="0" width="700" height="520">${uses}</mask></defs><!--/cone-->`;

for (const file of ['index.html', 'room.html']) {
  const url = new URL(`../${file}`, import.meta.url);
  const html = readFileSync(url, 'utf8');
  if (!html.includes('<!--cone-->')) continue;
  writeFileSync(url, html.replace(/<!--cone-->[\s\S]*?<!--\/cone-->/, block));
  console.log(file, block.length, 'B');
}
