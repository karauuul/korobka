# Обкладинки ігор картинками для кімнати: src/assets/cover-<id>.svg з тих самих карток, що на головній (src/games/<id>/home.ts, cover()).
# У зображенні свого шрифту немає, тож слова тут контурами. Запуск після зміни обкладинки: python scripts/covers.py (fonttools, brotli)
import json, re, subprocess
from pathlib import Path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONT = instantiateVariableFont(TTFont(ROOT / 'src/styles/fonts/unbounded-uk.woff2'), {'wght': 700})
GLYPHS, CMAP, UPM = FONT.getGlyphSet(), FONT.getBestCmap(), FONT['head'].unitsPerEm

JS = """
import { createServer } from 'vite';
const v = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
const { homeOf } = await v.ssrLoadModule('/src/games/home.ts');
const { GAME_IDS } = await v.ssrLoadModule('/src/games/meta.ts');
console.log('@@' + JSON.stringify(Object.fromEntries(GAME_IDS.map((id) => [id, homeOf(id)?.cover() ?? '']))));
process.exit(0);
"""


def outline(m):
    a = dict(re.findall(r'([\w-]+)="([^"]*)"', m[1]))
    k, names = float(a['font-size']) / UPM, [CMAP[ord(c)] for c in m[2]]
    x = float(a['x']) - sum(GLYPHS[n].width for n in names) * k / 2
    pen = SVGPathPen(GLYPHS, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    for n in names:
        GLYPHS[n].draw(TransformPen(pen, (k, 0, 0, -k, x, float(a['y']))))
        x += GLYPHS[n].width * k
    turn = f' transform="{a["transform"]}"' if 'transform' in a else ''
    return f'<path fill="{a["fill"]}"{turn} d="{pen.getCommands()}"/>'


def cover(html):
    cards = []
    for i, (head, body) in enumerate(re.findall(r'<svg ([^>]*)>(.*?)</svg>', html)):
        x, y, r = re.search(r'translate\((-?[\d.]+)(?:px)?,\s*(-?[\d.]+)(?:px)?\)\s*rotate\((-?[\d.]+)deg\)', head).groups()
        _, _, w, h = map(float, re.search(r'viewBox="([^"]+)"', head)[1].split())
        k = max(150 / w, 200 / h)
        # праву бічну картку плитка ріже краєм, слово на ній було б половиною (як home.css .hfan svg:nth-child(2) text)
        body = re.sub(r'<text ([^>]*)>([^<]*)</text>', '' if i == 1 else outline, body)
        cards.append(f'<g transform="translate({x} {y}) rotate({r})"><rect x="-75" y="-97" width="150" height="200" rx="14" fill="#0a080a"/>'
                     f'<g clip-path="url(#c)"><g transform="translate({-w * k / 2:g} {-h * k / 2:g}) scale({k:.4g})">{body}</g></g></g>')
    # рамка: верх середньої картки на 16 від верху, вісь стосу посередині
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-170 -130 340 270"><clipPath id="c"><rect x="-75" y="-100" width="150" height="200" rx="14"/></clipPath>'
            f'<g transform="rotate(-4)">{"".join(cards)}</g></svg>\n')


out = subprocess.run(['node', '--input-type=module', '-e', JS], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True).stdout
for id, html in json.loads(out.split('@@', 1)[1]).items():
    svg = cover(html)
    (ROOT / f'src/assets/cover-{id}.svg').write_text(svg, encoding='utf8', newline='\n')
    print(id, len(svg))
