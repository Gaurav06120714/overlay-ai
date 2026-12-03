#!/usr/bin/env python3
"""Generates the 15 profile badges in web/public/badges/.

Each badge shows what it stands for (a flame for Streak Keeper, the GitHub mark for GitHub Verified, ...).
Rank badges (01-08) are shields that grow more ornate with rank: pips on the ribbon count the rank, laurels
from rank 4, a crest gem from rank 7. Achievement badges (09-15) are hexagonal medallions.
Run: python3 scripts/make-badges.py
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "badges"

# Icons on a 24x24 grid, drawn as white strokes (lucide-style geometry, ISC).
ICONS = {
    "code": '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/><line x1="14" y1="4" x2="10" y2="20"/>',
    "braces": '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/>'
              '<path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>'
              '<circle cx="12" cy="12" r=".6" fill="#fff"/>',
    "swords": '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/>'
              '<line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/>'
              '<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" y1="14" x2="9" y2="18"/>'
              '<line x1="7" y1="17" x2="4" y2="20"/><line x1="3" y1="19" x2="5" y2="21"/>',
    "pointer": '<path d="M4 3l7.07 16.97 2.51-7.39 7.39-2.51L4 3z" fill="rgba(255,255,255,.18)"/><path d="M14 14l6 6"/>',
    "bug": '<path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"/>'
           '<path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/>'
           '<path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/>'
           '<path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
    "gear": '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    "crown": '<path d="m2 6 3 11h14l3-11-6 6-4-7-4 7-6-6z" fill="rgba(255,255,255,.18)"/><path d="M5 21h14"/>'
             '<circle cx="12" cy="4.2" r=".9" fill="#fff"/>',
    "overlay": '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="#FFD66B" stroke="none"/>',
    "github": '<path d="M9 19c-4 1.5-4-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.3 2.8 5.3 3.1 5.3 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 3.9 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
    "layers": '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" fill="rgba(255,255,255,.18)"/>'
              '<path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
    "first": '<path d="M12 2v4"/><path d="M12 18v4"/><path d="M2 12h4"/><path d="M18 12h4"/>'
             '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2" fill="#fff"/>',
    "trophy": '<path d="M6 9a6 6 0 0 0 12 0V4H6z" fill="rgba(255,255,255,.18)"/>'
              '<path d="M6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 1-3 3M9 21h6M12 15v6"/>',
    "flame": '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="rgba(255,255,255,.18)"/>',
    "hundred": '<text x="12" y="16.2" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" '
               'font-weight="800" font-size="10.5" fill="#fff" stroke="none" letter-spacing="-.6">100</text>'
               '<path d="M3 19.5h18" />',
    "people": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>'
              '<path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
}

# (file stem, icon, light, mid, dark, rank or None for achievements)
BADGES = [
    ("01-bronze-byte",       "code",    "#F2C7A0", "#C1732F", "#6F421B", 1),
    ("02-silver-syntax",     "braces",  "#F4F6F8", "#A3ABB5", "#5B636D", 2),
    ("03-gold-gauntlet",     "swords",  "#FFE9A8", "#E0A01E", "#8A5A06", 3),
    ("04-platinum-pointer",  "pointer", "#EAF4F8", "#8FB8C9", "#3E6475", 4),
    ("05-diamond-debugger",  "bug",     "#C8F4FF", "#22B8DE", "#0B5C77", 5),
    ("06-emerald-engine",    "gear",    "#BDF2D3", "#1E9E5A", "#0B5530", 6),
    ("07-master-coder",      "crown",   "#FFC2BC", "#D33A2C", "#701A12", 7),
    ("08-overlay-legend",    "overlay", "#C9D3FF", "#2B45D4", "#121F6E", 8),
    ("09-github-verified",   "github",  "#D9DEE5", "#475569", "#1E2735", None),
    ("10-multiplatform",     "layers",  "#CFE0FF", "#3B7BEA", "#173E8C", None),
    ("11-first-blood",       "first",   "#FFC9C9", "#D42A2A", "#6E0F0F", None),
    ("12-arena-champion",    "trophy",  "#FFF0B3", "#E2B007", "#7A5B00", None),
    ("13-streak-keeper",     "flame",   "#FFD7B0", "#F07818", "#7E3A04", None),
    ("14-century-club",      "hundred", "#C7EDFF", "#0E9BD8", "#064D6E", None),
    ("15-social-butterfly",  "people",  "#FFD0E8", "#E0458F", "#7A1446", None),
]

STAR = "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"
LEAF = "M0 0c-4-3-5-8-2-12 3 3 4 8 2 12z"


def laurel(side: int, dark: str) -> str:
    """A laurel branch along one side of the shield (side=-1 left, 1 right)."""
    leaves = []
    for i, (x, y, r) in enumerate([(30, 120, -40), (24, 104, -25), (21, 88, -12), (21, 72, 0), (23, 56, 12)]):
        lx = 75 + side * (75 - x)
        rot = r * side + (180 if False else 0)
        leaves.append(f'<path transform="translate({lx} {y}) rotate({rot}) scale({side} 1)" d="{LEAF}" '
                      f'fill="#fff" fill-opacity="{.9 - i * .08:.2f}" stroke="{dark}" stroke-width=".6"/>')
    return "".join(leaves)


def shield(stem, icon, light, mid, dark, rank):
    k = stem.replace("-", "")
    parts = [
        f'<path d="M75 6 136 28v56c0 40-27 64-61 78C41 148 14 124 14 84V28z" fill="url(#rim{k})" stroke="{dark}" stroke-width="2"/>',
        f'<path d="M75 17 125 35v49c0 34-22 55-50 67-28-12-50-33-50-67V35z" fill="url(#face{k})"/>',
        # inner engraved line
        f'<path d="M75 24 118 40v44c0 30-19 48-43 59-24-11-43-29-43-59V40z" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.2"/>',
        f'<path d="M75 17 125 35v28c-18 8-34 11-50 11s-32-3-50-11V35z" fill="url(#gloss{k})"/>',
    ]
    if rank >= 4:
        parts.append(f'<g opacity=".85">{laurel(-1, dark)}{laurel(1, dark)}</g>')
    if rank >= 7:
        parts.append(f'<path d="M75 0l9 9-9 9-9-9z" fill="url(#rim{k})" stroke="{dark}" stroke-width="1.5"/>'
                     f'<path d="M75 4l5 5-5 5-5-5z" fill="#fff" fill-opacity=".7"/>')
    parts.append(f'<g filter="url(#sh{k})"><g transform="translate(45 50) scale(2.5)" fill="none" stroke="#fff" '
                 f'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</g></g>')
    # ribbon with rank pips
    parts.append(f'<path d="M34 134h82l-7 11 7 11H34l7-11z" fill="{dark}"/>')
    parts.append(f'<path d="M34 134h82l-7 11 7 11H34l7-11z" fill="url(#gloss{k})" opacity=".35"/>')
    gap = 8
    start = 75 - (rank - 1) * gap / 2
    for i in range(rank):
        parts.append(f'<circle cx="{start + i * gap:.1f}" cy="145" r="2.6" fill="{light}"/>')
    return parts


def medallion(stem, icon, light, mid, dark):
    k = stem.replace("-", "")
    hexo = "M75 8 133 41v66l-58 33-58-33V41z"
    hexi = "M75 19 123 46.5v55L75 129l-48-27.5v-55z"
    parts = [
        # ribbon tails behind
        f'<path d="M50 118 40 162l17-9 10 13 8-38z" fill="{dark}"/><path d="M100 118l10 44-17-9-10 13-8-38z" fill="{dark}"/>',
        f'<path d="{hexo}" fill="url(#rim{k})" stroke="{dark}" stroke-width="2" stroke-linejoin="round"/>',
        f'<path d="{hexi}" fill="url(#face{k})"/>',
        f'<path d="M75 26 117 50v48l-42 24-42-24V50z" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.2"/>',
        f'<path d="M75 19 123 46.5v18c-16 7-32 10-48 10s-32-3-48-10v-18z" fill="url(#gloss{k})"/>',
        f'<g filter="url(#sh{k})"><g transform="translate(46 45) scale(2.42)" fill="none" stroke="#fff" '
        f'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</g></g>',
        f'<path transform="translate(69.5 131) scale(.46)" d="{STAR}" fill="{light}" stroke="{dark}" stroke-width="1.5"/>',
    ]
    return parts


def build(stem, icon, light, mid, dark, rank):
    k = stem.replace("-", "")
    defs = (
        f'<linearGradient id="rim{k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{light}"/>'
        f'<stop offset=".5" stop-color="{mid}"/><stop offset="1" stop-color="{dark}"/></linearGradient>'
        f'<radialGradient id="face{k}" cx="40%" cy="28%" r="85%"><stop offset="0" stop-color="{light}"/>'
        f'<stop offset=".45" stop-color="{mid}"/><stop offset="1" stop-color="{dark}"/></radialGradient>'
        f'<linearGradient id="gloss{k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/>'
        f'<stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>'
        f'<filter id="sh{k}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.5" '
        f'flood-color="{dark}" flood-opacity=".55"/></filter>'
    )
    body = shield(stem, icon, light, mid, dark, rank) if rank else medallion(stem, icon, light, mid, dark)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 168" width="150" height="168">\n'
            f'  <defs>{defs}</defs>\n  ' + "\n  ".join(body) + "\n</svg>\n")


if __name__ == "__main__":
    for b in BADGES:
        (OUT / f"{b[0]}.svg").write_text(build(*b))
    print(f"wrote {len(BADGES)} badges to {OUT}")
