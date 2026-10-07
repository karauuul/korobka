#!/bin/sh
# Один раз: сабсет шрифтів бренду (spec 1.3). Результат комітимо.
# Потрібні: curl, fonttools з brotli (pyftsubset, fonttools).
set -e
cd "$(dirname "$0")/.."
T=$(mktemp -d)
G=https://raw.githubusercontent.com/google/fonts/main/ofl
curl -fsSL -o "$T/dela.ttf" "$G/delagothicone/DelaGothicOne-Regular.ttf"
curl -fsSL -o "$T/yanone.ttf" "$G/yanonekaffeesatz/YanoneKaffeesatz%5Bwght%5D.ttf"
curl -fsSL -o "$T/literata.ttf" "$G/literata/Literata%5Bopsz,wght%5D.ttf"

U='U+0000-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+0400-045F,U+0490-0491,U+2000-206F,U+2116,U+2122,U+2190-2193,U+2212,U+221E'
F='kern,liga,locl,tnum,case,ccmp'
pyftsubset "$T/dela.ttf" --unicodes="$U" --layout-features="$F" --flavor=woff2 --output-file=public/fonts/dela.v1.woff2
pyftsubset "$T/yanone.ttf" --unicodes="$U" --layout-features="$F" --flavor=woff2 --output-file=public/fonts/yanone.v1.woff2
fonttools varLib.instancer "$T/literata.ttf" wght=400:600 opsz=12:36 -o "$T/literata-pinned.ttf"
pyftsubset "$T/literata-pinned.ttf" --unicodes="$U" --layout-features="$F" --flavor=woff2 --output-file=public/fonts/literata.v1.woff2

rm -rf "$T"

python - <<'PY'
from fontTools.ttLib import TTFont
import os
need = 'ҐґЄєІіЇї’«»№'
for n in ('dela', 'yanone', 'literata'):
    p = f'public/fonts/{n}.v1.woff2'
    cmap = TTFont(p).getBestCmap()
    miss = [c for c in need if ord(c) not in cmap]
    print(f'{p}: {os.path.getsize(p)} B, missing: {miss or "none"}')
    assert not miss
PY
