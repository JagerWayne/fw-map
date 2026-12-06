# Draws the app icon as 32x32 pixel art (explosion over a green island on the sea) and exports every PWA size.
#   python tools/make-icons.py      -> public/icons/*.png
from PIL import Image, ImageDraw
import math, os

N = 32
SEA, SEA2, SAND, GRASS, GRASS2 = (31, 84, 189), (44, 120, 214), (242, 220, 152), (88, 184, 58), (63, 150, 46)
FIRE = [(255, 250, 210), (255, 226, 90), (255, 160, 40), (230, 70, 30), (140, 30, 20)]
SMOKE = (70, 60, 70)

def art():
    im = Image.new("RGB", (N, N), SEA)
    px = im.load()
    for y in range(N):
        for x in range(N):
            if (x * 7 + y * 13) % 23 == 0: px[x, y] = SEA2           # wave flecks
    for y in range(21, 29):                                           # island
        half = int(13 - abs(y - 25) * 2.2)
        for x in range(16 - half, 16 + half):
            edge = x in (16 - half, 16 + half - 1) or y in (21, 28)
            px[x, y] = SAND if edge else (GRASS if (x + y) % 3 else GRASS2)
    cx, cy = 16, 14                                                   # explosion: jagged star with hot core
    for y in range(N):
        for x in range(N):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            a, r = math.atan2(dy, dx), math.hypot(dx, dy)
            spike = 7.5 + 3.2 * (math.cos(a * 8) ** 2) + 1.2 * math.cos(a * 3 + 1)
            if r < spike + 1.2 and r >= spike - 0.2 and y < 22: px[x, y] = SMOKE
            if r < spike:
                k = min(len(FIRE) - 1, int(r / spike * len(FIRE)))
                px[x, y] = FIRE[k]
    return im

def save(img, size, path, inset=0):
    canvas = Image.new("RGB", (size, size), SEA)
    inner = size - 2 * inset
    canvas.paste(img.resize((inner, inner), Image.NEAREST), (inset, inset))
    canvas.save(path)

out = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
a = art()
for s in (192, 512): save(a, s, os.path.join(out, f"icon-{s}.png"))
for s in (192, 512): save(a, s, os.path.join(out, f"icon-maskable-{s}.png"), inset=s // 10)  # artwork inside the maskable safe zone
save(a, 180, os.path.join(out, "apple-touch-icon.png"))
print("icons written to", os.path.normpath(out))
