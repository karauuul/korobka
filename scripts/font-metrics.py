# Один раз: advance-ширини для підгонки слів (spec 1.3, 4.6). Результат комітимо.
# Читає вже підготовлені public/fonts/*.woff2 (advance-ширини в сабсеті ті самі, що в оригіналі).
import json
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
CHARS = ([chr(c) for c in range(ord('А'), ord('Я') + 1)] + list('ҐЄІЇ')
         + [chr(c) for c in range(ord('A'), ord('Z') + 1)] + list('0123456789’-'))


def metrics(font: TTFont) -> dict:
    cmap, hmtx = font.getBestCmap(), font['hmtx']
    adv = {c: hmtx[cmap[ord(c)]][0] for c in CHARS if ord(c) in cmap}
    missing = [c for c in CHARS if c not in adv]
    assert not missing, missing
    return {'upm': font['head'].unitsPerEm, 'adv': adv}


def write(name: str, data: dict) -> None:
    out = ROOT / 'src/shared' / name
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(out, 'upm', data['upm'], 'chars', len(data['adv']))


yanone = instantiateVariableFont(TTFont(ROOT / 'public/fonts/yanone.v1.woff2'), {'wght': 700})
write('yanone700.json', metrics(yanone))
write('dela.json', metrics(TTFont(ROOT / 'public/fonts/dela.v1.woff2')))
