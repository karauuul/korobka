#!/bin/sh
# Один раз: сабсети Onest і Unbounded (spec v2 В10). Результат комітимо, у рантаймі жодного запиту до Google Fonts.
# Потрібні: curl, fonttools з brotli (pyftsubset, fonttools).
set -e
cd "$(dirname "$0")/.."
T=$(mktemp -d)
G=https://raw.githubusercontent.com/google/fonts/main/ofl
curl -fsSL -o "$T/onest.ttf" "$G/onest/Onest%5Bwght%5D.ttf"
curl -fsSL -o "$T/unbounded.ttf" "$G/unbounded/Unbounded%5Bwght%5D.ttf"

# Латиниця, кирилиця з Ґґ Єє Іі Її, пунктуація (’ « » – ·), № і ×
U='U+0000-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+0400-045F,U+0490-0491,U+2000-206F,U+2116,U+2122,U+2190-2193,U+2212,U+221E'
F='kern,liga,locl,tnum,case,ccmp'
# CSS бере Onest 400–700 і Unbounded 500–700: вужча вісь wght менший файл
fonttools varLib.instancer "$T/onest.ttf" wght=400:700 -o "$T/onest-pinned.ttf"
pyftsubset "$T/onest-pinned.ttf" --unicodes="$U" --layout-features="$F" --flavor=woff2 --output-file=public/fonts/onest.v1.woff2
fonttools varLib.instancer "$T/unbounded.ttf" wght=500:700 -o "$T/unbounded-pinned.ttf"
pyftsubset "$T/unbounded-pinned.ttf" --unicodes="$U" --layout-features="$F" --flavor=woff2 --output-file=public/fonts/unbounded.v1.woff2

# Перший вхід. Діапазон такий самий, як unicode-range у tokens.css, метрики з повного файла.
UK='U+0020-007E,U+00A0,U+00AB,U+00BB,U+00B7,U+00D7,U+0404,U+0406,U+0407,U+0410-0429,U+042C,U+042E-0449,U+044C,U+044E-044F,U+0454,U+0456,U+0457,U+0490,U+0491,U+2010-2027,U+2116,U+2190-2193,U+2212,U+221E'
for name in onest unbounded; do
  pyftsubset "public/fonts/$name.v1.woff2" --unicodes="$UK" --layout-features="$F" --flavor=woff2 --output-file="src/styles/fonts/$name-uk.woff2"
done

rm -rf "$T"

python -P - <<'PY'
from fontTools.ttLib import TTFont
import os
need = 'ҐґЄєІіЇї’«»№–×·'
for n in ('onest', 'unbounded'):
    p = f'public/fonts/{n}.v1.woff2'
    f = TTFont(p)
    miss = [c for c in need if ord(c) not in f.getBestCmap()]
    axes = {a.axisTag: (a.minValue, a.maxValue) for a in f['fvar'].axes}
    print(f'{p}: {os.path.getsize(p)} B, wght {axes["wght"]}, missing: {miss or "none"}')
    assert not miss
PY
