# Draws Magic Blood's placeholder app icons from the game's own pieces: an amber circle with a
# white V on the game's dark background. Run: python3 tools/make_icons.py (needs Pillow).
import os
from PIL import Image, ImageDraw

BG = (0x14, 0x16, 0x1F, 255)
CIRCLE = (0xF2, 0xB8, 0x4B, 255)
WHITE = (255, 255, 255, 255)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")

def icon(size):
    s = 4  # draw large, then shrink for smooth edges
    n = size * s
    img = Image.new("RGBA", (n, n), BG)
    d = ImageDraw.Draw(img)
    r = n * 0.34
    c = n / 2
    d.ellipse([c - r, c - r, c + r, c + r], fill=CIRCLE)
    a = r * 0.5
    pts = [(c - a * 0.9, c - a * 0.7), (c, c + a * 0.7), (c + a * 0.9, c - a * 0.7)]
    d.line(pts, fill=WHITE, width=int(r * 0.16), joint="curve")
    w = int(r * 0.16) / 2
    for x, y in (pts[0], pts[2]):
        d.ellipse([x - w, y - w, x + w, y + w], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)

for size, name in ((180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")):
    icon(size).save(os.path.join(OUT, name), optimize=True)
