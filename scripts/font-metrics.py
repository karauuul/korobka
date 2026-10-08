# Один раз: advance-ширини і додатний кернінг шрифту плитки Кодових імен для підгонки слів (spec 4.6). Результат комітимо.
# Плитка: Onest 600, як у agent/design/v2/06-codenames.css. Джерело: OFL TTF з github.com/google/fonts.
# Запуск: python -I scripts/font-metrics.py
import json
import tempfile
import urllib.request
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
URL = 'https://raw.githubusercontent.com/google/fonts/main/ofl/onest/Onest%5Bwght%5D.ttf'
UPPER = 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ'
CHARS = UPPER + UPPER.lower() + '’'


def pair(st, a: str, b: str):
    """XAdvance пари з одного PairPos-сабтейбла або None, якщо сабтейбл не бере перший гліф чи пару (формат 1)."""
    glyphs = st.Coverage.glyphs
    if a not in glyphs:
        return None
    if st.Format == 1:
        recs = st.PairSet[glyphs.index(a)].PairValueRecord
        return next((getattr(r.Value1, 'XAdvance', 0) for r in recs if r.SecondGlyph == b), None)
    rec = st.Class1Record[st.ClassDef1.classDefs.get(a, 0)].Class2Record[st.ClassDef2.classDefs.get(b, 0)]
    return getattr(rec.Value1, 'XAdvance', 0)


def kerning(font: TTFont, names: dict) -> dict:
    """Лише додатний кернінг (розсуває пару): від’ємний ігноруємо, тож оцінка ширини лишається не меншою за справжню."""
    gpos = font['GPOS'].table
    lookups = sorted({i for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == 'kern' for i in fr.Feature.LookupListIndex})
    out = {}
    for a in CHARS:
        for b in CHARS:
            v = 0
            for li in lookups:   # lookups складаються, у межах lookup діє перший сабтейбл, що взяв пару
                v += next((x for st in gpos.LookupList.Lookup[li].SubTable if (x := pair(st, names[a], names[b])) is not None), 0)
            if v > 0:
                out[a + b] = v
    return out


with tempfile.TemporaryDirectory() as tmp:
    ttf = Path(tmp) / 'onest.ttf'
    urllib.request.urlretrieve(URL, ttf)
    font = instantiateVariableFont(TTFont(ttf), {'wght': 600})
    cmap, hmtx = font.getBestCmap(), font['hmtx']
    missing = [c for c in CHARS if ord(c) not in cmap]
    assert not missing, missing
    names = {c: cmap[ord(c)] for c in CHARS}
    assert font['GPOS'].table.LookupList.Lookup[0].LookupType == 2   # PairPos без Extension
    data = {'upm': font['head'].unitsPerEm, 'adv': {c: hmtx[names[c]][0] for c in CHARS}, 'kern': kerning(font, names)}

out = ROOT / 'src/shared/onest600.json'
out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(out, 'upm', data['upm'], 'chars', len(data['adv']), 'positive kern pairs', len(data['kern']))
