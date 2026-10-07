# Один раз: public/img/grain.v1.png (spec 1.5). 128x128, 16 рівнів сірого з альфою. Результат комітимо.
import random
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'public/img/grain.v1.png'
random.seed(1)  # той самий файл при кожному запуску

# 16 рівнів сірого від чорного до білого. Альфа росте з відстанню від середини,
# тож середні тони майже прозорі, і шар не зсуває колір столу.
gray = [round(i * 255 / 15) for i in range(16)]
alpha = bytes(min(255, round(abs(g - 127.5) * 2)) for g in gray)

img = Image.new('P', (128, 128))
img.putpalette([v for g in gray for v in (g, g, g)])
img.putdata([min(15, max(0, round(random.gauss(7.5, 3.2)))) for _ in range(128 * 128)])
img.save(OUT, transparency=alpha, bits=4, optimize=True)
print(OUT, OUT.stat().st_size, 'B')
