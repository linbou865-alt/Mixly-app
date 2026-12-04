#!/usr/bin/env python3
"""Salin web/ ke app/src/main/assets/web dan pasang jembatan Android.

Pakai:
  python3 tools/sync_web.py          # salin
  python3 tools/sync_web.py --check  # salin lalu cek semua file yang dirujuk ada
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "web"
DST = ROOT / "app" / "src" / "main" / "assets" / "web"
BRIDGE_TAG = '<script src="android-bridge.js"></script>'


def sync() -> None:
    if DST.exists():
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)

    index = DST / "index.html"
    html = index.read_text(encoding="utf-8")
    if BRIDGE_TAG not in html:
        # Taruh tepat setelah mixly.js supaya variabel A dan cur() sudah ada.
        html, n = re.subn(r'(<script src="mixly\.js[^"]*"></script>)', r"\1\n" + BRIDGE_TAG, html, count=1)
        if n != 1:
            sys.exit("GAGAL: tag <script> mixly.js tidak ketemu di index.html")
        index.write_text(html, encoding="utf-8")


def check() -> None:
    html = (DST / "index.html").read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="([^"#]+)"', html)
    css = (DST / "mixly.css").read_text(encoding="utf-8")
    refs += re.findall(r'url\("?([^")]+)"?\)', css)
    bad = []
    for r in refs:
        if r.startswith(("http:", "https:", "data:")):
            continue
        p = DST / r.split("?")[0]
        if not p.exists():
            bad.append(r)
    if bad:
        sys.exit("GAGAL: file tidak ada: " + ", ".join(sorted(set(bad))))
    print(f"OK: {len(refs)} rujukan, semua ada.")


if __name__ == "__main__":
    sync()
    if "--check" in sys.argv:
        check()
    else:
        print("Salin selesai:", DST)
