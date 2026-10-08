# Один раз: public/img/grain.v1.png і ink.v1.png (spec 1.5). Результат комітимо.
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
img.save(IMG / 'grain.v1.png', transparency=alpha, bits=4, optimize=True)

# Нерівна щільність фарби: 256x256, м’які плями кольору паперу з альфою 0..12%. Шар лежить над аркушем:
# на папері папір не видно, а фарбу він висвітлює до паперу, тож щільність фарби гуляє від .88 до 1 без blend modes.
# Безшовність: шум 3x3 плитки, розмиття, центральна плитка.
S = 256
def octave(cells, blur, amp):
    vals = [random.randint(0, 255) for _ in range(cells * cells)]
    small = Image.new('L', (cells * 3, cells * 3))
    small.putdata([vals[(y % cells) * cells + x % cells] for y in range(cells * 3) for x in range(cells * 3)])
    tiled = small.resize((S * 3, S * 3), Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur)).crop((S, S, 2 * S, 2 * S))
    return [(v - 128) * amp for v in tiled.get_flattened_data()]

a = octave(8, 12, 1.0)
b = octave(24, 4, 0.6)
c = octave(64, 1.2, 0.35)
raw = [x + y + z for x, y, z in zip(a, b, c)]
lo, hi = sorted(raw)[len(raw) // 50], sorted(raw)[-len(raw) // 50]
levels = 16
ink = Image.new('P', (S, S))
ink.putpalette([242, 235, 221] * levels)
ink.putdata([min(levels - 1, max(0, round((v - lo) / (hi - lo) * (levels - 1)))) for v in raw])
ink.save(IMG / 'ink.v1.png', transparency=bytes(round(i / (levels - 1) * 0.12 * 255) for i in range(levels)), bits=4, optimize=True)

for f in ('grain.v1.png', 'ink.v1.png'):
    print(IMG / f, (IMG / f).stat().st_size, 'B')
