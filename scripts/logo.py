# Лого «Вирубка» (decisions-log 2026-12-04): фішка, край якої повторює контур знака-іскри, далі рівне тіло під слово.
# Пише src/assets/logo.svg (знак і слово) та src/assets/logo-mark.svg (лише голова зі знаком). Слово в контурах Unbounded 600,
# тож ассет не залежить від шрифту. Потрібні shapely і fonttools (з brotli): python scripts/logo.py [--debug out.html]
# Одиниці: 1em = 100u, y вниз, базова лінія слова y=0.
import os, re, sys
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
from shapely import affinity as AF
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
T1, OR, FACE, EDGE = '#f3f1ec', '#ff6b3d', '#2d2e3b', '#1a1b24'
MARK_D = ('M98 19C106 5 121 9 125 24L130 49C132 57 138 60 145 57L169 47C184 41 194 55 184 67L168 89C163 96 165 101 173 105L189 113'
          'C204 121 199 138 181 138L154 139C145 139 142 144 144 152L149 174C153 191 137 198 127 184L111 164C106 157 100 157 94 164'
          'L77 186C66 199 50 190 56 174L63 151C65 144 61 139 53 139L26 141C8 142 4 126 19 117L40 105C47 101 48 95 42 89L24 70'
          'C12 57 23 43 39 49L65 59C72 62 78 59 81 51ZM97 82C86 82 78 91 79 103C80 115 90 122 102 120C114 118 121 108 118 97C116 88 108 81 97 82Z')
MC, MW = (104.41, 104.33), 188.06            # центр отвору знака і його ширина
CY, INK0, INK1 = -30, 6, 511                 # вісь фішки; чорнило слова від INK0 до INK1
CHX = [0, 66, 141, 218, 293, 368, 434]       # початки літер «коробка»: Unbounded 600, letter-spacing -.04em (виміряно в Chromium)
Q, EH, SH, HL = 24, 18, 5, 3.5               # сегментів на чверть кола; грань, тінь, світлий верх лиця

def flatten(d, n=16):
    toks = re.findall(r'[MLCZ]|-?\d+\.?\d*', d); i = 0; subs = []; pts = []; cur = None; cmd = 'L'
    while i < len(toks):
        t = toks[i]
        if t == 'M':
            if pts: subs.append(pts)
            cur = (float(toks[i + 1]), float(toks[i + 2])); pts = [cur]; i += 3; cmd = 'L'
        elif t in 'LC': cmd = t; i += 1
        elif t == 'Z': subs.append(pts); pts = []; i += 1
        elif cmd == 'L': cur = (float(toks[i]), float(toks[i + 1])); pts.append(cur); i += 2
        else:
            p = [(float(toks[i + k]), float(toks[i + k + 1])) for k in (0, 2, 4)]
            for k in range(1, n + 1):
                u = k / n; w = ((1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3)
                pts.append(tuple(w[0] * cur[j] + w[1] * p[0][j] + w[2] * p[1][j] + w[3] * p[2][j] for j in (0, 1)))
            cur = p[2]; i += 6
    if pts: subs.append(pts)
    return subs

M_OUT = Polygon(flatten(MARK_D)[0])
def mark(cx, cy, d):
    s = d / MW
    return (AF.translate(AF.scale(AF.translate(M_OUT, -MC[0], -MC[1]), s, s, origin=(0, 0)), cx, cy),
            f'translate({cx:g} {cy:g}) scale({s:.4f}) translate({-MC[0]} {-MC[1]})')
def rrect(x0, y0, x1, y1, r): return box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=Q)
def closing(g, r): return g.buffer(r, quad_segs=Q).buffer(-r, quad_segs=Q)
def opening(g, r): return g.buffer(-r, quad_segs=Q).buffer(r, quad_segs=Q)

def pd(g, tol=0.04):
    out = ''
    for p in getattr(g, 'geoms', [g]):
        for r in [p.exterior] + list(p.interiors):
            c = list(r.simplify(tol).coords)[:-1]
            out += 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in c) + 'Z'
    return out.replace('.0 ', ' ').replace('.0L', 'L').replace('.0Z', 'Z')
def sweep(face, h): return unary_union([AF.translate(face, 0, k) for k in range(0, int(h) + 1)])

_font = instantiateVariableFont(TTFont(os.path.join(ROOT, 'public/fonts/unbounded.v1.woff2')), {'wght': 600})
def word(tx):
    gs, cm, d = _font.getGlyphSet(), _font.getBestCmap(), ''
    for ch, x in zip('коробка', CHX):
        pen = SVGPathPen(gs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
        gs[cm[ord(ch)]].draw(TransformPen(pen, (0.1, 0, 0, -0.1, tx + x, 0)))
        d += pen.getCommands()
    return d

def svg(face, parts, pad=3, smooth=True):
    # грань це лице, протягнуте вниз: між пелюстками й на стику з тілом протяг дає гострі западини, закриття радіусом 16 їх заокруглює
    edge = closing(sweep(face, EH), 16) if smooth else sweep(face, EH)
    b = unary_union([edge, AF.translate(edge, 0, SH)]).bounds
    vb = (b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad)
    body = (f'<defs><path id="f" d="{pd(face)}"/><path id="e" d="{pd(edge)}"/><clipPath id="c"><use href="#f"/></clipPath></defs>'
            f'<use href="#e" y="{SH}" fill="#000" fill-opacity=".55"/><use href="#e" fill="{EDGE}"/>'
            f'<use href="#f" fill="#fff" fill-opacity=".1"/><use href="#f" fill="{FACE}" fill-opacity=".9"/>'
            f'<g clip-path="url(#c)"><use href="#f" y="{HL}" fill="{FACE}"/></g>' + parts)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb[0]:.2f} {vb[1]:.2f} {vb[2]:.2f} {vb[3]:.2f}">{body}</svg>\n', vb

D = 140; TX = 118 + 30 - INK0; R = TX + INK1 + 58
HEAD, MT = mark(0, CY, D)
BODY = rrect(-10, CY - 84, R, CY + 84, 56)
def face_old(): return closing(unary_union([HEAD.buffer(36, quad_segs=Q), BODY]), 28)
def face_new():
    # стик голови й тіла: закриття радіусом 28 лишало злами там, де пелюстка впритул підходить до прямого краю тіла.
    # Спершу те саме закриття, далі відкриття й закриття малим радіусом: дрібні зазубрини зникають, обрис той самий.
    return closing(opening(face_old(), 12), 12)
def mark_use(): return f'<path fill="{OR}" fill-rule="evenodd" transform="{MT}" d="{MARK_D}"/>'

if __name__ == '__main__':
    full, vb = svg(face_new(), mark_use() + f'<path fill="{T1}" d="{word(TX)}"/>')
    head, vh = svg(closing(HEAD.buffer(36, quad_segs=Q), 28), mark_use())
    os.makedirs(os.path.join(ROOT, 'src/assets'), exist_ok=True)
    open(os.path.join(ROOT, 'src/assets/logo.svg'), 'w').write(full)
    open(os.path.join(ROOT, 'src/assets/logo-mark.svg'), 'w').write(head)
    print('logo', len(full), 'байт', 'viewBox', [round(v, 2) for v in vb], 'ratio', round(vb[2] / vb[3], 4))
    print('mark', len(head), 'байт', 'viewBox', [round(v, 2) for v in vh], 'ratio', round(vh[2] / vh[3], 4))
    if '--debug' in sys.argv:
        o, n = face_old(), face_new()
        print('різниця площ old/new', round(o.symmetric_difference(n).area, 2), 'з', round(o.area))
        old, _ = svg(o, mark_use() + f'<path fill="{T1}" d="{word(TX)}"/>', smooth=False)
        out = sys.argv[sys.argv.index('--debug') + 1]
        open(out, 'w').write('<body style="margin:0;background:#0b0b0f">' + ''.join(
            f'<div style="width:1600px;padding:20px">{s}</div>' for s in (old, full)) +
            f'<div style="width:1600px;padding:20px"><svg viewBox="-120 -140 330 240"><path d="{pd(o)}" fill="none" stroke="#f55" stroke-width=".6"/>'
            f'<path d="{pd(n)}" fill="none" stroke="#5f5" stroke-width=".6"/><path d="{pd(sweep(o, EH))}" fill="none" stroke="#f55" stroke-width=".6"/>'
            f'<path d="{pd(closing(sweep(n, EH), 16))}" fill="none" stroke="#5f5" stroke-width=".6"/></svg></div>')
