"""Generate PWA icons: tartan track tile with lane lines, a running stride bar (run red, walk green)."""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
TARTAN, WALK, WHITE, DARK = (184, 67, 44), (47, 125, 79), (255, 255, 255), (120, 40, 26)

def icon(size, maskable=False):
    S = size * 4
    im = Image.new('RGB', (S, S), TARTAN)
    d = ImageDraw.Draw(im)
    pad = int(S * (0.2 if maskable else 0.1))
    # lane lines
    for y in (0.22, 0.42, 0.62, 0.82):
        d.rectangle([0, int(S * y), S, int(S * y) + max(4, S // 90)], fill=(232, 150, 132))
    # run : walk bar (2:1)
    top, bot = int(S * 0.44), int(S * 0.60)
    w = S - 2 * pad
    r = int(S * 0.03)
    d.rounded_rectangle([pad, top, pad + int(w * 2 / 3) - S // 80, bot], radius=r, fill=WHITE)
    d.rounded_rectangle([pad + int(w * 2 / 3) + S // 80, top, S - pad, bot], radius=r, fill=WALK)
    # numerals-like ticks above: a simple arrow (direction of travel)
    ax = S - pad
    d.polygon([(pad, int(S * 0.30)), (ax - int(S * 0.08), int(S * 0.30)), (ax - int(S * 0.08), int(S * 0.25)), (ax, int(S * 0.33)), (ax - int(S * 0.08), int(S * 0.41)), (ax - int(S * 0.08), int(S * 0.36)), (pad, int(S * 0.36))], fill=DARK)
    return im.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)
for s in (192, 512):
    icon(s).save(os.path.join(OUT, f'icon-{s}.png'))
    icon(s, True).save(os.path.join(OUT, f'icon-maskable-{s}.png'))
icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
icon(64).save(os.path.join(OUT, 'favicon.png'))
print('icons written')
