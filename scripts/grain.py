# Один раз: public/img/grain.v1.png і ink.v2.png (spec 1.5). Результат комітимо; наявне зерно не переписуємо.
import random
from pathlib import Path
from PIL import Image, ImageFilter

IMG = Path(__file__).resolve().parent.parent / 'public/img'
random.seed(1)  # ті самі файли при кожному запуску

# Зерно: 128x128, 16 рівнів сірого від чорного до білого. Альфа росте з відстанню від середини,
# тож середні тони майже прозорі, і шар не зсуває колір столу.
gray = [round(i * 255 / 15) for i in range(16)]
alpha = bytes(min(255, round(abs(g - 127.5) * 2)) for g in gray)

img = Image.new('P', (128, 128))
img.putpalette([v for g in gray for v in (g, g, g)])
img.putdata([min(15, max(0, round(random.gauss(7.5, 3.2)))) for _ in range(128 * 128)])
if not (IMG / 'grain.v1.png').exists():
    img.save(IMG / 'grain.v1.png', transparency=alpha, bits=4, optimize=True)

# Нерівна щільність фарби (ink.v2.png, 128x128): дрібне стохастичне зерно 1..3 px і ледь помітні смуги барабана в одному напрямку,
# як у справжньому ризо (v1 мав м’які хмари 50..100 px, на синьому вони читалися як замша). Плями кольору паперу з альфою 0..10%
# над фарбою: на папері їх не видно, а фарбу висвітлюють до паперу. Безшовність: шум 3x3 плитки, розмиття, центральна плитка.
S = 128
def tiled_blur(vals, blur):
    small = Image.new('L', (S * 3, S * 3))
    small.putdata([vals[(y % S) * S + x % S] for y in range(S * 3) for x in range(S * 3)])
    return list(small.filter(ImageFilter.GaussianBlur(blur)).crop((S, S, 2 * S, 2 * S)).get_flattened_data())

speck = tiled_blur([min(255, max(0, round(random.gauss(128, 64)))) for _ in range(S * S)], 0.7)
rows = [random.gauss(0, 1) for _ in range(S)]
band = [sum(rows[(y + k) % S] * (5 - abs(k)) for k in range(-4, 5)) / 25 for y in range(S)]  # згладжені рядки, по колу
raw = [(speck[i] - 128) / 64 + band[i // S] * 0.45 for i in range(S * S)]
lo, hi = sorted(raw)[len(raw) // 50], sorted(raw)[-len(raw) // 50]
levels = 16
ink = Image.new('P', (S, S))
ink.putpalette([242, 235, 221] * levels)
ink.putdata([min(levels - 1, max(0, round((v - lo) / (hi - lo) * (levels - 1)))) for v in raw])
ink.save(IMG / 'ink.v2.png', transparency=bytes(round(i / (levels - 1) * 0.10 * 255) for i in range(levels)), bits=4, optimize=True)

for f in ('grain.v1.png', 'ink.v2.png'):
    print(IMG / f, (IMG / f).stat().st_size, 'B')
