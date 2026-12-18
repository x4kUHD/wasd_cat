"""Paints the overgrown shrine, outside and in, into sprites/. Run: uv run --with pillow --with numpy tools/make_temple.py

Sizes and spots used by temple.js are noted next to each sprite, keep them in step.
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "sprites"
rng = np.random.default_rng(7)


def rgb(h, a=255):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), a)


def mix(a, b, t):
    return tuple(int(round(p * (1 - t) + q * t)) for p, q in zip(a[:3], b[:3])) + (255,)


def save(arr, name):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA").save(OUT / f"{name}.png", optimize=True)


def noise(w, h, cell, seed=None):
    r = np.random.default_rng(seed) if seed is not None else rng
    gw, gh = w // cell + 3, h // cell + 3
    g = r.random((gh, gw))
    y, x = np.mgrid[0:h, 0:w] / cell
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    top = g[y0, x0] * (1 - fx) + g[y0, x0 + 1] * fx
    bot = g[y0 + 1, x0] * (1 - fx) + g[y0 + 1, x0 + 1] * fx
    return top * (1 - fy) + bot * fy


def poly_mask(w, h, pts):
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).polygon(pts, fill=255)
    return np.array(im) > 0


def grow(m, n=1):
    for _ in range(n):
        q = np.pad(m, 1)
        m = m | q[:-2, 1:-1] | q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]
    return m


def edge(m):
    """the pixels just outside a mask"""
    return grow(m) & ~m


def put(img, m, c):
    img[m] = rgb(c) if isinstance(c, str) else c


# ---------------------------------------------------------------- palette
INK = "#26302a"
STONE = ["#e0dbbb", "#bdbb9e", "#979c88", "#76806f", "#596455", "#414b42"]   # lit -> deep
MOSS = ["#cfe46e", "#a5cf55", "#7db449", "#5a9443", "#41733e", "#2e5536"]
GLOW = ["#fff7cf", "#ffd65e", "#f5a03a", "#b8642a"]
VOID = ["#0b100e", "#121a16", "#1a2620"]
PINK, WHITE, BLUE = "#f0b6cb", "#fffaf0", "#8fbcff"


def shade(level, ramp=STONE):
    return ramp[int(max(0, min(len(ramp) - 1, level)))]


def moss_paint(img, mask, light, n):
    """moss with its own lumpy lighting. light: 0..1 per pixel"""
    lv = 4.2 - light * 3.6 - (n - 0.5) * 1.6
    for i in range(6):
        put(img, mask & (np.clip(lv, 0, 5).astype(int) == i), MOSS[i])
    # speckle highlights on the tops of lumps
    put(img, mask & (n > 0.78) & (light > 0.5), MOSS[0])


# ================================================================ EXTERIOR
# temple.png 160x152. body foot at y=134, steps reach y=146. door: x 63..97, top of arch y=80
TW, TH = 160, 152
CX = 80
FOOT = 134
DOOR_L, DOOR_R, DOOR_TOP = 63, 97, 80
DOOR_R0 = 17           # arch radius, centre at (80, 97)
ARCH_CY = DOOR_TOP + DOOR_R0


def door_mask(w, h, grow_by=0):
    Y, X = np.mgrid[0:h, 0:w]
    r = DOOR_R0 + grow_by
    rect = (X >= DOOR_L - grow_by) & (X < DOOR_R + grow_by) & (Y >= ARCH_CY) & (Y < FOOT)
    arch = np.hypot(X - (CX - 0.5), Y - ARCH_CY) < r
    return rect | (arch & (Y < ARCH_CY + 1))


def make_exterior():
    Y, X = np.mgrid[0:TH, 0:TW]
    img = np.zeros((TH, TW, 4))
    n_big, n_mid, n_fine = noise(TW, TH, 14), noise(TW, TH, 6), noise(TW, TH, 3)

    # ---- silhouette: a bell with a rounded crown and two ears
    t = np.clip((Y - 44) / 90, 0, 1)
    hw = np.where(Y >= 44, 45 + 14 * t ** 1.7, 45 * np.sqrt(np.clip(1 - ((44 - Y) / 27) ** 2, 0, 1)))
    body = (np.abs(X - (CX - 0.5)) < hw) & (Y < FOOT) & (Y >= 17)
    ear_l = poly_mask(TW, TH, [(37, 34), (45, 5), (63, 22)])
    ear_r = poly_mask(TW, TH, [(97, 22), (110, 9), (114, 10), (116, 7), (123, 34)])   # chipped tip
    ears = (ear_l | ear_r) & ~body
    solid = body | ear_l | ear_r
    nx = np.clip((X - (CX - 0.5)) / np.maximum(hw, 1), -1, 1)

    # ---- stone, as a cylinder lit from the top left
    light = 0.5 - nx * 0.62 + np.clip((60 - Y) / 140, 0, 0.3)
    # courses bow down at the sides, like rings around a drum
    bow = 4.5 * nx ** 2
    course_y = (FOOT - Y - bow) / 10.0
    course = np.floor(course_y).astype(int)
    frac = course_y - course
    joint_w = 17
    jx = (X + course * 9 + (course % 3) * 4) / joint_w
    joint_frac = jx - np.floor(jx)
    block_id = course * 97 + np.floor(jx).astype(int)
    block_tone = (np.sin(block_id * 12.9898) * 43758.5453) % 1  # a stable random tone per block
    lvl = 4.0 - light * 3.3 + (block_tone - 0.5) * 0.9 + (n_fine - 0.5) * 0.5
    stone_body = body & (Y >= 44)
    for i in range(6):
        put(img, solid & (np.clip(lvl, 0, 5).astype(int) == i), STONE[i])
    mortar = stone_body & ((frac < 0.11) | (joint_frac < 0.07 * 17 / joint_w * 1.0))
    put(img, mortar, STONE[5])
    # a lit lip on the top of each block
    put(img, stone_body & (frac > 0.86) & (frac < 0.97) & (light > 0.45) & (joint_frac > 0.08), STONE[0])
    # chips and cracks
    chips = stone_body & (n_fine > 0.83) & (block_tone > 0.6)
    put(img, chips, STONE[4])

    # crown: a smooth weathered dome, banded
    crown = solid & (Y < 44)
    lvl_c = 3.7 - light * 3.3 + (n_mid - 0.5) * 0.8
    for i in range(6):
        put(img, crown & (np.clip(lvl_c, 0, 5).astype(int) == i), STONE[i])
    # inner ear: a shaded hollow
    for cx_, sgn in ((49, 1), (111, -1)):
        hollow = poly_mask(TW, TH, [(cx_ - 6 * sgn, 31), (cx_ - 2 * sgn, 13), (cx_ + 8 * sgn, 26)])
        put(img, hollow & solid, STONE[4])
        put(img, hollow & solid & (Y > 25), STONE[5])

    # a carved frieze band around the drum
    band = stone_body & (np.abs(Y + bow * 0.6 - 60) < 4)
    put(img, band, STONE[3])
    meander = band & ((((X + 2) // 4) % 3 == 0) | (np.abs(Y + bow * 0.6 - 60) > 2.6))
    put(img, meander & (light > 0.35), STONE[1])
    put(img, meander & (light <= 0.35), STONE[2])

    # ---- the door: an arch of big wedge stones
    dm = door_mask(TW, TH)
    frame = door_mask(TW, TH, 6) & ~dm & (Y < FOOT)
    ang = np.arctan2(Y - ARCH_CY, X - (CX - 0.5))
    wedge = np.floor((ang + math.pi) / (math.pi / 9)).astype(int)
    upper = Y < ARCH_CY
    fl = np.where(upper, wedge % 2, ((FOOT - Y) // 9) % 2)
    put(img, frame, STONE[1])
    put(img, frame & (fl == 1), STONE[2])
    put(img, frame & (X > CX + 4) & ~upper, STONE[3])
    put(img, frame & (X > CX + 4) & ~upper & (fl == 1), STONE[4])
    # seams between the wedges
    seam = frame & upper & (np.abs(((ang + math.pi) / (math.pi / 9)) % 1) < 0.12)
    put(img, seam, STONE[4])
    # keystone
    key = poly_mask(TW, TH, [(74, 72), (86, 72), (84, 84), (76, 84)])
    put(img, key, STONE[1])
    put(img, key & (X > 81), STONE[2])
    put(img, edge(key) & frame, INK)
    # inner and outer rims of the frame
    put(img, edge(dm) & frame, INK)
    put(img, edge(frame | dm) & stone_body & (Y < FOOT), STONE[5])

    # ---- medallion with a paw, above the keystone
    med_c = (80, 62)
    md = np.hypot(X - med_c[0] + 0.5, Y - med_c[1] + 0.5)
    put(img, md < 10.5, STONE[5])
    put(img, md < 9.5, STONE[1])
    put(img, (md < 9.5) & (X - Y > 80 - 62), STONE[2])
    put(img, (md < 7.5) & (md >= 6.5), STONE[3])
    paw = np.zeros((TH, TW), bool)
    for px, py, r in ((80, 64.5, 2.7), (75.5, 59.6, 1.3), (78.3, 57.6, 1.3), (81.7, 57.6, 1.3), (84.5, 59.6, 1.3)):
        paw |= np.hypot(X - px + 0.5, Y - py + 0.5) < r + 0.2
    glow_mask = paw.copy()

    # ---- glowing circuit lines, like old carved channels
    channels = np.zeros((TH, TW), bool)

    def line(a, b):
        (x0, y0), (x1, y1) = a, b
        steps = max(abs(x1 - x0), abs(y1 - y0)) * 2 + 1
        for s in np.linspace(0, 1, int(steps)):
            channels[int(round(y0 + (y1 - y0) * s)), int(round(x0 + (x1 - x0) * s))] = True

    nodes = []
    for sgn in (-1, 1):
        a = (80 + sgn * 11, 62)
        b = (80 + sgn * 22, 62)
        c = (80 + sgn * 27, 67)
        d = (80 + sgn * 27, 100)
        e = (80 + sgn * 33, 106)
        f = (80 + sgn * 33, 124)
        line(a, b); line(b, c); line(c, d); line(d, e); line(e, f)
        g = (80 + sgn * 18, 52)
        h = (80 + sgn * 26, 40)
        k = (80 + sgn * 30, 28)
        line(b, g); line(g, h); line(h, k)
        line((80 + sgn * 27, 84), (80 + sgn * 42, 84))
        nodes += [b, d, f, h, k, (80 + sgn * 42, 84)]
    line((80, 52), (80, 36)); line((80, 36), (80 + 8, 28)); line((80, 36), (80 - 8, 28))
    nodes += [(80, 36), (88, 28), (72, 28)]
    for nx_, ny_ in nodes:
        channels |= (np.abs(X - nx_) <= 1) & (np.abs(Y - ny_) <= 1)
    channels &= solid & ~frame & ~dm & (md > 10.5)
    # carved: a dark groove with a lit lower lip
    put(img, channels, STONE[5])
    lip = np.roll(channels, 1, 0) & ~channels & solid
    put(img, lip & (light > 0.3), STONE[1])
    glow_mask |= channels
    # the glyph is cut into the medallion
    put(img, paw, STONE[5])

    # ---- moss: thick on the crown and ears, dripping down, creeping up from the ground
    top_w = np.clip((70 - Y) / 50, 0, 1)
    bottom_w = np.clip((Y - 110) / 24, 0, 1)
    side_w = np.clip(np.abs(nx) - 0.55, 0, 1) * 1.2
    drip = np.clip(np.sin(X * 0.55 + n_big * 6) * 0.5 + 0.5, 0, 1)
    moss_v = top_w * 1.15 + bottom_w * 0.9 * (0.6 + n_big) + side_w * (n_mid) + drip * 0.18 * (Y < 80) + (n_big - 0.5) * 0.7 + (n_fine - 0.5) * 0.25
    moss = solid & (moss_v > 0.72) & ~dm
    # ears stay bare stone up top, moss only climbs their base
    moss &= ~(ears & (Y < 22 + n_mid * 12))
    # keep the face readable: the medallion and keystone stay mostly clean
    moss &= ~((md < 12) & (n_fine < 0.7))
    moss &= ~(key & (n_fine < 0.75))
    moss_light = np.clip(0.42 - nx * 0.5 + (moss_v - 0.7) * 0.35 + (n_mid - 0.5) * 0.7 + np.clip((40 - Y) / 80, 0, 0.25), 0, 1)
    moss_paint(img, moss, moss_light, n_fine)
    # moss lumps cast a shadow line on the stone under them
    under = np.roll(moss, 1, 0) & ~moss & solid & ~dm
    put(img, under, STONE[5])
    glow_mask &= ~moss

    # ---- plinth and steps
    plinth = (np.abs(X - (CX - 0.5)) < 64) & (Y >= FOOT - 6) & (Y < FOOT + 3)
    plinth &= ~body | (Y >= FOOT)
    put(img, plinth, STONE[3])
    put(img, plinth & (Y < FOOT - 3), STONE[2])
    put(img, plinth & (Y >= FOOT), STONE[4])
    steps = []
    for i, (hw_, y0) in enumerate(((24, FOOT), (28, FOOT + 4), (32, FOOT + 8))):
        tread = (np.abs(X - (CX - 0.5)) < hw_) & (Y >= y0) & (Y < y0 + 2)
        riser = (np.abs(X - (CX - 0.5)) < hw_) & (Y >= y0 + 2) & (Y < y0 + 4)
        put(img, tread, STONE[1])
        put(img, tread & (X > CX + hw_ - 8), STONE[2])
        put(img, riser, STONE[3])
        put(img, riser & (X > CX + hw_ - 8), STONE[4])
        steps.append(tread | riser)
    stairs = steps[0] | steps[1] | steps[2]
    put(img, stairs & (n_fine > 0.8), MOSS[3])
    put(img, stairs & (n_fine > 0.88), MOSS[2])
    solid |= plinth | stairs

    # outline it all
    put(img, edge(solid) & ~dm, INK)
    put(img, dm, (0, 0, 0, 0))
    img[dm] = 0
    ears_and_body = solid.copy()

    # ---- clumps of fern and grass at the foot, overlapping the base
    def fern(cx_, cy_, size, flip=1):
        for k in range(7):
            a = -math.pi / 2 + (k - 3) * 0.42 * flip + rng.normal(0, 0.08)
            ln = size * (1 - abs(k - 3) * 0.12)
            for s in np.linspace(0, 1, int(ln * 2)):
                bend = s * s * 0.9 * (1 if math.cos(a) > 0 else -1)
                x = cx_ + math.cos(a + bend * 0.5) * ln * s
                y = cy_ + math.sin(a + bend * 0.5) * ln * s * 0.8
                xi, yi = int(round(x)), int(round(y))
                if 0 <= xi < TW and 0 <= yi < TH:
                    img[yi, xi] = rgb(MOSS[1] if s > 0.6 else MOSS[2] if s > 0.3 else MOSS[4])
                    if int(s * 10) % 2 == 0 and s > 0.15:
                        for o in (-1, 1):
                            yy_ = yi + 1
                            if 0 <= xi + o < TW and yy_ < TH and img[yy_, xi + o, 3] == 0 or (0 <= xi + o < TW and yy_ < TH and not dm[yy_, xi + o]):
                                img[yy_, xi + o] = rgb(MOSS[3])

    for cx_, cy_, sz, fl_ in ((26, 136, 12, 1), (36, 138, 9, -1), (134, 136, 12, -1), (124, 139, 9, 1), (18, 132, 8, 1), (143, 133, 8, -1)):
        fern(cx_, cy_, sz, fl_)
    # flowers dotted on the moss
    for _ in range(22):
        y, x = rng.integers(10, FOOT), rng.integers(20, 140)
        if moss[y, x] and moss[y + 1, x]:
            c = (PINK, WHITE, GLOW[1], BLUE)[rng.integers(4)]
            img[y, x] = rgb(c)

    save(img, "temple")

    # ---- door: the dark inside, drawn under the cat
    door = np.zeros((TH, TW, 4))
    depth = (Y - DOOR_TOP) / (FOOT - DOOR_TOP)
    put(door, dm, VOID[0])
    put(door, dm & (depth > 0.55), VOID[1])
    put(door, dm & (depth > 0.8), VOID[2])
    # a hint of the corridor floor going back
    put(door, dm & (Y > FOOT - 6) & (np.abs(X - (CX - 0.5)) < 12), "#22302a")
    put(door, dm & (Y > FOOT - 3) & (np.abs(X - (CX - 0.5)) < 15), "#2b3b33")
    save(door, "temple_door")

    # ---- fog over the cat in the doorway: deep shade up top, a little green mist on the floor
    fog = np.zeros((TH, TW, 4))
    for y in range(DOOR_TOP, FOOT):
        a = int(np.clip(235 - (y - DOOR_TOP) * 5.2, 0, 235))
        row = dm[y]
        fog[y, row] = (*rgb(VOID[0])[:3], a)
    mist = dm & (Y > FOOT - 7)
    fog[mist] = (*rgb("#9fd6b0")[:3], 28)
    fog[dm & (Y > FOOT - 4)] = (*rgb("#9fd6b0")[:3], 45)
    save(fog, "temple_doorfog")

    # ---- glow: the carved lines and paw, lit, with a halo. drawn over the body, faded in and out
    glow = np.zeros((TH, TW, 4))
    halo = grow(glow_mask, 1) & ~glow_mask & ears_and_body
    glow[halo] = (*rgb(GLOW[2])[:3], 110)
    glow[glow_mask] = rgb(GLOW[1])
    core = glow_mask & (n_fine > 0.55)
    glow[core | paw] = rgb(GLOW[0])
    # light spilling from cracks in the plinth
    for cx_ in (40, 58, 104, 121):
        for y in range(FOOT - 5, FOOT - 1):
            glow[y, cx_ + (y % 2)] = rgb(GLOW[1])
    save(glow, "temple_glow")

    # ---- vines over the arch and down the face: 2px strips sway in temple.js
    vines = np.zeros((TH, TW, 4))
    starts = [(62, 76, 26), (67, 74, 34), (72, 70, 18), (77, 73, 30), (86, 72, 22), (91, 74, 38), (96, 76, 20), (101, 80, 16),
              (34, 46, 40), (42, 40, 30), (118, 44, 44), (126, 50, 26), (52, 32, 22), (108, 30, 26)]
    for sx, sy, ln in starts:
        x = float(sx)
        for i in range(ln):
            y = sy + i
            x += math.sin(i * 0.35 + sx) * 0.25
            xi = int(round(x))
            if not (0 <= xi < TW and y < TH):
                break
            vines[y, xi] = rgb(MOSS[4] if i % 5 else MOSS[5])
            if i % 3 == 1:
                side = 1 if (i // 3) % 2 else -1
                c = MOSS[1] if side < 0 else MOSS[2]
                if 0 <= xi + side < TW:
                    vines[y, xi + side] = rgb(c)
                if 0 <= xi + side * 2 < TW and i % 6 == 1:
                    vines[y, xi + side * 2] = rgb(MOSS[2])
            if i == ln - 1:
                vines[y, xi] = rgb(MOSS[0])
    # a mossy overhang along the arch top, which the vines hang from
    lip = door_mask(TW, TH, 3) & ~door_mask(TW, TH, -1) & (Y < ARCH_CY + 4) & (n_mid > 0.38)
    moss_paint(vines, lip, np.clip(0.7 - (X - 80) / 40, 0, 1), n_fine)
    save(vines, "temple_vines")


# ---------------------------------------------------------------- ground around the shrine
# temple_ground.png 256x128, drawn with its top left at the shrine's (-48, 96)
GW, GH = 256, 128


def make_ground():
    Y, X = np.mgrid[0:GH, 0:GW]
    img = np.zeros((GH, GW, 4))
    n1, n2 = noise(GW, GH, 10), noise(GW, GH, 4)
    ox, oy = -48, 96   # this sprite's top left in shrine space
    sx, sy = X + ox, Y + oy
    # soft shade under and to the right of the shrine
    sh = np.hypot((sx - 86) / 70, (sy - 136) / 10) < 1
    img[sh] = (*rgb("#41733e")[:3], 70)
    # moss carpet spreading from the base
    carpet = np.hypot((sx - 80) / 84, (sy - 134) / (18 + n1 * 14)) + (n2 - 0.5) * 0.3 < 1
    img[carpet] = rgb(MOSS[3])
    img[carpet & (n1 > 0.55)] = rgb(MOSS[2])
    img[carpet & (n1 > 0.55) & (n2 > 0.72)] = rgb(MOSS[1])
    # a winding flagstone path down from the steps
    path = np.zeros((GH, GW), bool)
    stones = []
    for k in range(7):
        t = k / 6
        cx_ = 80 + math.sin(t * 2.4) * 9 + rng.normal(0, 1.5)
        cy_ = 151 + k * 11
        for side in (-1, 1):
            w = rng.uniform(13, 16) * (1 - k * 0.04)
            stones.append((cx_ + side * (w * 0.5 + 0.5), cy_ + rng.normal(0, 0.8), w, rng.uniform(4.4, 5.2), rng.uniform(0, 6)))
    for cx_, cy_, w, h, p in stones:
        d = np.hypot((sx - cx_) / w * 2, (sy - cy_) / h) / (1 + 0.12 * np.sin(np.arctan2(sy - cy_, sx - cx_) * 3 + p))
        st = d < 1
        if not st.any():
            continue
        path |= st
        lit = (sy - cy_) < -h * 0.2 + np.sin(sx * 0.8 + p)
        img[edge(st) & (img[..., 3] < 255) | edge(st) & ~path] = rgb(STONE[4])
        img[st] = rgb(STONE[2])
        img[st & lit] = rgb(STONE[1])
        img[st & (d < 0.55) & lit] = rgb(STONE[0])
        img[st & (n2 > 0.76)] = rgb(MOSS[2])
        img[st & (n2 > 0.86)] = rgb(MOSS[3])
    # rubble and pebbles
    for _ in range(26):
        x, y = rng.integers(0, GW - 4), rng.integers(30, GH - 4)
        if path[y, x] or path[y + 2, x + 2]:
            continue
        s = rng.integers(1, 4)
        img[y:y + s, x:x + s + 1] = rgb(STONE[2])
        img[y, x:x + s] = rgb(STONE[0])
        img[y + s, x:x + s + 1] = rgb(STONE[4])
    # grass tufts and flowers on the carpet's edge
    for _ in range(90):
        x, y = rng.integers(2, GW - 2), rng.integers(4, GH - 2)
        if path[y, x]:
            continue
        c = MOSS[rng.integers(0, 3)]
        for i in range(rng.integers(2, 4)):
            img[y - i, x + (i == 2) * (1 if x % 2 else -1)] = rgb(c)
    for _ in range(30):
        x, y = rng.integers(2, GW - 2), rng.integers(4, GH - 2)
        if carpet[y, x] and not path[y, x]:
            img[y, x] = rgb((PINK, WHITE, GLOW[1], BLUE)[rng.integers(4)])
    save(img, "temple_ground")


# ---------------------------------------------------------------- props: broken pillars and a mossy cat statue
def make_props():
    # temple_pillars.png: 2 columns of 24x52, foot at y=49
    img = np.zeros((52, 48, 4))
    for col, top in ((0, 14), (1, 26)):
        Y, X = np.mgrid[0:52, 0:24]
        n = noise(24, 52, 3, seed=col + 4)
        jag = top + np.round(np.sin(X * 1.7 + col) * 2 + np.sin(X * 0.6) * 2)
        shaft = (np.abs(X - 11.5) < 7) & (Y >= jag) & (Y < 46)
        base = (np.abs(X - 11.5) < 9) & (Y >= 43) & (Y < 50)
        m = shaft | base
        nx = (X - 11.5) / 8
        lvl = 2.2 + nx * 2.4 + (n - 0.5) * 0.8
        cell = np.zeros((52, 24, 4))
        for i in range(6):
            put(cell, m & (np.clip(lvl, 0, 5).astype(int) == i), STONE[i])
        # fluting
        put(cell, shaft & (np.abs(X - 11.5) < 6) & (X % 3 == 0), STONE[4])
        put(cell, shaft & (X % 3 == 0) & (nx < -0.3), STONE[3])
        # broken top face
        topf = shaft & (Y < jag + 2)
        put(cell, topf, STONE[1])
        put(cell, base & (Y < 45), STONE[1])
        put(cell, base & (Y < 45) & (X > 14), STONE[2])
        # moss cap and creeping moss
        mv = (jag + 6 - Y) / 6 + (n - 0.5) + np.clip((Y - 40) / 10, 0, 1) * n * 1.4
        mm = m & (mv > 0.55)
        moss_paint(cell, mm, np.clip(0.6 - nx * 0.4, 0, 1), n)
        put(cell, edge(m), INK)
        # a vine winding round the shaft
        for y in range(top + 2, 46):
            x = int(round(11.5 + math.sin(y * 0.45 + col * 2) * 6))
            if math.cos(y * 0.45 + col * 2) > -0.2:
                cell[y, x] = rgb(MOSS[4])
                if y % 3 == 0:
                    cell[y, x - 1] = rgb(MOSS[1])
        img[:, col * 24:col * 24 + 24] = cell
    save(img, "temple_pillars")

    # temple_statue.png 36x36, foot at y=33: a sitting cat, long since swallowed by moss
    S = 36
    Y, X = np.mgrid[0:S, 0:S]
    n = noise(S, S, 3, seed=9)
    body = np.hypot((X - 17.5) / 12, (Y - 25) / 9) < 1
    head = np.hypot((X - 17.5) / 8, (Y - 12) / 7) < 1
    ears = poly_mask(S, S, [(10, 9), (12, 1), (17, 7)]) | poly_mask(S, S, [(19, 7), (24, 2), (25, 10)])
    plinth = (np.abs(X - 17.5) < 14) & (Y >= 29) & (Y < 34)
    m = body | head | ears | plinth
    img = np.zeros((S, S, 4))
    nx = (X - 17.5) / 12
    lvl = 2.3 + nx * 2 + (n - 0.5) + (Y > 29) * 0.8
    for i in range(6):
        put(img, m & (np.clip(lvl, 0, 5).astype(int) == i), STONE[i])
    put(img, plinth & (Y < 31), STONE[2])
    mv = 1 - (Y - 4) / 30 + (n - 0.5) * 0.9 + 0.15
    mm = m & ~plinth & (mv > 0.45)
    moss_paint(img, mm, np.clip(0.75 - nx * 0.5 - (Y - 10) / 40, 0, 1), n)
    # one weathered eye still shows, and catches the light
    img[12, 14] = rgb(STONE[5])
    img[12, 13] = rgb(STONE[4])
    img[11, 21] = rgb(STONE[5])
    put(img, edge(m), INK)
    save(img, "temple_statue")


# ================================================================ INTERIOR
# shrine_room.png 480x384. floor from y=112 to 352. door gap x 216..264 in the front wall
RW, RH = 480, 384
FLOOR_TOP, FLOOR_BOT = 112, 352
SIDE = 24
DOOR_X0, DOOR_X1 = 216, 264
POOLS = [(88, 196, 184, 276), (296, 196, 392, 276)]   # x0, y0, x1, y1
ALTAR = (240, 214)
LIGHT_POOL = (240, 226, 74, 46)


def make_room():
    Y, X = np.mgrid[0:RH, 0:RW]
    img = np.zeros((RH, RW, 4))
    n1, n2, n3 = noise(RW, RH, 16), noise(RW, RH, 6), noise(RW, RH, 3)
    img[:] = rgb(VOID[0])

    # ---- floor: big worn flagstones, staggered
    floor = (Y >= FLOOR_TOP) & (Y < FLOOR_BOT) & (X >= SIDE) & (X < RW - SIDE)
    row = (Y - FLOOR_TOP) // 24
    colx = (X + (row % 2) * 16) // 32
    fid = row * 131 + colx
    ftone = (np.sin(fid * 78.233) * 43758.5453) % 1
    fy, fx = (Y - FLOOR_TOP) % 24, (X + (row % 2) * 16) % 32
    FLOOR = ["#7f8a77", "#6c7766", "#5c6758", "#4b5649", "#3c463c"]
    lv = 1.4 + (ftone - 0.5) * 1.6 + (n2 - 0.5) * 0.8
    for i in range(5):
        put(img, floor & (np.clip(lv, 0, 4).astype(int) == i), FLOOR[i])
    grout = floor & ((fy == 0) | (fx == 0))
    put(img, grout, FLOOR[4])
    put(img, floor & ((fy == 1) | (fx == 1)) & ~grout, "#94a08a")   # worn lit edge
    # cracks

    # grass and moss pushing up through the grout, thicker toward the light
    lx, ly, lrx, lry = LIGHT_POOL
    sun = np.hypot((X - lx) / (lrx * 1.9), (Y - ly) / (lry * 2.1))
    growth = (1.15 - sun) + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.35
    mossy = floor & (growth > 0.55)
    moss_paint(img, mossy, np.clip(1.1 - sun, 0, 1), n3)
    put(img, floor & ~mossy & grout & (growth > 0.25), MOSS[4])
    put(img, floor & ~mossy & grout & (growth > 0.4) & (n3 > 0.5), MOSS[3])
    # lush patch in the sun: grass blades and flowers
    patch = np.hypot((X - lx) / lrx, (Y - ly) / lry) < 0.95 + (n2 - 0.5) * 0.25
    moss_paint(img, patch & floor, np.clip(1.2 - sun * 1.3, 0, 1), n3)
    for _ in range(260):
        a, r = rng.uniform(0, 2 * math.pi), math.sqrt(rng.random()) * 0.95
        x, y = int(lx + math.cos(a) * lrx * r), int(ly + math.sin(a) * lry * r)
        c = MOSS[rng.integers(0, 3)]
        for i in range(rng.integers(2, 5)):
            img[y - i, x + (i == 3)] = rgb(c)
    for _ in range(46):
        a, r = rng.uniform(0, 2 * math.pi), math.sqrt(rng.random()) * 0.9
        x, y = int(lx + math.cos(a) * lrx * r), int(ly + math.sin(a) * lry * r)
        c = (PINK, WHITE, GLOW[1], BLUE, WHITE)[rng.integers(5)]
        img[y, x] = rgb(c)
        img[y + 1, x] = rgb(MOSS[4])

    # ---- a runner of pale stone from the door to the altar
    runner = (np.abs(X - 239.5) < 20) & (Y >= 250) & (Y < FLOOR_BOT)
    rrow = (Y - 250) // 12
    rid = rrow * 7 + (X + (rrow % 2) * 10) // 20
    rt = (np.sin(rid * 91.7) * 43758.5453) % 1
    put(img, runner, STONE[2])
    put(img, runner & (rt > 0.5), STONE[1])
    put(img, runner & (((Y - 250) % 12 == 0) | ((X + (rrow % 2) * 10) % 20 == 0)), STONE[4])
    put(img, runner & (n3 > 0.8), MOSS[2])
    put(img, edge(runner) & floor, FLOOR[4])

    # ---- reflecting pools, sunk into the floor with a stone lip
    for x0, y0, x1, y1 in POOLS:
        lip = (X >= x0) & (X < x1) & (Y >= y0) & (Y < y1)
        water = (X >= x0 + 4) & (X < x1 - 4) & (Y >= y0 + 5) & (Y < y1 - 3)
        put(img, lip, STONE[2])
        put(img, lip & (Y < y0 + 3), STONE[1])
        put(img, lip & (X > x1 - 4), STONE[3])
        put(img, lip & (Y >= y1 - 3), STONE[3])
        put(img, edge(lip), INK)
        depth = (Y - y0) / (y1 - y0) + (n1 - 0.5) * 0.5
        for i, c in enumerate(("#1d5868", "#1a4b5b", "#163e4c", "#12313d")):
            put(img, water & (np.clip(depth * 4, 0, 3).astype(int) == i), c)
        put(img, water & (Y < y0 + 8), "#0d2530")              # the lip's shadow on the water
        put(img, water & (Y == y0 + 8) & ((X // 3) % 3 == 0), "#2f7a86")
        # roots and pads drifting
        for _ in range(4):
            px, py = rng.integers(x0 + 12, x1 - 12), rng.integers(y0 + 14, y1 - 8)
            r = rng.uniform(3.5, 6)
            pad = np.hypot((X - px) / r, (Y - py) / (r * 0.6)) < 1
            put(img, pad & water, MOSS[2])
            put(img, pad & water & (Y < py - r * 0.2), MOSS[1])
            put(img, edge(pad) & water & (Y > py), "#0d2530")
        # moss spilling over the lip
        spill = lip & ~water & (n2 > 0.58)
        moss_paint(img, spill, np.full((RH, RW), 0.3), n3)

    # ---- back wall: tall blocks, pilasters, roots, and the great relief at the centre
    wall = (Y >= 14) & (Y < FLOOR_TOP) & (X >= SIDE) & (X < RW - SIDE)
    cy_ = (FLOOR_TOP - Y) // 16
    bx = (X + (cy_ % 2) * 20) // 40
    bid = cy_ * 53 + bx
    bt = (np.sin(bid * 45.164) * 43758.5453) % 1
    wl = 2.5 + (bt - 0.5) * 1.2 + (n2 - 0.5) * 0.8 + (Y - 14) / 140
    for i in range(6):
        put(img, wall & (np.clip(wl, 0, 5).astype(int) == i), STONE[i])
    wmort = wall & (((FLOOR_TOP - Y) % 16 == 0) | ((X + (cy_ % 2) * 20) % 40 == 0))
    put(img, wmort, STONE[5])
    put(img, wall & ((FLOOR_TOP - Y) % 16 == 15) & ~wmort, STONE[1])
    # foot of the wall in shadow, floor meets wall
    put(img, wall & (Y >= FLOOR_TOP - 4), STONE[5])
    put(img, (Y >= FLOOR_TOP) & (Y < FLOOR_TOP + 5) & floor, "#2f3a32")
    # pilasters
    for px in (72, 160, 320, 408):
        pil = (np.abs(X - px) < 9) & (Y >= 14) & (Y < FLOOR_TOP)
        put(img, pil, STONE[2])
        put(img, pil & (X < px - 3), STONE[1])
        put(img, pil & (X > px + 4), STONE[4])
        put(img, pil & ((Y - 14) % 24 == 0), STONE[5])
        put(img, edge(pil) & wall, STONE[5])
        put(img, (np.abs(X - px) < 11) & (Y >= 14) & (Y < 20), STONE[1])
        put(img, (np.abs(X - px) < 11) & (Y >= FLOOR_TOP - 6) & (Y < FLOOR_TOP), STONE[3])
    # alcove and relief: a curled sleeping cat in a ring
    alc = (np.abs(X - 239.5) < 46) & (Y >= 20) & (Y < FLOOR_TOP - 4)
    put(img, alc, STONE[4])
    put(img, alc & (X < 200), STONE[3])
    put(img, edge(alc) & wall, INK)
    ring = np.hypot(X - 239.5, (Y - 62) * 1.0)
    put(img, alc & (ring < 36), STONE[3])
    put(img, alc & (ring < 33), STONE[2])
    put(img, alc & (ring < 33) & (X - 239.5 < -(Y - 62)), STONE[1])
    curl = np.hypot((X - 239.5) / 22, (Y - 66) / 15)
    cat_r = (curl < 1) & alc
    tail = (np.abs(np.hypot((X - 239.5) / 26, (Y - 66) / 19) - 1) < 0.07) & (Y > 58) & alc
    head = np.hypot((X - 222) / 9, (Y - 58) / 7.5) < 1
    ear1 = poly_mask(RW, RH, [(214, 54), (214, 44), (221, 51)])
    ear2 = poly_mask(RW, RH, [(223, 51), (229, 43), (230, 53)])
    relief = cat_r | tail | head | ear1 | ear2
    put(img, relief, STONE[1])
    put(img, relief & (X > 244), STONE[2])
    put(img, edge(relief) & alc, STONE[5])
    relief_glow = edge(relief) & alc & (ring < 33)
    relief_glow |= (np.abs(ring - 34.5) < 0.8) & alc
    # closed eye
    put(img, (Y == 58) & (X >= 218) & (X <= 221), STONE[5])
    # ---- ceiling edge and roots
    put(img, (Y < 14) & (X >= SIDE) & (X < RW - SIDE), VOID[1])
    put(img, (Y >= 12) & (Y < 16) & (X >= SIDE) & (X < RW - SIDE), STONE[5])
    for _ in range(16):
        x = float(rng.integers(SIDE + 6, RW - SIDE - 6))
        ln = rng.integers(20, 90)
        w = rng.integers(1, 3)
        for y in range(12, 12 + ln):
            x += math.sin(y * 0.2 + x) * 0.6
            xi = int(x)
            if y >= FLOOR_TOP:
                break
            img[y, xi:xi + w] = rgb("#5a4632")
            img[y, xi + w] = rgb("#3a2c22")
            if y % 4 == 0:
                img[y, xi - 1] = rgb(MOSS[3])
    # hanging moss curtains from the top edge
    curtain = (Y >= 14) & (Y < 14 + (8 + n1 * 26 * (n2 > 0.45))) & (X >= SIDE) & (X < RW - SIDE)
    moss_paint(img, curtain, np.clip(0.45 - (Y - 14) / 50, 0, 1), n3)

    # ---- side walls seen from above, and the front wall's top
    for x0, x1 in ((0, SIDE), (RW - SIDE, RW)):
        sw = (X >= x0) & (X < x1)
        put(img, sw, "#2c352e")
        put(img, sw & (((Y // 16) + (X // 12)) % 2 == 0), "#323c34")
        put(img, sw & ((X == x1 - 1) if x0 == 0 else (X == x0)), STONE[3])
        moss_paint(img, sw & (n1 > 0.66) & (n2 > 0.4), np.full((RH, RW), 0.05), n3)
    # a shadow strip where the side walls meet the floor
    put(img, floor & (X < SIDE + 4), "#2f3a32")
    put(img, floor & (X >= RW - SIDE - 4), "#2f3a32")

    # ---- veins: channels cut in the floor and walls, which light up
    veins = np.zeros((RH, RW), bool)

    def line(a, b, w=1):
        (x0, y0), (x1, y1) = a, b
        for s in np.linspace(0, 1, int(max(abs(x1 - x0), abs(y1 - y0)) * 2 + 2)):
            x, y = int(round(x0 + (x1 - x0) * s)), int(round(y0 + (y1 - y0) * s))
            veins[y:y + w, x:x + w] = True

    nodes = []
    for sgn in (-1, 1):
        x_run = 240 + sgn * 27
        line((x_run, FLOOR_BOT - 1), (x_run, 270))
        line((x_run, 270), (240 + sgn * 46, 251))
        line((240 + sgn * 46, 251), (240 + sgn * 46, 186))
        line((240 + sgn * 46, 186), (240 + sgn * 30, 170))
        line((240 + sgn * 30, 170), (240 + sgn * 30, FLOOR_TOP))
        line((240 + sgn * 30, FLOOR_TOP), (240 + sgn * 30, 100))
        # branches round the pools
        line((240 + sgn * 46, 236), (240 + sgn * 158, 236))
        line((240 + sgn * 158, 236), (240 + sgn * 158, 300))
        line((240 + sgn * 158, 300), (240 + sgn * 90, 300))
        line((240 + sgn * 46, 186), (240 + sgn * 148, 186))
        line((240 + sgn * 148, 186), (240 + sgn * 168, 166))
        line((240 + sgn * 168, 166), (240 + sgn * 168, FLOOR_TOP))
        # up the wall to the sconces
        line((240 + sgn * 168, FLOOR_TOP), (240 + sgn * 168, 70))
        nodes += [(x_run, 270), (240 + sgn * 46, 251), (240 + sgn * 46, 186), (240 + sgn * 158, 236), (240 + sgn * 158, 300),
                  (240 + sgn * 148, 186), (240 + sgn * 168, 166), (240 + sgn * 90, 300)]
    for x, y in nodes:
        veins[y - 1:y + 2, x - 1:x + 2] = True
    veins &= ~(np.zeros_like(veins))
    for x0, y0, x1, y1 in POOLS:
        veins[y0:y1, x0:x1] = False
    put(img, veins, "#29322b")
    put(img, np.roll(veins, 1, 0) & ~veins & floor, "#8e9a86")
    relief_lines = relief_glow
    save(img, "shrine_room")

    # ---- glow layer: veins, relief outline and sconce crystals, lit
    glow = np.zeros((RH, RW, 4))
    glow[grow(veins | relief_lines) & ~(veins | relief_lines)] = (*rgb(GLOW[2])[:3], 90)
    glow[veins | relief_lines] = rgb(GLOW[1])
    glow[(veins | relief_lines) & (n3 > 0.6)] = rgb(GLOW[0])
    save(glow, "shrine_veins")

    # ---- front: the near wall's top, over the cat, with the door gap
    front = np.zeros((RH, RW, 4))
    fw = (Y >= FLOOR_BOT) & ~((X >= DOOR_X0) & (X < DOOR_X1))
    put(front, fw, "#2c352e")
    put(front, fw & (((Y // 16) + (X // 12)) % 2 == 0), "#323c34")
    put(front, fw & (Y == FLOOR_BOT), STONE[3])
    put(front, fw & (Y == FLOOR_BOT + 1), STONE[4])
    moss_paint(front, fw & (n1 > 0.62) & (n2 > 0.45), np.full((RH, RW), 0.1), n3)
    # door jambs, with daylight spilling in
    dg = (Y >= FLOOR_BOT) & (X >= DOOR_X0) & (X < DOOR_X1)
    for i, c in enumerate(("#d9f2b4", "#b7e08f", "#86c06a")):
        put(front, dg & (Y >= RH - 10 + i * 0) & (Y >= FLOOR_BOT + 22 - i * 8) & (Y < FLOOR_BOT + 32 - i * 8), c)
    put(front, dg & (Y >= RH - 6), "#eefbd8")
    for jx in (DOOR_X0 - 1, DOOR_X1):
        put(front, (X == jx) & (Y >= FLOOR_BOT), INK)
    # vines hanging off the front wall
    for x0 in (60, 100, 150, 192, 290, 330, 380, 420):
        for y in range(FLOOR_BOT - rng.integers(4, 14), FLOOR_BOT + 2):
            front[y, x0] = rgb(MOSS[4])
            if y % 3 == 0:
                front[y, x0 + (1 if y % 6 else -1)] = rgb(MOSS[1])
    save(front, "shrine_front")


# ---------------------------------------------------------------- interior props
def make_room_props():
    # shrine_pillar.png 32x96, foot at y=92: a full column, cracked and wrapped in vines
    PW, PH = 32, 96
    Y, X = np.mgrid[0:PH, 0:PW]
    n = noise(PW, PH, 3, seed=21)
    shaft = (np.abs(X - 15.5) < 9) & (Y >= 10) & (Y < 86)
    cap = (np.abs(X - 15.5) < 13) & (Y >= 2) & (Y < 11)
    base = (np.abs(X - 15.5) < 12) & (Y >= 84) & (Y < 93)
    m = shaft | cap | base
    img = np.zeros((PH, PW, 4))
    nx = (X - 15.5) / 10
    lvl = 2.0 + nx * 2.5 + (n - 0.5) * 0.7
    for i in range(6):
        put(img, m & (np.clip(lvl, 0, 5).astype(int) == i), STONE[i])
    put(img, shaft & (X % 4 == 1) & (np.abs(nx) < 0.8), STONE[4])
    put(img, cap & (Y < 4), STONE[0])
    put(img, (cap | base) & (Y % 9 == 7), STONE[4])
    mv = (14 - Y) / 10 + (n - 0.5) * 1.2 + np.clip((Y - 70) / 20, 0, 1) * 0.9
    moss_paint(img, m & (mv > 0.4), np.clip(0.6 - nx * 0.4, 0, 1), n)
    put(img, edge(m), INK)
    for y in range(6, 88):
        x = int(round(15.5 + math.sin(y * 0.3) * 9.5))
        if math.cos(y * 0.3) > -0.1:
            img[y, x] = rgb(MOSS[4])
            if y % 3 == 0:
                img[y, x + (1 if math.sin(y) > 0 else -1)] = rgb(MOSS[1])
    save(img, "shrine_pillar")

    # shrine_altar.png 2 columns of 48x56, foot at y=52. column 1 is awake
    AW, AH = 48, 56
    sheet = np.zeros((AH, AW * 2, 4))
    Y, X = np.mgrid[0:AH, 0:AW]
    n = noise(AW, AH, 3, seed=33)
    for col in range(2):
        img = np.zeros((AH, AW, 4))
        top = (np.abs(X - 23.5) < 16) & (Y >= 28) & (Y < 34)
        stem = (np.abs(X - 23.5) < 10) & (Y >= 34) & (Y < 46)
        foot = (np.abs(X - 23.5) < 15) & (Y >= 45) & (Y < 53)
        m = top | stem | foot
        nx = (X - 23.5) / 14
        lvl = 1.8 + nx * 2.4 + (n - 0.5) * 0.6
        for i in range(6):
            put(img, m & (np.clip(lvl, 0, 5).astype(int) == i), STONE[i])
        put(img, top & (Y < 30), STONE[0])
        put(img, foot & (Y < 47), STONE[1])
        put(img, stem & (Y == 38), STONE[4] if col == 0 else GLOW[1])
        put(img, foot & (n > 0.6), MOSS[2])
        put(img, foot & (n > 0.75), MOSS[1])
        put(img, edge(m), INK)
        # the orb: dull stone asleep, a bright sun awake
        od = np.hypot(X - 23.5, Y - 19.5)
        if col == 0:
            put(img, od < 8, "#5d6b61")
            put(img, (od < 8) & (X - 23.5 + Y - 19.5 < -2), "#7d8c7f")
            put(img, (od < 3) & (X < 22) & (Y < 18), "#a9b8a6")
            put(img, edge(od < 8), INK)
        else:
            put(img, od < 11, (*rgb(GLOW[2])[:3], 90))
            put(img, od < 8, GLOW[2])
            put(img, od < 6.5, GLOW[1])
            put(img, od < 4, GLOW[0])
            put(img, (od < 2.5) & (X < 23) & (Y < 19), "#ffffff")
        # a bowl cradling the orb
        bowl = (np.abs(X - 23.5) < 11) & (Y >= 25) & (Y < 29) & ~(od < 7.5)
        put(img, bowl, STONE[2])
        put(img, bowl & (X > 26), STONE[3])
        put(img, edge(bowl) & ~m & ~(od < 8), INK)
        sheet[:, col * AW:(col + 1) * AW] = img
    save(sheet, "shrine_altar")

    # shrine_sconce.png 2 columns of 16x24: an amber crystal in an iron cup, dim and lit
    sheet = np.zeros((24, 32, 4))
    for col in range(2):
        img = np.zeros((24, 16, 4))
        Y, X = np.mgrid[0:24, 0:16]
        cup = (np.abs(X - 7.5) < 5 - (Y - 14) * 0.4) & (Y >= 14) & (Y < 20)
        put(img, cup, STONE[4])
        put(img, cup & (X < 6), STONE[3])
        put(img, (np.abs(X - 7.5) < 1.2) & (Y >= 20) & (Y < 23), STONE[5])
        crystal = poly_mask(16, 24, [(7.5, 2), (11, 9), (9.5, 15), (5.5, 15), (4, 9)])
        put(img, crystal, "#8b6a3a" if col == 0 else GLOW[2])
        put(img, crystal & (X < 7), "#a9854c" if col == 0 else GLOW[1])
        put(img, crystal & (X < 6) & (Y < 9), "#c4a56a" if col == 0 else GLOW[0])
        put(img, edge(crystal | cup), INK)
        sheet[:, col * 16:(col + 1) * 16] = img
    save(sheet, "shrine_sconce")

    # shrine_shaft.png 120x240: the sunbeam, drawn over everything with low alpha
    SW, SH = 120, 240
    Y, X = np.mgrid[0:SH, 0:SW]
    img = np.zeros((SH, SW, 4))
    # leans to the right as it falls
    cx = 34 + Y * 0.2
    half = 18 + Y * 0.12
    d = np.abs(X - cx) / half
    beam = d < 1
    a = (1 - d) ** 0.7 * 92 * np.clip(Y / 30, 0, 1)
    stripes = ((X - Y * 0.2 + 400).astype(int) // 3) % 4 == 0
    a = a * np.where(stripes, 1.25, 0.85)
    img[beam] = (*rgb("#fff1c4")[:3], 0)
    img[..., 3] = np.where(beam, a, 0)
    # bottom fades into the pool on the floor
    img[..., 3] *= np.clip((SH - Y) / 50, 0, 1)
    save(img, "shrine_shaft")


# ---------------------------------------------------------------- title card, a small hand-made font
FONT = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["111", "010", "010", "010", "010", "010", "111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "G": ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
    " ": ["000", "000", "000", "000", "000", "000", "000"],
}


def text_mask(s, scale=1):
    cols = []
    for ch in s:
        g = np.array([[c == "1" for c in r] for r in FONT[ch]])
        cols.append(g)
        cols.append(np.zeros((7, 1), bool))
    m = np.concatenate(cols[:-1], axis=1)
    return np.kron(m, np.ones((scale, scale), bool))


def make_title():
    # shrine_title.png: a banner, and below it a line for when the orb wakes
    def card(s, sub_color, w=None):
        m = text_mask(s)
        th, tw = m.shape
        W = w or tw + 40
        H = th + 12
        img = np.zeros((H, W, 4))
        Y, X = np.mgrid[0:H, 0:W]
        ox, oy = (W - tw) // 2, 6
        # a fading bar behind the words
        fade = np.clip(1 - np.abs(X - W / 2) / (W / 2), 0, 1) ** 0.6
        img[..., :3] = rgb(VOID[0])[:3]
        img[..., 3] = fade * 170 * ((Y >= 2) & (Y < H - 2))
        # thin gold rules top and bottom
        for y in (2, H - 3):
            rule = (Y == y) & (fade > 0.25)
            img[rule] = (*rgb(GLOW[3])[:3], 200)
        big = np.zeros((H, W), bool)
        big[oy:oy + th, ox:ox + tw] = m
        shadow = np.roll(big, 1, 0) & ~big
        img[shadow] = rgb(VOID[0])
        img[big] = rgb(sub_color)
        img[big & (Y < oy + 3)] = rgb(GLOW[0])
        # little diamonds at the ends
        for x in (ox - 10, ox + tw + 9):
            for dx, dy in ((0, 0), (-1, 0), (1, 0), (0, -1), (0, 1)):
                img[oy + 3 + dy, x + dx] = rgb(GLOW[1] if (dx, dy) == (0, 0) else GLOW[2])
        return img
    a = card("MOSSHEART SHRINE", GLOW[1])
    b = card("THE SHRINE WAKES", MOSS[0], a.shape[1])
    save(np.concatenate([a, b]), "shrine_title")
    print("title", a.shape[1], a.shape[0])


make_exterior(); make_ground(); make_props()
make_room(); make_room_props(); make_title()
