#!/usr/bin/env python3
"""Ganti sprite icon Mixly (web/index.html) dengan icon BitChord.
Sumber: BitChordIcons.kt (stroke, 24 box) + SF Symbols (library Jetpack_SF_Symbols, kanvas 31 + bold 0.9)."""
import re, sys
from pathlib import Path

SFDIR = Path("/home/claude/sfl/sfsymbols/src/commonMain/kotlin/composables/sfsymbols/monochrome")
BOLD = 0.9
CANVAS = 31.0

def sf(name):
    src = (SFDIR / f"{name}.kt").read_text()
    vw = float(re.search(r"viewportWidth = ([\d.]+)f", src).group(1))
    vh = float(re.search(r"viewportHeight = ([\d.]+)f", src).group(1))
    paths = re.findall(r'addSfPath\("([^"]+)"', src)
    d = " ".join(paths)
    pad = BOLD / 2
    w, h = vw + 2 * pad, vh + 2 * pad
    fit = min(1.0, CANVAS / w, CANVAS / h)
    tx = (CANVAS - w * fit) / 2 + pad * fit
    ty = (CANVAS - h * fit) / 2 + pad * fit
    t = f"translate({tx:.3f} {ty:.3f}) scale({fit:.4f})"
    return (f'<symbol id="{{id}}" viewBox="0 0 31 31"><g transform="{t}" fill="currentColor" '
            f'stroke="currentColor" stroke-width="{BOLD}" stroke-linejoin="round" stroke-linecap="round">'
            f'<path d="{d}"/></g></symbol>')

def st(body, w=2.2, extra=""):
    """Stroke icon BitChord (24 box, bulat)."""
    return (f'<symbol id="{{id}}" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="{w}" '
            f'stroke-linecap="round" stroke-linejoin="round" {extra}>{body}</g></symbol>')

HEART = "M12 20C12 20 3.2 14.6 3.2 8.9a4.5 4.5 0 0 1 8.8-1.5 4.5 4.5 0 0 1 8.8 1.5C20.8 14.6 12 20 12 20Z"
SEARCH = "M4.6 11a6.4 6.4 0 1 1 12.8 0 6.4 6.4 0 1 1-12.8 0M15.9 15.9l4.5 4.5"
LIBRARY = "M4.6 4.8v14.4M9.2 4.8v14.4M13.8 4.8v14.4M17.2 5.6l3.4 13.3"
HOME = "M12 4.05l7.75 7.3v8.3h-4.8V15.6H9.05v4.05h-4.8v-8.3Z"
SHUFFLE = "M3.4 7.4H7l9.6 9.2h4M18.1 14.1l2.5 2.5-2.5 2.5M3.4 16.6H7l2.8-2.7M13.9 10.1l2.7-2.7h4M18.1 4.9l2.5 2.5-2.5 2.5"
REPEAT = "M8.6 7.6h6.8a4.4 4.4 0 0 1 0 8.8H8.6a4.4 4.4 0 0 1 0-8.8ZM13.5 5.7l1.9 1.9-1.9 1.9M10.5 14.5l-1.9 1.9 1.9 1.9"
LYRICS = ("M6.2 4.6h11.6a2.8 2.8 0 0 1 2.8 2.8v6.2a2.8 2.8 0 0 1-2.8 2.8h-7.2l-3.8 3.2v-3.2h-.6a2.8 2.8 0 0 1-2.8-2.8V7.4a2.8 2.8 0 0 1 2.8-2.8ZM7.6 9h8.8M7.6 12.1h5.6")

SYMS = {
 "i-home":      st(f'<path d="{HOME}"/>', 1.7).replace('fill="none" ', '', 1).replace('<g stroke', '<g fill="currentColor" stroke'),
 "i-search":    st(f'<path d="{SEARCH}"/>'),
 "i-library":   st(f'<path d="{LIBRARY}"/>'),
 "i-user":      sf("SFPerson"),
 "i-heart":     st(f'<path d="{HEART}"/>').replace('fill="none" ','fill="inherit" ',1),
 "i-play":      st('<path d="M6.8 4.8 19.2 12 6.8 19.2Z"/>').replace('fill="none" ','fill="inherit" ',1),
 "i-pause":     st('<path d="M8.2 6.8v10.4M15.8 6.8v10.4"/>', 3.6),
 "i-next":      st('<path d="M7.4 7.7v8.6l5.9-4.3Z"/><path d="M17 7.4v9.2"/>', 2.4).replace('fill="none" ','fill="inherit" ',1),
 "i-prev":      st('<path d="M16.6 7.7v8.6L10.7 12Z"/><path d="M7 7.4v9.2"/>', 2.4).replace('fill="none" ','fill="inherit" ',1),
 "i-shuffle":   st(f'<path d="{SHUFFLE}"/>'),
 "i-repeat":    st(f'<path d="{REPEAT}"/>'),
 "i-queue":     ('<symbol id="{id}" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'
                 '<path d="M8 6h13M8 12h13M8 18h13"/></g><g fill="currentColor" stroke="none">'
                 '<circle cx="3.1" cy="6" r="1.25"/><circle cx="3.1" cy="12" r="1.25"/><circle cx="3.1" cy="18" r="1.25"/></g></symbol>'),
 "i-volume":    sf("SFSpeakerWave2"),
 "i-sliders":   sf("SFSliderHorizontal3"),
 "i-eq":        sf("SFWaveform"),
 "i-history":   sf("SFClockArrowTriangleheadCounterclockwiseRotate90"),
 "i-chart":     sf("SFChartBar"),
 "i-users":     sf("SFPerson2"),
 "i-mic":       sf("SFMusicMicrophone"),
 "i-login":     sf("SFArrowRightCircle"),
 "i-info":      sf("SFInfoCircle"),
 "i-chevron":   st('<path d="M9.5 6.2 15.3 12l-5.8 5.8"/>'),
 "i-back":      sf("SFChevronBackward"),
 "i-more":      sf("SFEllipsis"),
 "i-arrow-ul":  sf("SFArrowUpLeft"),
 "i-close":     sf("SFXmark"),
 "i-download":  st('<path d="M12 4.5v11M7.5 11l4.5 4.5 4.5-4.5M4.5 18h15"/>'),
 "i-cloud":     sf("SFIcloud"),
 "i-phone":     sf("SFIphone"),
 "i-trend":     sf("SFChartLineUptrendXyaxis"),
 "i-upload":    sf("SFArrowUpCircle"),
 "i-plus":      st('<path d="M12 5v14M5 12h14"/>'),
 "i-flame":     sf("SFFlame"),
 "i-sort":      sf("SFArrowUpArrowDown"),
 "i-palette":   sf("SFPaintbrushPointed"),
 "i-trash":     sf("SFTrash"),
 "i-disc":      sf("SFSquareStack"),
 "i-home-f":    st(f'<path d="{HOME}"/>', 1.7).replace('fill="none" ', '', 1).replace('<g stroke', '<g fill="currentColor" stroke'),
 "i-search-f":  st(f'<path d="{SEARCH}"/>', 3.0),
 "i-library-f": st(f'<path d="{LIBRARY}"/>', 3.0),
 "i-gear-f":    sf("SFGearshape"),
 "i-grid":      sf("SFSquareGrid2x2"),
 "i-edit":      sf("SFPencil"),
 "i-list":      st('<path d="M4.5 6.5h1M9.5 6.5h10M4.5 12h1M9.5 12h10M4.5 17.5h1M9.5 17.5h10"/>'),
 "i-lyrics":    st(f'<path d="{LYRICS}"/>'),
 "i-share":     sf("SFSquareAndArrowUp"),
 "i-moon":      sf("SFMoonZzz"),
 "i-bt":        sf("SFHeadphones"),
 "i-expand":    sf("SFArrowUpLeftAndArrowDownRight"),
 "i-chev-down": sf("SFChevronDown"),
 "i-panel":     sf("SFSidebarRight"),
 "i-qadd":      sf("SFTextBadgePlus"),
 "i-mute":      sf("SFSpeakerSlash"),
 "i-check":     st('<path d="M5 12.8l4.6 4.6L19 6.9"/>'),
 "i-cloud-off": sf("SFIcloudSlash"),
 "i-cloud-check": sf("SFCheckmarkIcloud"),
 "i-db":        sf("SFInternaldrive"),
 "i-arrow-down": sf("SFArrowDown"),
}

def apply(root: Path):
    for rel in ("web/index.html", "app/src/main/assets/web/index.html"):
        p = root / rel
        if not p.exists():
            continue
        html = p.read_text(encoding="utf-8")
        n = 0
        for sid, tpl in SYMS.items():
            new = tpl.replace("{id}", sid)
            pat = re.compile(r'\s*<symbol id="%s" viewBox="[^"]*">.*?</symbol>' % re.escape(sid), re.S)
            html, c = pat.subn("\n  " + new.replace("\\", "\\\\"), html, count=1)
            n += c
        p.write_text(html, encoding="utf-8")
        print(rel, "symbol diganti:", n, "dari", len(SYMS))

if __name__ == "__main__":
    apply(Path(sys.argv[1]))
