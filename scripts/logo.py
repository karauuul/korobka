# Лого сайту: знак-іскра і слово без плашки, однією маскою; кольори дає styles/base.css (.logo).
# Пише src/assets/logo.svg. Слово в контурах Unbounded 600, тож ассет не залежить від шрифту.
# Потрібен fonttools (з brotli): python scripts/logo.py
# Одиниці: 1em = 100u, y вниз, базова лінія слова y=0.
import os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MARK_D = ('M98 19C106 5 121 9 125 24L130 49C132 57 138 60 145 57L169 47C184 41 194 55 184 67L168 89C163 96 165 101 173 105L189 113'
          'C204 121 199 138 181 138L154 139C145 139 142 144 144 152L149 174C153 191 137 198 127 184L111 164C106 157 100 157 94 164'
          'L77 186C66 199 50 190 56 174L63 151C65 144 61 139 53 139L26 141C8 142 4 126 19 117L40 105C47 101 48 95 42 89L24 70'
          'C12 57 23 43 39 49L65 59C72 62 78 59 81 51ZM97 82C86 82 78 91 79 103C80 115 90 122 102 120C114 118 121 108 118 97C116 88 108 81 97 82Z')
MARK_T = 'translate(0 -30) scale(0.7444) translate(-104.41 -104.33)'   # центр отвору знака в (0, -30), ширина 140
TX = 120                                     # зсув слова від центру знака
CHX = [0, 66, 141, 218, 293, 368, 434]       # початки літер «коробка»: Unbounded 600, letter-spacing -.04em (виміряно в Chromium)
VB = '-71 -132 703 200'                      # знак упритул до лівого краю; пропорцію й межу кольорів повторює .logo

def word():
    font = instantiateVariableFont(TTFont(os.path.join(ROOT, 'public/fonts/unbounded.v1.woff2')), {'wght': 600})
    gs, cm, d = font.getGlyphSet(), font.getBestCmap(), ''
    for ch, x in zip('коробка', CHX):
        pen = SVGPathPen(gs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
        gs[cm[ord(ch)]].draw(TransformPen(pen, (0.1, 0, 0, -0.1, TX + x, 0)))
        d += pen.getCommands()
    return d

if __name__ == '__main__':
    with open(os.path.join(ROOT, 'src/assets/logo.svg'), 'w', newline='\n') as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}"><path fill-rule="evenodd" transform="{MARK_T}" d="{MARK_D}"/><path d="{word()}"/></svg>\n')
