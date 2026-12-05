#!/usr/bin/env python3
"""Стартова колода DC (spec 6.8, палітра spec-v2 4.6): кадр 2:3, сепарація в чотири фарби, WebP 600×900 без втрат.

    python3 -I scripts/cards.py docs/deck-v1.json CACHE OUT

CACHE наповнює scripts/deck-fetch.py. У OUT пишуться 0001.webp…, manifest.json і поруч з OUT контакт-листи.
Детерміновано: той самий вхід і та сама версія Pillow дають ті самі байти.
"""
import hashlib
import io
import json
import sys
from collections import Counter
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

W, H = 600, 900
LIMIT = 100_000
# WebP без втрат: чотири плоскі фарби з растром з q80 важать утричі більше й розмазуються. Тут це лише зусилля стиснення.
EFFORT, METHOD = 80, 6
INK, WINE, AMBER, CHALK = (0x10, 0x11, 0x14), (0x5C, 0x16, 0x26), (0xFF, 0xB5, 0x47), (0xEC, 0xE5, 0xD6)
INKS = (INK, WINE, AMBER, CHALK)
BAYER = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))
# Яскравість, на якій кожна фарба лягає суцільно; між сусідами растр Баєра 4×4.
STOPS = (22, 80, 160, 232)
# (радіус пом’якшення тону перед растром, крутизна переходу між фарбами).
SOFTEN, STEEP = 0.7, 2.0


def cache_name(title: str) -> str:
    return hashlib.sha1(title.encode()).hexdigest()[:16] + ".img"


def load(path: Path) -> Image.Image:
    im = Image.open(path)
    im.load()
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        im = Image.alpha_composite(Image.new("RGBA", im.size, (255, 255, 255, 255)), im)
    return im.convert("RGB")


def pixels(size: tuple[int, int], rect: list[float]) -> tuple[int, int, int, int]:
    return tuple(round(v * size[i % 2]) for i, v in enumerate(rect))


def framed(src: Image.Image, card: dict) -> Image.Image:
    """frame = [x0, y0, x1, y1] кадру 2:3 у частках аркуша. Все поза clip (або поза аркушем) стає папером,
    тож широка віньєтка лягає на картку цілою, а підпис під нею лишається поза кадром."""
    left, top, right, bottom = pixels(src.size, card["frame"])
    if abs((right - left) / (bottom - top) - W / H) > 0.01:
        raise ValueError(f"кадр {card['frame']} не 2:3")
    cl, ct, cr, cb = pixels(src.size, card.get("clip", [0, 0, 1, 1]))
    il, it = max(left, cl, 0), max(top, ct, 0)
    ir, ib = min(right, cr, src.width), min(bottom, cb, src.height)
    if (il, it, ir, ib) == (left, top, right, bottom):
        return src.crop((left, top, right, bottom))
    if "clip" not in card:
        raise ValueError(f"кадр {card['frame']} виходить за аркуш без clip")
    part = src.crop((il, it, ir, ib))
    canvas = Image.new("RGB", (right - left, bottom - top), paper(part))
    canvas.paste(part, (il - left, it - top))
    return canvas


def paper(part: Image.Image) -> tuple[int, ...]:
    """Колір паперу: 70-й процентиль пікселів по краю вирізаної ділянки."""
    w, h = part.size
    edge = max(2, min(w, h) // 60)
    ring = [part.crop(r) for r in ((0, 0, w, edge), (0, h - edge, w, h), (0, 0, edge, h), (w - edge, 0, w, h))]
    channels = [sorted(v for piece in ring for v in piece.getchannel(c).tobytes()) for c in range(3)]
    return tuple(values[len(values) * 7 // 10] for values in channels)


def erased(src: Image.Image, card: dict) -> Image.Image:
    """Печатки бібліотек і подібне замальовуються папером довкола."""
    if "erase" not in card:
        return src
    src = src.copy()
    for rect in card["erase"]:
        box = pixels(src.size, rect)
        src.paste(paper(src.crop(box)), box)
    return src


def gray(src: Image.Image, card: dict) -> Image.Image:
    g = framed(erased(src, card), card).resize((W, H), Image.LANCZOS).convert("L")
    g = ImageOps.autocontrast(g, cutoff=(1, 1.5))
    return g.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))


def separate(g: Image.Image) -> Image.Image:
    luts = []
    for row in BAYER:
        for b in row:
            t = (b + 0.5) / 16
            lut = bytearray(256)
            for v in range(256):
                i = 0
                while i < 3 and v >= STOPS[i + 1]:
                    i += 1
                if i < 3 and v > STOPS[i]:
                    f = (v - STOPS[i]) / (STOPS[i + 1] - STOPS[i])
                    i += min(1.0, max(0.0, (f - 0.5) * STEEP + 0.5)) > t
                lut[v] = i
            luts.append(lut)
    data = g.tobytes()
    cells = bytearray(W * H)
    for y in range(H):
        for k in range(4):
            part = slice(y * W + k, (y + 1) * W, 4)
            cells[part] = data[part].translate(luts[(y % 4) * 4 + k])
    # Несуміщення: винна форма зсунута на 1 px праворуч; туш лягає поверх, під зсунутим краєм бурштин.
    idx = Image.frombytes("L", (W, H), bytes(cells))
    shifted = Image.new("L", (W, H), 0)
    shifted.paste(idx.point([255 * (v == 1) for v in range(256)]).crop((0, 0, W - 1, H)), (1, 0))
    free = idx.point([255 * (v != 0) for v in range(256)])
    out = idx.point([2 if v == 1 else v for v in range(256)])
    out.paste(1, mask=ImageChops.darker(shifted, free))
    im = Image.frombytes("P", (W, H), out.tobytes())
    im.putpalette([c for ink in INKS for c in ink])
    return im.convert("RGB")


def render(src: Image.Image, card: dict) -> bytes:
    soft = gray(src, card).filter(ImageFilter.GaussianBlur(SOFTEN))
    buf = io.BytesIO()
    separate(soft).save(buf, "WEBP", lossless=True, quality=EFFORT, method=METHOD)
    if buf.tell() > LIMIT:
        raise ValueError(f"картка важить {buf.tell()} байт, межа {LIMIT}")
    return buf.getvalue()


def contact_sheets(out: Path, files: list[str], per_sheet: int = 50) -> list[Path]:
    cols, tw, th, pad, label = 10, 160, 240, 8, 22
    font = ImageFont.load_default(size=16)
    for old in out.parent.glob("contact-*.webp"):
        old.unlink()
    sheets = []
    for n in range(0, len(files), per_sheet):
        part = files[n : n + per_sheet]
        rows = (len(part) + cols - 1) // cols
        sheet = Image.new("RGB", (pad + cols * (tw + pad), pad + rows * (th + label + pad)), (38, 40, 46))
        draw = ImageDraw.Draw(sheet)
        for k, name in enumerate(part):
            x = pad + k % cols * (tw + pad)
            y = pad + k // cols * (th + label + pad)
            sheet.paste(Image.open(out / name).convert("RGB").resize((tw, th), Image.LANCZOS), (x, y))
            draw.text((x + 2, y + th + 2), name.removesuffix(".webp"), fill=CHALK, font=font)
        path = out.parent / f"contact-{len(sheets) + 1}.webp"
        sheet.save(path, "WEBP", quality=86, method=6)
        sheets.append(path)
    return sheets


def check(cards: list[dict]) -> None:
    names = [c["file"] for c in cards]
    if names != [f"{i:04d}.webp" for i in range(1, len(cards) + 1)]:
        raise SystemExit("імена карток мають іти підряд з 0001.webp")
    over = [m for m, n in Counter(c["motif"] for c in cards).items() if n > 2]
    if over:
        raise SystemExit(f"мотив більш ніж на 2 картках: {', '.join(over)}")


def main(manifest: str, cache: str, out: str) -> None:
    deck = json.loads(Path(manifest).read_text(encoding="utf-8"))
    cards = deck["cards"]
    check(cards)
    dst = Path(out)
    dst.mkdir(parents=True, exist_ok=True)
    for old in dst.glob("*.webp"):
        old.unlink()
    total = 0
    for card in cards:
        try:
            data = render(load(Path(cache) / cache_name(card["title"])), card)
        except (ValueError, OSError) as e:
            raise SystemExit(f"{card['file']} {card['title']}: {e}") from e
        (dst / card["file"]).write_bytes(data)
        total += len(data)
    (dst / "manifest.json").write_text(Path(manifest).read_text(encoding="utf-8"), encoding="utf-8")
    sheets = contact_sheets(dst, [c["file"] for c in cards])
    print(f"карток: {len(cards)}, разом {total // 1024} KB")
    for s in sheets:
        print(s)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
