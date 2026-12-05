#!/usr/bin/env python3
"""Завантажує джерела стартової колоди з Wikimedia Commons і ще раз перевіряє ліцензію кожного файлу.

    python3 -I scripts/deck-fetch.py docs/deck-v1.json CACHE

CACHE це окрема тека лише для завантажень (не в репо). Далі scripts/cards.py. Наявні файли не качаються вдруге.
"""
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

AGENT = "korobka-deck/1.0 (private hobby project)"
API = "https://commons.wikimedia.org/w/api.php"
FREE = {"Public domain", "CC0"}
STEPS = (1920, 1280, 960, 500, 330)  # стандартні кроки мініатюр Wikimedia
PAUSE = 4.0
MAX_WAIT = 900
BATCH = 40


def get(url: str) -> bytes:
    for attempt in range(1, 9):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=90) as r:
                data = r.read()
            time.sleep(PAUSE)
            return data
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                raise
            after = e.headers.get("Retry-After", "")
            wait = int(after) if after.isdigit() else 20 * attempt
        except (urllib.error.URLError, TimeoutError):
            wait = 10 * attempt
        print(f"пауза {wait} с: {url[:90]}", file=sys.stderr)
        time.sleep(min(wait, MAX_WAIT))
    raise SystemExit(f"не вдалося: {url}")


def thumb_width(width: int) -> int:
    """Стандартна мініатюра замість оригіналу, коли її досить для картки (від 1280) або губиться не більш як
    чверть ширини: Commons обмежує оригінали набагато суворіше. 0 означає брати оригінал."""
    step = next((s for s in STEPS if s < width), 0)
    return step if step >= min(1280, width * 0.75) else 0


def info(titles: list[str], width: int = STEPS[0]) -> dict[str, dict]:
    found = {}
    for i in range(0, len(titles), BATCH):
        query = urllib.parse.urlencode(
            {
                "action": "query",
                "format": "json",
                "formatversion": "2",
                "titles": "|".join(titles[i : i + BATCH]),
                "prop": "imageinfo",
                "iiprop": "url|size|extmetadata",
                "iiurlwidth": str(width),
                "iiextmetadatafilter": "LicenseShortName",
            }
        )
        reply = json.loads(get(f"{API}?{query}"))["query"]
        asked = {n["to"]: n["from"] for n in reply.get("normalized", [])}
        for page in reply["pages"]:
            if "imageinfo" in page:
                found[asked.get(page["title"], page["title"])] = page["imageinfo"][0]
    return found


def main(manifest: str, cache: str) -> None:
    sys.dont_write_bytecode = True
    sys.path.append(str(Path(__file__).resolve().parent))
    from cards import cache_name

    cards = json.loads(Path(manifest).read_text(encoding="utf-8"))["cards"]
    licenses = {c["title"]: c["license"] for c in cards}
    found = info(list(licenses))
    bad = []
    for title, expected in licenses.items():
        got = found.get(title, {}).get("extmetadata", {}).get("LicenseShortName", {}).get("value")
        if got not in FREE or got != expected:
            bad.append(f"{title}: у маніфесті {expected}, на Commons {got}")
    if bad:
        raise SystemExit("ліцензія не підтверджена:\n" + "\n".join(bad))
    dst = Path(cache)
    dst.mkdir(parents=True, exist_ok=True)
    # Спершу мініатюри: обмеження на оригінали не має тримати всю чергу.
    queue = sorted(licenses, key=lambda t: not thumb_width(found[t]["width"]))
    for n, title in enumerate(queue, 1):
        path = dst / cache_name(title)
        if path.exists():
            continue
        image = found[title]
        step = thumb_width(image["width"])
        if not step:
            url = image["url"]
        elif step == STEPS[0]:
            url = image["thumburl"]
        else:
            url = info([title], step)[title]["thumburl"]
        part = path.with_suffix(".part")
        part.write_bytes(get(url))
        part.rename(path)
        print(f"{n}/{len(licenses)} {title}")
    print(f"джерел: {len(licenses)}, ліцензії підтверджені")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
