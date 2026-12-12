#!/usr/bin/env python3
"""Generate the crawler-expansion tiles (32x32 PNGs) into crawl-ref/source/rltiles.

Guns and reward boxes are drawn here from scratch (our own art). Monster
sprites are recolours/edits of DCSS's own CC0 tiles (rltiles LICENSE), named
in SOURCES.md. Re-run after changing: python3 tools/art/make-tiles.py
"""
import colorsys, os
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'crawl-ref', 'source', 'rltiles')
OUT_ITEM = os.path.join(ROOT, 'item', 'weapon', 'ranged')
OUT_HAND = os.path.join(ROOT, 'player', 'hand1')
OUT_MISC = os.path.join(ROOT, 'item', 'misc')
OUT_MON = os.path.join(ROOT, 'mon', 'crawler')
OUT_EFF = os.path.join(ROOT, 'effect')
OUT_ART_W = os.path.join(ROOT, 'item', 'weapon', 'artefact')
OUT_ART_A = os.path.join(ROOT, 'item', 'armour', 'artefact')

def new(w=32, h=32):
    return Image.new('RGBA', (w, h), (0, 0, 0, 0))

def rect(im, x0, y0, x1, y1, c):
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            if 0 <= x < im.width and 0 <= y < im.height:
                im.putpixel((x, y), c)

def outline(im, c=(16, 14, 12, 255)):
    src = im.copy()
    for x in range(im.width):
        for y in range(im.height):
            if src.getpixel((x, y))[3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < im.width and 0 <= ny < im.height and src.getpixel((nx, ny))[3] > 0:
                    im.putpixel((x, y), c)
                    break
    return im

def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c[:3]) + (255,)

STEEL = (120, 126, 138)
DARK = (66, 68, 78)
WOOD = (128, 80, 42)
GRIP = (52, 46, 44)
WHITE = (214, 218, 228)
PLASMA = (90, 230, 255)

# Gun parts in the gun's own frame: u along the gun (0 = stock end), v across
# it (negative = top). Each part: (u0, u1, v0, v1, colour, material).
GUNS = {
    'pistol': [(2, 6, 1, 8, GRIP, 'grip'), (6, 8, 1, 3, DARK, 'metal'),
               (1, 17, -2, 1, STEEL, 'metal'), (16, 18, -1, 0, DARK, 'metal')],
    'shotgun': [(0, 10, -1, 3, WOOD, 'wood'), (9, 14, -2, 2, DARK, 'metal'),
                (14, 31, -2, 0, STEEL, 'metal'), (16, 25, 0, 2, WOOD, 'wood'),
                (11, 13, 2, 4, DARK, 'metal')],
    'auto': [(0, 7, -1, 2, DARK, 'metal'), (7, 20, -2, 2, STEEL, 'metal'),
             (20, 31, -1, 0, DARK, 'metal'), (12, 15, 2, 8, DARK, 'metal'),
             (8, 10, 2, 6, GRIP, 'grip'), (9, 17, -3, -2, DARK, 'metal')],
    'plasma': [(0, 8, -1, 3, WHITE, 'metal'), (8, 25, -3, 3, WHITE, 'metal'),
               (11, 22, -1, 1, PLASMA, 'glow'), (25, 31, -1, 1, DARK, 'metal'),
               (30, 31, -1, 1, PLASMA, 'glow'), (11, 13, 3, 7, GRIP, 'grip')],
}

def _noise(x, y, seed=0):
    h = (x * 374761393 + y * 668265263 + seed * 2147483647) & 0xffffffff
    h = (h ^ (h >> 13)) * 1274126177 & 0xffffffff
    return ((h >> 8) & 0xff) / 255.0

def render_parts(parts, angle_deg, centre, scale=1.0, size=32, seed=1):
    import math
    a = math.radians(angle_deg)
    d = (math.cos(a), -math.sin(a))
    n = (math.sin(a), math.cos(a))
    us = [q for p in parts for q in p[:2]]; vs = [q for p in parts for q in p[2:4]]
    uc = (min(us) + max(us)) / 2.0 * scale; vc = (min(vs) + max(vs)) / 2.0 * scale
    im = new(size, size)
    for y in range(size):
        for x in range(size):
            rx, ry = x + .5 - centre[0], y + .5 - centre[1]
            u = (rx * d[0] + ry * d[1] + uc) / scale
            v = (rx * n[0] + ry * n[1] + vc) / scale
            hit = None
            for p in parts:              # later parts draw on top
                if p[0] <= u < p[1] and p[2] <= v < p[3]:
                    hit = p
            if not hit:
                continue
            u0, u1, v0, v1, col, mat = hit
            t = (v - v0) / max(.01, (v1 - v0))
            if mat == 'glow':
                f = 1.15 if abs(t - .5) < .3 else .95
            else:
                f = 1.28 - .62 * t
                if t < .22:
                    f += .18
            nz = _noise(x, y, seed)
            if mat == 'wood':
                import math as m
                f *= .92 + .1 * m.sin(u * 2.3 + v * .7) + .06 * nz
            elif mat == 'metal':
                f *= .95 + .08 * nz
            else:
                f *= .93 + .1 * nz
            c = tuple(max(0, min(255, int(ch * f))) for ch in col)
            im.putpixel((x, y), c + (255,))
    return im

def dcss_finish(im, shadow=(2, 3), shadow_alpha=110):
    """Coloured dark outline and a soft drop shadow, as DCSS item tiles have."""
    from PIL import ImageFilter
    src = im.copy(); px = src.load()
    out = im.copy()
    for x in range(im.width):
        for y in range(im.height):
            if px[x, y][3]:
                continue
            nb = [px[x + dx, y + dy] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                  if 0 <= x + dx < im.width and 0 <= y + dy < im.height and px[x + dx, y + dy][3]]
            if nb:
                c = min(nb, key=lambda q: sum(q[:3]))
                out.putpixel((x, y), tuple(int(ch * .28) for ch in c[:3]) + (255,))
    if shadow:
        mask = out.split()[3].point(lambda a: shadow_alpha if a else 0)
        sh = Image.new('RGBA', out.size, (0, 0, 0, 0))
        sh.putalpha(mask)
        sh = sh.transform(sh.size, Image.AFFINE, (1, 0, -shadow[0], 0, 1, -shadow[1]))
        sh = sh.filter(ImageFilter.GaussianBlur(1.2))
        sh.alpha_composite(out)
        out = sh
    return out

def gun(kind):
    return dcss_finish(render_parts(GUNS[kind], 38, (16, 16), seed=len(kind)))

def _shaded_rect(im, x0, y0, x1, y1, col, seed=0):
    """Filled rectangle lit from above, with DCSS-like texture."""
    for y in range(y0, y1 + 1):
        t = 0 if y1 == y0 else (y - y0) / (y1 - y0)
        f = 1.3 - .55 * t
        for x in range(x0, x1 + 1):
            ff = f * (.94 + .1 * _noise(x, y, seed))
            im.putpixel((x, y), tuple(max(0, min(255, int(c * ff))) for c in col[:3]) + (255,))

def hand(kind):
    """Held version for dolls and armed monsters: drawn at native size,
    muzzle pointing away from the body (image left), grip in the weapon hand
    (around x=6, y=17), as DCSS draws held launchers."""
    im = new()
    if kind == 'pistol':
        _shaded_rect(im, 1, 14, 7, 15, STEEL, 1)
        _shaded_rect(im, 6, 16, 7, 18, GRIP, 2)
        im.putpixel((5, 16), DARK + (255,))
    elif kind == 'shotgun':
        _shaded_rect(im, 0, 14, 8, 15, STEEL, 1)
        _shaded_rect(im, 2, 16, 5, 16, WOOD, 2)
        _shaded_rect(im, 8, 14, 10, 16, DARK, 3)
        _shaded_rect(im, 11, 15, 13, 16, WOOD, 4)
        _shaded_rect(im, 12, 17, 14, 17, WOOD, 5)
    elif kind == 'auto':
        _shaded_rect(im, 0, 15, 3, 15, DARK, 1)
        _shaded_rect(im, 4, 14, 10, 16, STEEL, 2)
        _shaded_rect(im, 5, 13, 8, 13, DARK, 3)
        _shaded_rect(im, 6, 17, 7, 19, DARK, 4)
        _shaded_rect(im, 9, 17, 9, 18, GRIP, 5)
        _shaded_rect(im, 11, 14, 13, 15, DARK, 6)
    elif kind == 'plasma':
        _shaded_rect(im, 0, 14, 1, 16, DARK, 1)
        im.putpixel((0, 15), PLASMA + (255,))
        _shaded_rect(im, 2, 14, 10, 16, (184, 190, 204), 2)
        _shaded_rect(im, 4, 15, 8, 15, PLASMA, 3)
        im.putpixel((6, 15), (230, 255, 255, 255))
        _shaded_rect(im, 8, 17, 9, 18, GRIP, 4)
        _shaded_rect(im, 11, 15, 13, 16, (184, 190, 204), 5)
    return dcss_finish(im, shadow=None)

def box(tier):
    im = new()
    if tier == 0:   # cardboard
        base, top = (168, 122, 72, 255), (200, 156, 100, 255)
    elif tier == 1: # steel
        base, top = (112, 118, 128, 255), (158, 164, 174, 255)
    elif tier == 2: # gilded
        base, top = (196, 150, 40, 255), (244, 206, 90, 255)
    else:           # prismatic
        base, top = (150, 90, 200, 255), (214, 170, 246, 255)
    rect(im, 5, 14, 21, 28, base)                                   # front
    for y in range(9, 14):                                          # top
        d = 14 - y
        rect(im, 5 + d, y, 21 + d, y, top)
    for x in range(22, 27):                                         # side
        d = x - 21
        rect(im, x, 14 - d, x, 28 - d, shade(base, .68))
    if tier == 0:
        for y in range(9, 14):
            d = 14 - y; rect(im, 12 + d, y, 14 + d, y, (226, 206, 160, 255))
        rect(im, 12, 14, 14, 28, (214, 194, 146, 255))              # tape
        rect(im, 7, 22, 9, 24, (96, 64, 34, 255)); rect(im, 8, 21, 8, 21, (96, 64, 34, 255))
    elif tier == 1:
        for x, y in ((7, 16), (19, 16), (7, 26), (19, 26)):
            rect(im, x, y, x, y, (226, 230, 236, 255))
        rect(im, 11, 19, 15, 23, (58, 62, 70, 255)); rect(im, 13, 21, 13, 21, (200, 200, 120, 255))
    elif tier == 2:
        rect(im, 5, 18, 21, 19, (140, 98, 24, 255))
        rect(im, 11, 16, 15, 22, (130, 20, 44, 255)); rect(im, 12, 17, 13, 18, (255, 130, 150, 255))
    else:
        for x in range(5, 22):
            hh = (x - 5) / 17.0
            r, g, b = colorsys.hsv_to_rgb(hh, .55, 1)
            rect(im, x, 14, x, 28, (int(r * 255), int(g * 255), int(b * 255), 255))
        rect(im, 12, 19, 14, 23, (255, 255, 255, 255))
    px = im.load()
    for x in range(32):
        for y in range(32):
            if px[x, y][3]:
                f = .93 + .12 * _noise(x, y, tier + 7)
                if tier == 0:
                    f *= .96 + .05 * ((y * 3 + x) % 5 == 0)
                px[x, y] = tuple(min(255, int(c * f)) for c in px[x, y][:3]) + (255,)
    im = dcss_finish(im)
    if tier == 3:
        for x, y in ((2, 7), (29, 4), (2, 22), (29, 27), (15, 3)):
            rect(im, x, y, x, y, (255, 255, 200, 255))
    return im

# Reward box grades: (front, top) colours and trim.
GRADES = [('bronze', (150, 92, 48), (196, 132, 76)),
          ('silver', (150, 156, 166), (204, 210, 220)),
          ('gold', (196, 150, 40), (244, 206, 90)),
          ('platinum', (176, 196, 208), (232, 244, 252)),
          ('legendary', (120, 40, 150), (220, 120, 40)),
          ('celestial', None, None)]

def graded_box(i):
    """Reward boxes by quality grade: the same box, different metal."""
    name, base, top = GRADES[i]
    im = new()
    if base is None:
        base, top = (60, 70, 160), (150, 170, 250)
    base = base + (255,); top = top + (255,)
    rect(im, 5, 14, 21, 28, base)
    for y in range(9, 14):
        d = 14 - y
        rect(im, 5 + d, y, 21 + d, y, top)
    for x in range(22, 27):
        d = x - 21
        rect(im, x, 14 - d, x, 28 - d, shade(base, .68))
    trim = shade(top, 1.15)
    rect(im, 5, 18, 21, 18, trim); rect(im, 5, 24, 21, 24, trim)
    rect(im, 11, 17, 15, 22, shade(base, .55)); rect(im, 12, 18, 14, 20, trim)
    if name == 'celestial':
        for x in range(5, 22):
            r, g, b = colorsys.hsv_to_rgb((x - 5) / 17.0, .5, 1)
            for y in (14, 15, 27, 28):
                rect(im, x, y, x, y, (int(r * 255), int(g * 255), int(b * 255), 255))
    px = im.load()
    for x in range(32):
        for y in range(32):
            if px[x, y][3]:
                f = .93 + .12 * _noise(x, y, i + 21)
                px[x, y] = tuple(min(255, int(c * f)) for c in px[x, y][:3]) + (255,)
    im = dcss_finish(im)
    if name in ('legendary', 'celestial'):
        for x, y in ((2, 7), (29, 4), (2, 22), (29, 27), (15, 3)):
            rect(im, x, y, x, y, (255, 255, 210, 255))
    return im

def _finish_noise(im, seed):
    px = im.load()
    for x in range(32):
        for y in range(32):
            if px[x, y][3]:
                f = .92 + .14 * _noise(x, y, seed)
                px[x, y] = tuple(min(255, int(c * f)) for c in px[x, y][:3]) + (255,)
    return dcss_finish(im)

def feature_tiles():
    """Safe-room facilities and the challenge pylon (our own art)."""
    out = os.path.join(ROOT, 'dngn', 'dce'); os.makedirs(out, exist_ok=True)
    WOODL = (150, 100, 56, 255); WOODD = (96, 60, 32, 255)
    # Bed: wooden frame, pillow, red blanket.
    im = new()
    rect(im, 5, 6, 26, 28, WOODD); rect(im, 7, 8, 24, 26, (226, 226, 220, 255))
    rect(im, 9, 9, 22, 13, (250, 250, 246, 255)); rect(im, 7, 15, 24, 26, (170, 44, 40, 255))
    rect(im, 7, 15, 24, 16, (210, 80, 70, 255)); rect(im, 5, 4, 26, 6, WOODL)
    _finish_noise(im, 31).save(os.path.join(out, 'dce_bed.png'))
    # Workbench: table, vice, hammer and saw.
    im = new()
    rect(im, 3, 12, 28, 18, WOODL); rect(im, 3, 19, 28, 20, WOODD)
    rect(im, 5, 21, 7, 29, WOODD); rect(im, 24, 21, 26, 29, WOODD)
    rect(im, 5, 8, 9, 12, (90, 94, 104, 255)); rect(im, 6, 6, 8, 8, (120, 124, 134, 255))
    rect(im, 13, 9, 22, 10, (150, 156, 166, 255)); rect(im, 20, 7, 22, 11, (110, 70, 40, 255))
    rect(im, 13, 14, 24, 15, (190, 196, 206, 255)); rect(im, 24, 13, 26, 16, WOODD)
    _finish_noise(im, 32).save(os.path.join(out, 'dce_workbench.png'))
    # Healer: white cabinet with a red cross.
    im = new()
    rect(im, 7, 4, 24, 29, (226, 230, 234, 255)); rect(im, 7, 4, 24, 5, (250, 250, 250, 255))
    rect(im, 14, 9, 17, 20, (210, 30, 40, 255)); rect(im, 10, 13, 21, 16, (210, 30, 40, 255))
    rect(im, 9, 23, 22, 27, (180, 186, 192, 255)); rect(im, 15, 24, 16, 26, (90, 90, 100, 255))
    _finish_noise(im, 33).save(os.path.join(out, 'dce_healer.png'))
    # Pylon: dark obelisk with the System's magenta light.
    im = new()
    for y in range(3, 29):
        w = 3 + (y - 3) // 5
        rect(im, 16 - w, y, 15 + w, y, (54, 50, 64, 255))
    rect(im, 14, 8, 17, 22, (220, 60, 220, 255)); rect(im, 15, 10, 16, 20, (255, 170, 255, 255))
    im = glow(_finish_noise(im, 34), (230, 90, 230, 120))
    im.save(os.path.join(out, 'dce_pylon.png'))
    # Guild desk: counter, ledger, banner.
    im = new()
    rect(im, 4, 16, 27, 28, WOODL); rect(im, 4, 16, 27, 17, (186, 132, 80, 255))
    rect(im, 10, 12, 21, 16, (236, 228, 200, 255)); rect(im, 15, 12, 16, 16, (150, 120, 80, 255))
    rect(im, 22, 2, 24, 16, WOODD); rect(im, 24, 3, 30, 10, (40, 110, 170, 255))
    rect(im, 26, 5, 28, 8, (240, 200, 60, 255))
    _finish_noise(im, 35).save(os.path.join(out, 'dce_guild.png'))

def item_tiles():
    os.makedirs(OUT_MISC, exist_ok=True)
    for i, g in enumerate(GRADES):
        graded_box(i).save(os.path.join(OUT_MISC, 'reward_box_' + g[0] + '.png'))
    # Bonding treat: a bone-shaped biscuit.
    im = new(); bis = (206, 150, 84, 255)
    rect(im, 9, 14, 22, 18, bis)
    for cx, cy in ((8, 13), (8, 19), (23, 13), (23, 19)):
        rect(im, cx - 2, cy - 2, cx + 2, cy + 2, bis)
    rect(im, 12, 15, 19, 15, (236, 190, 120, 255))
    _finish_noise(im, 41).save(os.path.join(OUT_MISC, 'bonding_treat.png'))
    # Companion carrier: crate with a wire door.
    im = new(); body = (70, 120, 160, 255)
    rect(im, 4, 9, 27, 27, body); rect(im, 4, 9, 27, 10, shade(body, 1.3))
    rect(im, 8, 13, 19, 24, (30, 34, 40, 255))
    for x in range(9, 19, 2):
        rect(im, x, 13, x, 24, (190, 196, 206, 255))
    rect(im, 12, 5, 19, 6, (60, 60, 66, 255)); rect(im, 12, 6, 12, 9, (60, 60, 66, 255)); rect(im, 19, 6, 19, 9, (60, 60, 66, 255))
    rect(im, 22, 15, 25, 19, shade(body, .7))
    _finish_noise(im, 42).save(os.path.join(OUT_MISC, 'companion_carrier.png'))
    # Spike trap kit: plate with spikes.
    im = new()
    rect(im, 4, 21, 27, 26, (96, 100, 108, 255)); rect(im, 4, 21, 27, 21, (150, 156, 166, 255))
    for x in range(6, 27, 4):
        for y in range(9, 21):
            w = (y - 9) // 5
            rect(im, x - w, y, x + w, y, (190, 196, 206, 255) if y < 14 else (130, 136, 146, 255))
    _finish_noise(im, 43).save(os.path.join(OUT_MISC, 'trap_kit.png'))

def recolour(path, fn):
    im = Image.open(os.path.join(ROOT, path)).convert('RGBA')
    px = im.load()
    for x in range(im.width):
        for y in range(im.height):
            r, g, b, a = px[x, y]
            if a:
                px[x, y] = fn(r, g, b, x, y) + (a,)
    return im

def hue(rot, sat=1.0, val=1.0, sel=None):
    def f(r, g, b, x, y):
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if sel and not sel(h, s, v, x, y):
            return (r, g, b)
        h = (h + rot) % 1.0
        s = min(1, s * sat); v = min(1, v * val)
        rr, gg, bb = colorsys.hsv_to_rgb(h, s, v)
        return (int(rr * 255), int(gg * 255), int(bb * 255))
    return f

def is_shirt(h, s, v, x, y):
    # grey-ish shirt pixels of the DCSS human tiles (low saturation, upper body)
    return s < 0.25 and 0.25 < v < 0.95 and 12 <= y <= 20

def tint_shirt(colour):
    def f(r, g, b, x, y):
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if not is_shirt(h, s, v, x, y):
            return (r, g, b)
        th, ts, tv = colorsys.rgb_to_hsv(*(c / 255 for c in colour))
        rr, gg, bb = colorsys.hsv_to_rgb(th, ts, min(1, v * tv * 1.3))
        return (int(rr * 255), int(gg * 255), int(bb * 255))
    return f

def rust(r, g, b, x, y):
    v = (r + g + b) / 765.0
    if v > 0.82:
        return (255, 70, 40)
    return (int(70 + 150 * v), int(40 + 80 * v), int(26 + 40 * v))

def glow(im, colour):
    out = new(im.width, im.height)
    src = im.load()
    for x in range(im.width):
        for y in range(im.height):
            if src[x, y][3]:
                continue
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < im.width and 0 <= ny < im.height and src[nx, ny][3]:
                        out.putpixel((x, y), colour)
    out.alpha_composite(im)
    return out

def variant(kind, swap, seed=0):
    """A gun with some part colours swapped (for unrandarts)."""
    parts = [(u0, u1, v0, v1, swap.get(c, c), m) for (u0, u1, v0, v1, c, m) in GUNS[kind]]
    return render_parts(parts, 38, (16, 16), seed=seed or len(kind))

def unrand_tiles():
    os.makedirs(OUT_ART_W, exist_ok=True); os.makedirs(OUT_ART_A, exist_ok=True)
    # Grandpa's service pistol: blued steel, ivory grip, brass trigger.
    im = variant('pistol', {STEEL: (58, 66, 92), GRIP: (226, 214, 180),
                            DARK: (170, 130, 50)}, seed=11)
    dcss_finish(im).save(os.path.join(OUT_ART_W, 'urand_grandpas_pistol.png'))
    # Party Cannon: candy-striped shotgun with confetti.
    im = variant('shotgun', {WOOD: (236, 90, 170), STEEL: (250, 210, 60),
                             DARK: (60, 190, 220)}, seed=12)
    for (x, y), c in zip(((6, 5), (11, 3), (4, 11), (26, 20), (23, 27), (9, 8)),
                         ((255, 80, 80), (90, 230, 90), (90, 140, 255), (255, 230, 60),
                          (230, 90, 255), (255, 160, 40))):
        im.putpixel((x, y), c + (255,))
    dcss_finish(im).save(os.path.join(OUT_ART_W, 'urand_party_cannon.png'))
    # Prototype XR-9: hazard yellow casing, sickly green core.
    im = variant('plasma', {WHITE: (214, 190, 50), PLASMA: (120, 255, 90)}, seed=13)
    dcss_finish(im).save(os.path.join(OUT_ART_W, 'urand_prototype_xr9.png'))
    # Bathrobe: DCSS robe recoloured to towelling white with a sash.
    def towel(r, g, b, x, y):
        v = (r + g + b) / 765.0
        n = 8 if (x + y) % 3 == 0 else 0
        return (int(150 + 105 * v) - n, int(146 + 104 * v) - n, int(140 + 100 * v) - n)
    im = recolour('item/armour/robe1.png', towel)
    rect(im, 11, 17, 21, 18, (120, 150, 200, 255))
    im.save(os.path.join(OUT_ART_A, 'urand_unbothered_bathrobe.png'))
    # Foam finger: a big foam hand, index finger raised.
    im = new(); foam = (60, 120, 235, 255)
    rect(im, 9, 14, 22, 27, foam); rect(im, 13, 3, 17, 14, foam)
    rect(im, 22, 17, 25, 22, foam); rect(im, 10, 27, 21, 30, (240, 240, 245, 255))
    for x in range(im.width):
        for y in range(im.height):
            c = im.getpixel((x, y))
            if c[3] and c[:3] == foam[:3]:
                f = 1.15 if x < 13 else (0.8 if x > 19 else 1.0)
                f *= 0.94 if (x * 7 + y * 3) % 5 == 0 else 1.0
                im.putpixel((x, y), shade(foam, f))
    rect(im, 11, 19, 20, 21, (255, 255, 255, 255))
    dcss_finish(im).save(os.path.join(OUT_ART_A, 'urand_foam_finger.png'))

def main():
    unrand_tiles()
    for d in (OUT_ITEM, OUT_HAND, OUT_MISC, OUT_MON):
        os.makedirs(d, exist_ok=True)
    for kind, name in (('pistol', 'pistol'), ('shotgun', 'shotgun'),
                       ('auto', 'auto_rifle'), ('plasma', 'plasma_rifle')):
        gun(kind).save(os.path.join(OUT_ITEM, name + '.png'))
        hand(kind).save(os.path.join(OUT_HAND, name + '.png'))

    H = 'mon/humanoids/humans/'
    recolour('mon/nonliving/clockwork_bee.png', hue(0.55, .6, .9)).save(os.path.join(OUT_MON, 'scrap_drone.png'))
    turret = gun('auto')
    t = new(); body = (96, 100, 108, 255)
    rect(t, 8, 22, 23, 27, shade(body, .8)); rect(t, 10, 16, 21, 22, body); rect(t, 12, 14, 19, 16, shade(body, 1.2))
    rect(t, 14, 18, 15, 19, (255, 60, 40, 255))
    tg = render_parts(GUNS['auto'], 0, (16, 12), scale=.8, seed=5)
    t.alpha_composite(tg)
    px = t.load()
    for x in range(32):
        for y in range(32):
            if px[x, y][3] and y >= 14:
                f = (1.25 - .5 * (y - 14) / 14) * (.93 + .1 * _noise(x, y, 3))
                if px[x, y][:3] != (255, 60, 40):
                    px[x, y] = tuple(min(255, int(c * f)) for c in px[x, y][:3]) + (255,)
    dcss_finish(t).save(os.path.join(OUT_MON, 'sentry_turret.png'))
    recolour(H + 'human2.png', tint_shirt((120, 96, 60))).save(os.path.join(OUT_MON, 'desperate_crawler.png'))
    recolour(H + 'human.png', tint_shirt((170, 40, 30))).save(os.path.join(OUT_MON, 'raider_chief.png'))
    recolour('mon/humanoids/troll.png', hue(0.72, 0.8, 1.0)).save(os.path.join(OUT_MON, 'mutant_hulk.png'))
    glow(recolour(H + 'human3.png', hue(0.3, 1.4, 1.0, lambda h, s, v, x, y: s > .15)), (120, 255, 90, 150)).save(os.path.join(OUT_MON, 'glowing_mutant.png'))
    recolour('mon/nonliving/peacekeeper.png', rust).save(os.path.join(OUT_MON, 'shredder_bot.png'))
    recolour(H + 'human3.png', tint_shirt((70, 120, 70))).save(os.path.join(OUT_MON, 'settler.png'))
    recolour(H + 'human2.png', tint_shirt((220, 120, 30))).save(os.path.join(OUT_MON, 'captive_crawler.png'))
    glow(recolour(H + 'human.png', tint_shirt((60, 200, 220))), (120, 230, 255, 90)).save(os.path.join(OUT_MON, 'safe_room_guide.png'))
    feature_tiles()
    item_tiles()

if __name__ == '__main__':
    main()
