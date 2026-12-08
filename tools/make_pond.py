"""Paints every pond sprite into sprites/. Run: uv run --with pillow --with numpy tools/make_pond.py

The pond outline (field) and the dock corners are repeated in main.js, keep them in step.
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "sprites"
rng = np.random.default_rng(11)

W, H = 384, 248
CX, CY, RX, RY = 194, 122, 152, 90
DOCK_A, DOCK_U, DOCK_V = (22, 124), (96, 26), (12, -26)
BANK = 6  # height of the earth wall on the far shore


def rgb(h, a=255):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), a)


def field(x, y):
    """below 1 is water"""
    dx, dy = (x - CX) / RX, (y - CY) / RY
    t = np.arctan2(dy, dx)
    k = 1 + 0.07 * np.sin(2 * t + 0.6) + 0.06 * np.sin(3 * t + 1.9) + 0.03 * np.sin(5 * t + 0.4)
    return np.hypot(dx, dy) / k


def noise(w, h, cell):
    gw, gh = w // cell + 3, h // cell + 3
    g = rng.random((gh, gw))
    y, x = np.mgrid[0:h, 0:w] / cell
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    top = g[y0, x0] * (1 - fx) + g[y0, x0 + 1] * fx
    bot = g[y0 + 1, x0] * (1 - fx) + g[y0 + 1, x0 + 1] * fx
    return top * (1 - fy) + bot * fy


def mix(a, b, t):
    return tuple(int(round(p * (1 - t) + q * t)) for p, q in zip(a[:3], b[:3])) + (255,)


def save(arr, name):
    Image.fromarray(arr.astype(np.uint8), "RGBA").save(OUT / f"{name}.png", optimize=True)


yy, xx = np.mgrid[0:H, 0:W]
F = field(xx, yy)
F_UP = field(xx, yy - BANK)
IN = F < 1
BANKMASK = IN & (F_UP >= 1)
WATER = IN & ~BANKMASK
n1, n2 = noise(W, H, 22), noise(W, H, 9)


def dock_uv(x, y):
    (ax, ay), (ux, uy), (vx, vy) = DOCK_A, DOCK_U, DOCK_V
    det = ux * vy - uy * vx
    px, py = x - ax, y - ay
    return (px * vy - py * vx) / det, (ux * py - uy * px) / det


# ---------------------------------------------------------------- still water
DEPTHS = [rgb(c) for c in ("#a5e6d3", "#79d3cf", "#50b8c8", "#3798b8", "#2a7aa3", "#22628d")]
STEPS = [0.07, 0.16, 0.29, 0.46, 0.64]


ROCKS = np.zeros((H, W), bool)


def make_base():
    img = np.zeros((H, W, 4))
    depth = (1 - F) + (n1 - 0.5) * 0.22 + (n2 - 0.5) * 0.08
    depth[F_UP > 0.93] += 0.12            # the far bank shades the water under it
    u, v = dock_uv(xx - 3, yy - 11)
    depth[(u > 0.02) & (u < 1) & (v > 0) & (v < 1)] += 0.27
    band = np.digitize(depth, STEPS)
    for i, c in enumerate(DEPTHS):
        img[WATER & (band == i)] = c

    # stones on the bottom
    spots = []
    while len(spots) < 46:
        x, y = rng.integers(20, W - 20), rng.integers(20, H - 20)
        if 0.5 < F[y, x] < 0.93 and F_UP[y, x] < 0.9 and all(math.hypot(x - a, (y - b) * 1.5) > 13 for a, b in spots):
            spots.append((x, y))
    for sx, sy in spots:
        r = rng.uniform(3.5, 10)
        q, p = rng.uniform(0.45, 0.6), rng.uniform(0, 6)
        dx, dy = xx - sx, yy - sy
        a = np.arctan2(dy, dx)
        shape = np.hypot(dx / r, dy / (r * q)) / (1 + 0.1 * np.sin(3 * a + p))
        low = np.hypot(dx / r, (dy - 2) / (r * q)) / (1 + 0.1 * np.sin(3 * a + p))
        top = np.hypot((dx + 1) / r, (dy + 1.2) / (r * q))
        for m, c, t in ((low < 1, "#17506f", 0.4), (shape < 1, "#7fa69a", 0.5), ((shape < 1) & (top < 0.72), "#b5d3b4", 0.5)):
            for y, x in np.argwhere(m & WATER):
                img[y, x] = mix(DEPTHS[min(band[y, x], 4)], rgb(c), t)

    # roots trailing in from under the pads
    for (x, y, a) in ((262, 76, 2.6), (276, 88, 2.9), (272, 70, 1.9), (228, 178, -1.2), (242, 180, -0.5),
                      (216, 182, -2.3), (300, 150, 3.0), (306, 162, 2.5), (120, 62, 0.8), (128, 70, 0.1)):
        bend = rng.uniform(-0.05, 0.05)
        for step in range(rng.integers(30, 55)):
            x, y, a = x + math.cos(a), y + math.sin(a) * 0.6, a + bend + rng.normal(0, 0.16)
            xi, yi = int(x), int(y)
            if 0 <= xi < W and 0 <= yi < H and WATER[yi, xi]:
                img[yi, xi] = mix(img[yi, xi], rgb("#8c4a50"), 0.5)

    # earth wall on the far side
    for y, x in np.argwhere(BANKMASK):
        d = 0
        while d < BANK and field(x, y - d - 1) < 1:
            d += 1
        c = "#5b7d3c" if d == 0 else "#a57b4d" if d < 3 else "#7d5837" if d < 5 else "#4c4436"
        if 1 <= d < 4 and n2[y, x] > 0.62:
            c = "#c39a68"
        img[y, x] = rgb(c)

    # grass lip: shaded turf all around, ragged
    rim = (F >= 1) & (F < 1.035 + n2 * 0.045)
    img[rim] = rgb("#7db043")
    img[(F >= 1) & (F < 1.012 + n2 * 0.02)] = rgb("#5f9440")
    save(img, "pond_base")

    # the rest goes over the moving water: blades that lean over the shore
    img = np.zeros((H, W, 4))
    for _ in range(330):
        t = rng.uniform(0, 2 * math.pi)
        k = 1 + 0.07 * math.sin(2 * t + 0.6) + 0.06 * math.sin(3 * t + 1.9) + 0.03 * math.sin(5 * t + 0.4)
        s = rng.uniform(0.995, 1.045)
        x, y = int(CX + math.cos(t) * RX * k * s), int(CY + math.sin(t) * RY * k * s)
        c = rgb(("#4c8a45", "#68a44c", "#86b84a", "#b3d95a")[rng.integers(4)])
        for i in range(rng.integers(2, 5)):
            if 0 <= y - i < H and 0 <= x < W:
                img[y - i, x] = c

    # rocks and pebbles sitting on the shore
    for t, r in ((-2.25, 8), (-2.13, 5), (-2.36, 4), (-0.72, 9), (-0.83, 6), (-0.6, 5), (-1.75, 5), (0.15, 7), (0.25, 5),
                 (1.0, 8), (1.1, 5), (0.9, 4), (2.2, 9), (2.33, 6), (2.08, 5), (1.62, 4)):
        k = float(1 + 0.07 * math.sin(2 * t + 0.6) + 0.06 * math.sin(3 * t + 1.9) + 0.03 * math.sin(5 * t + 0.4))
        sx, sy = CX + math.cos(t) * RX * k * 1.02, CY + math.sin(t) * RY * k * 1.02 + (2 if math.sin(t) < 0 else 0)
        rock(img, sx, sy, r, rng.uniform(0, 6))
    # foam where the rocks stand in the water
    solid = img[..., 3] == 255
    q = np.pad(solid & ROCKS, 1)
    beside = q[:-2, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]
    img[beside & ~solid & WATER] = rgb("#f1fffb", 235)
    save(img, "pond_shore")


def rock(img, sx, sy, r, p):
    h, w = img.shape[:2]
    Y, X = np.mgrid[0:h, 0:w]
    dx, dy = X - sx, Y - sy
    d = np.hypot(dx / r, dy / (r * 0.72)) / (1 + 0.09 * np.sin(3 * np.arctan2(dy, dx) + p))
    edge = 1 + 1.15 / r
    sh = np.hypot((dx - 1) / (r + 1.5), (dy - r * 0.6) / (r * 0.35))
    m = (sh < 1) & (d >= edge)
    img[m & (img[..., 3] < 255)] = rgb("#2d4a3a", 120)
    ROCKS[d < edge] = True
    img[d < edge] = rgb("#54493f")
    img[d < 1] = rgb("#8d8273")
    img[(d < 1) & (dy < r * 0.28 + np.sin(dx * 0.9 + p))] = rgb("#bcae97")
    img[(d < 0.84) & (dy < -r * 0.12 + np.sin(dx * 0.7 + p)) & (dx < r * 0.45)] = rgb("#e3d6ba")
    img[(d < 0.9) & (dy > r * 0.3) & (np.sin(dx * 1.9 + p) > 0.75)] = rgb("#6f9a4a")


# ---------------------------------------------------------------- moving light on the water
FRAMES, COLS = 16, 4


def make_shimmer():
    pts = []
    for gy in range(-1, H // 19 + 2):
        for gx in range(-1, W // 30 + 2):
            pts.append((gx * 30 + rng.uniform(2, 28) + (gy % 2) * 15, gy * 19 + rng.uniform(2, 17), rng.uniform(0, 6.28), rng.choice([-1, 1])))
    pts = np.array(pts)
    sheet = np.zeros((H * (FRAMES // COLS), W * COLS, 4))
    patch = noise(W, H, 34)
    ang = np.arctan2((yy - CY) / RY, (xx - CX) / RX)
    sparks = []
    while len(sparks) < 22:
        x, y = rng.integers(0, W), rng.integers(0, H)
        if WATER[y, x] and 0.25 < F[y, x] < 0.9 and F_UP[y, x] < 0.95:
            sparks.append((x, y, rng.integers(FRAMES)))
    for f in range(FRAMES):
        ph = 2 * math.pi * f / FRAMES
        px = pts[:, 0] + np.cos(pts[:, 2] + ph * pts[:, 3]) * 3.2
        py = pts[:, 1] + np.sin(pts[:, 2] + ph * pts[:, 3]) * 2.2
        wx = xx + np.sin(yy * 0.16 + ph) * 1.5
        d = np.hypot(wx[..., None] - px, (yy[..., None] - py) * 1.55)
        d.partition(1, axis=2)
        gap = d[..., 1] - d[..., 0]
        light = WATER & (gap < 0.5 + patch * 2.1)
        img = np.zeros((H, W, 4))
        for lo, hi, c, a in ((0.82, 9, "#effff5", 170), (0.6, 0.82, "#b8f1ea", 120), (0, 0.6, "#6fc3da", 80)):
            img[light & (F >= lo) & (F < hi) & (patch > (0.18 if lo > 0.5 else 0.36))] = rgb(c, a)
        # foam: a broken white line that breathes in and out
        e = 0.011 + 0.007 * np.sin(ang * 19 + ph) + 0.005 * np.sin(ang * 43 - 2 * ph)
        near = WATER & ((field(xx, yy - BANK) > 1 - e * 1.1) | (F > 1 - e))
        img[near] = rgb("#f1fffb", 235)
        second = WATER & (np.abs(np.maximum(F, F_UP) - (0.955 + 0.012 * math.sin(ph))) < 0.006) & (np.sin(ang * 13 + 1.4 * np.sin(ph)) > 0.1)
        img[second] = rgb("#dffaf2", 130)
        for x, y, start in sparks:
            age = (f - start) % FRAMES
            if age < 5:
                size = (0, 1, 2, 1, 0)[age]
                for o in range(-size, size + 1):
                    for X, Y in ((x + o, y), (x, y + o)):
                        if 0 <= Y < H and 0 <= X < W and WATER[Y, X]:
                            img[Y, X] = rgb("#ffffff", 240 if o == 0 else 170)
        r, c = divmod(f, COLS)
        sheet[r * H:(r + 1) * H, c * W:(c + 1) * W] = img
    save(sheet, "pond_shimmer")


# ---------------------------------------------------------------- dock
def make_dock():
    w, h = 136, 70
    ox, oy = DOCK_A[0] - 4, DOCK_A[1] + DOCK_V[1] - 4  # the sprite's top left in pond space: (18, 94)
    img = np.zeros((h, w, 4))
    planks = 11
    tones = [("#b99a72", "#a28460"), ("#c4a67c", "#ab8d67"), ("#ad8e69", "#967a59"), ("#cbb084", "#b2956e")]
    info = [(tones[rng.integers(4)], rng.uniform(-0.05, 0.03), rng.uniform(-0.03, 0.05), rng.uniform(0, 9)) for _ in range(planks)]

    def at(x, y):
        u, v = dock_uv(x + ox, y + oy)
        i = int(u * planks // 1)
        if not 0 <= i < planks:
            return None
        _, lo, hi, _ = info[i]
        return (u, v, i) if lo <= v <= 1 + hi else None

    for y in range(h):
        for x in range(w):
            hit = at(x, y)
            if hit:
                u, v, i = hit
                (lit, dim), lo, hi, p = info[i]
                fr = u * planks - i
                c = rgb(lit if fr < 0.62 else dim)
                if math.sin(v * 9 + p + fr * 6) > 0.86:
                    c = mix(c, rgb("#7c5f43"), 0.38)          # grain
                if math.sin(u * 7.3 + 1) + math.sin(v * 5 + u * 11) > 0.75:
                    c = mix(c, rgb("#ffe0a0"), 0.5)           # sun through leaves
                if fr < 0.13:
                    c = rgb("#5d432f")
                elif fr < 0.24:
                    c = mix(c, rgb("#fff0cc"), 0.35)
                if not at(x, y - 1):
                    c = mix(c, rgb("#fff0cc"), 0.35)
                img[y, x] = c
            else:
                # front edge thickness, under the nearest plank pixel above
                for d in range(1, 8):
                    if at(x, y - d):
                        img[y, x] = rgb("#8a6847" if d <= 3 else "#664a34" if d <= 5 else "#433321")
                        break
    # outline the other sides
    a = img[..., 3] > 0
    pad = np.pad(a, 1)
    ring = ~a & (pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:])
    img[ring] = rgb("#433321")
    save(img, "pond_dock")

    # post: 9x24, waterline at the bottom
    img = np.zeros((24, 11, 4))
    for y in range(21):
        for x in range(2, 9):
            if y == 0 and x in (2, 8):
                continue
            c = ("#433321", "#b39674", "#9a7d5e", "#8b6f53", "#785e46", "#654d3a", "#433321")[x - 2]
            if y < 3:
                c = "#433321" if y == 0 or x in (2, 8) else "#dcc49a"
            elif y > 15:
                c = {"#b39674": "#6f7a78", "#9a7d5e": "#5f6d6e"}.get(c, "#465a60" if c != "#433321" else c)
            elif (x * 7 + y * 3) % 11 == 0:
                c = "#5a432f"
            img[y, x] = rgb(c)
    for x, y in [(0, 21), (1, 20), (1, 22), (9, 20), (10, 21), (9, 22)] + [(x, 22) for x in range(2, 9)] + [(x, 21) for x in (2, 8)]:
        img[y, x] = rgb("#effffa", 230)
    save(img, "pond_post")


# ---------------------------------------------------------------- lily pads: 5 columns of 28x22
def make_pads():
    img = np.zeros((22, 28 * 5, 4))
    specs = [(5, 0, 0), (8, 1, 0), (11, 2, 0), (8, 3, 1), (11, 5, 1)]
    for i, (r, p, flower) in enumerate(specs):
        for y in range(22):
            for x in range(28):
                dx, dy = x - 13.5, y - 11.5
                d = math.hypot(dx / r, dy / (r * 0.6))
                a = math.atan2(dy / 0.6, dx)
                notch = abs((a - (p * 1.3 - 0.7) + math.pi) % (2 * math.pi) - math.pi)
                if d < 1 and not (notch < 0.3 and d > 0.15):
                    c = "#4ca653"
                    vein = abs((a * 7 / (2 * math.pi) + p) % 1 - 0.5) < 0.07
                    if dx * 0.5 + dy < -r * 0.12:
                        c = "#6cc85b"
                    if dx * 0.5 + dy < -r * 0.42:
                        c = "#93dc68"
                    if vein and 0.2 < d < 0.85:
                        c = "#3b8f50"
                    if d > 1 - 1.4 / r:
                        c = "#2f7d4c" if dy > 0 else "#56b054"
                    img[y, i * 28 + x] = rgb(c)
                elif math.hypot((x - 14.5) / r, (y - 13.5) / (r * 0.6)) < 1:
                    img[y, i * 28 + x] = rgb("#123f63", 130)
        if flower:
            fx, fy = i * 28 + 11, 8
            art = ["...w...", ".w.W.w.", ".WwWwW.", "wWWyWWw", ".pWyWp.", "..ppp.."]
            pal = {"w": "#ffffff", "W": "#fff1f5", "y": "#ffd25e", "p": "#f0b6cb"}
            for j, row in enumerate(art):
                for k, ch in enumerate(row):
                    if ch != ".":
                        img[fy + j - 2, fx + k] = rgb(pal[ch])
    save(img, "lily_pads")


# ---------------------------------------------------------------- reeds: 2 columns of 40x44
def make_reeds():
    img = np.zeros((44, 80, 4))
    for col in range(2):
        for i in range(27):
            bx = 20 + rng.normal(0, 5.6)
            length = rng.uniform(14, 34) * (1 - abs(bx - 20) / 34)
            lean = (bx - 20) * 0.35 + rng.normal(0, 1.5)
            base = 41 - abs(rng.normal(0, 1.2))
            c = ("#2f6f4c", "#3f8a4c", "#57a64e", "#86c455")[min(3, i // 7)]
            tip = None
            for s in np.linspace(0, 1, 70):
                x, y = int(round(bx + lean * s * s)), int(round(base - length * s))
                if 0 <= x < 40 and 0 <= y < 44:
                    img[y, col * 40 + x] = rgb(c)
                    tip = (x, y)
            if tip and i % 3 == 0 and 2 <= tip[0] <= 36 and tip[1] > 2:
                x, y = tip
                X = col * 40 + x
                if col == 0 or i % 2:
                    for a, b, q in ((0, 0, "#4d86f0"), (1, 0, "#6ea3ff"), (0, -1, "#8fbcff"), (1, -1, "#4d86f0"), (-1, 0, "#3a66cc"), (0, 1, "#3a66cc")):
                        img[y + b, X + a] = rgb(q)
                else:  # cattail
                    for j in range(7):
                        img[y + j, X] = rgb("#8a5a35")
                        img[y + j, X + 1] = rgb("#5f3d27")
    save(img, "reeds")


# ---------------------------------------------------------------- koi: 16 headings x (4 tail frames x 5 coats), 28x28 cells
def make_koi():
    S = 28
    img = np.zeros((S * 20, S * 16, 4))
    coats = [  # body, patch, edge
        ("#f4f1e8", "#e2493f", "#b9c4cc"), ("#f0a63a", "#ffd15c", "#b8702a"),
        ("#f4f1e8", "#f08a3c", "#b9c4cc"), ("#e2543f", "#f7efe2", "#98303a")]
    for coat in range(5):
        patches = [(rng.uniform(-6, 6), rng.uniform(-2, 2), rng.uniform(2.0, 3.0)) for _ in range(4)]
        for fr in range(4):
            for hd in range(16):
                a = hd * math.pi / 8
                for y in range(S):
                    for x in range(S):
                        dx, dy = x - 13.5, (y - 13.5) / 0.82
                        s = dx * math.cos(a) + dy * math.sin(a)       # nose at +10, tail at -11
                        t = -dx * math.sin(a) + dy * math.cos(a)
                        back = max(0, (6 - s) / 17)
                        t -= math.sin(fr * math.pi / 2 - s * 0.32) * 2.4 * back ** 1.6
                        if -6 <= s <= 10:
                            half = 3.5 * math.sqrt(max(0, 1 - ((s - 3) / (7.4 if s > 3 else 10.5)) ** 2))
                        elif -11.5 <= s < -6:
                            half = 1.0 + (-6 - s) * 0.5
                        else:
                            half = 0
                        fin = 1.5 < s < 5 and half <= abs(t) < half + 2.1 - (5 - s) * 0.1 + (0.6 if fr % 2 else 0)
                        cell = None
                        if abs(t) < half:
                            if coat == 4:
                                cell = rgb("#0b3454", 110)
                            else:
                                body, patch, edge = coats[coat]
                                c = body
                                if any(math.hypot(s - p, t - q) < r for p, q, r in patches):
                                    c = patch
                                if s < -6:
                                    c = edge if int(s) % 2 else body
                                elif t * math.cos(a) > half - 1.1 and half > 2:
                                    c = edge
                                if 6 < s < 7.4 and abs(abs(t) - 1.9) < 0.6:
                                    c = "#2b2a35"
                                cell = rgb(c)
                        elif fin and coat < 4:
                            cell = rgb(coats[coat][2])
                        if cell:
                            img[(coat * 4 + fr) * S + y, hd * S + x] = cell
    save(img, "koi")


# ---------------------------------------------------------------- cat in a swim tube
# 48x48 cells. columns N S E W NE NW SE SW, rows: paddle A, paddle B, then both with eyes closed
INK = rgb("#433321")
TUBE_X, TUBE_Y, TUBE_R, TUBE_r = 23.5, 31.5, 11.2, 2.2  # centre, ring radius, thickness


def cat_head(kind, closed):
    name, box = {"S": ("cat_sit", (9, 1, 24, 12)), "E": ("cat_walk_E", (18, 3, 32, 15)), "N": ("cat_walk_N", (40, 1, 55, 11))}[kind]
    x0, y0, x1, y1 = box
    dy = 32 if closed and kind != "N" else 0
    a = np.array(Image.open(OUT / f"{name}.png").convert("RGBA"))[y0 + dy:y1 + dy, x0:x1].astype(float)
    a[a[..., 3] < 200] = 0
    return a


def stroke(img, path):
    """a striped 2px tail with an outline"""
    for x, y in path:
        img[y - 1:y + 3, x:x + 2] = INK
        img[y:y + 2, x - 1:x + 3] = INK
    for x, y in path:
        img[y:y + 2, x:x + 2] = rgb("#eda860")
    for x, y in path[2::4]:
        img[y, x:x + 2] = rgb("#c28548")


def make_tube():
    """a real torus seen from above at 30 degrees, cut down to flat tones. returns (far half, near half)"""
    ss = 4
    light = np.array([-0.4, 0.3, 0.87])
    blue, white = ("#a9cbfb", "#7fa8ee", "#5679c9"), ("#ffffff", "#eef2fc", "#b9c5e4")
    halves = []
    for near in (False, True):
        label = -np.ones((48 * ss, 48 * ss), int)
        depth = np.full((48 * ss, 48 * ss), -1e9)
        for th in np.linspace(0, math.pi, 700) + (0 if near else math.pi):
            for ph in np.linspace(0, 2 * math.pi, 180):
                n = np.array((math.cos(ph) * math.cos(th), math.cos(ph) * math.sin(th), math.sin(ph)))
                X, Y, Z = (TUBE_R * math.cos(th), TUBE_R * math.sin(th), 0) + n * TUBE_r
                x, y, d = int((TUBE_X + 0.5 + X) * ss), int((TUBE_Y + 0.5 + Y * 0.5 - Z * 0.87) * ss), Y * 0.87 + Z * 0.5
                if d > depth[y, x]:
                    depth[y, x] = d
                    lit = n @ light
                    label[y, x] = (int(th / (2 * math.pi) * 12 + 0.5) % 2) * 3 + (0 if lit > 0.72 else 1 if lit > -0.05 else 2)
        img = np.zeros((48, 48, 4))
        for y in range(48):
            for x in range(48):
                cell = label[y * ss:(y + 1) * ss, x * ss:(x + 1) * ss].ravel()
                cell = cell[cell >= 0]
                if len(cell) >= ss * ss / 2:
                    v = np.bincount(cell).argmax()
                    img[y, x] = rgb((white + blue)[v])
        halves.append(img)
    tones = halves[1][..., 3] > 0
    whole = (halves[0][..., 3] > 0) | (halves[1][..., 3] > 0)
    for img in halves:  # outline on the outside, so no tone is lost
        m = img[..., 3] > 0
        q = np.pad(m, 1)
        Y, X = np.mgrid[0:48, 0:48]
        hole = np.hypot((X - TUBE_X) / TUBE_R, (Y - TUBE_Y) / (TUBE_R / 2)) < 1
        edge = ~m & ~whole & ~hole & (q[:-2, 1:-1] | q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:])
        img[edge] = INK
    # the top edge of the near half, where it crosses the cat
    for x in range(14, 34):
        ys = np.where(tones[:, x])[0]
        if len(ys):
            halves[1][ys[0] - 1, x] = INK
    # dark water inside the ring
    halves[0][hole & (halves[0][..., 3] == 0)] = rgb("#1d4c70", 200)
    return halves


def floaty(direction, paddle, closed, tube):
    """the cat sits low and round: chin by the rim, front paws hooked over it"""
    flip = direction in ("W", "SW")
    kind = "E" if direction in ("E", "W", "SE", "SW") else direction[0]
    img = np.zeros((48, 48, 4))
    Y, X = np.mgrid[0:48, 0:48]
    fur, dark, cream = rgb("#eda860"), rgb("#c28548"), rgb("#f8dc9b")

    def over(src):
        img[src[..., 3] > 0] = src[src[..., 3] > 0]

    over(tube[0])
    if kind == "E":
        s = paddle
        stroke(img, [(16, 29), (15, 28), (14, 27), (13, 26), (13, 25), (12, 24), (12 - s, 23), (12 - s, 22), (12 - s, 21), (13 - s, 20)])

    # a round body filling the ring
    if kind == "E":
        tops = np.interp(X[0], [15, 16, 18, 21, 25, 29, 31], [32, 28.5, 26.6, 25.4, 25, 26, 31], left=99, right=99)
        body = (Y >= tops) & (Y < 36)
    else:
        body = (np.abs(X - 23.5) < 8.6 * np.sqrt(np.clip(1 - ((33 - Y) / 10) ** 2, 0, 1))) & (Y < 36)
    q = np.pad(body, 1)
    img[~body & (q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]) & (Y < 34)] = INK
    img[body] = fur
    rim = np.roll(body, -1, 1) & body  # a pixel of shade down the right side
    img[body & ~rim] = dark
    if kind == "E":
        for x, y, n in ((18, 27, 3), (21, 26, 4), (24, 25, 3)):
            img[y:y + n, x] = dark
        img[body & (X > 26) & (Y > 29)] = cream
    elif kind == "S":
        img[body & (np.hypot((X - 23.5) / 4, (Y - 31) / 5) < 1)] = cream
    else:
        for y, w in ((27, 3), (29, 5), (31, 4)):
            img[y, 24 - w:24 + w] = dark

    img[35:] = np.where(tube[0][35:, :, 3:] > 0, tube[0][35:], 0)
    over(tube[1])

    # head, with a shadow under the chin
    head = cat_head(kind, closed)
    hh, hw = head.shape[:2]
    left, bottom = {"S": (17, 30), "E": (20, 30), "N": (16, 27)}[kind]
    if kind == "S":
        img[bottom, 21:27] = rgb("#9e6132")
    elif kind == "E":
        img[bottom, 24:29] = rgb("#9e6132")
    # whiskers would clump against the fur
    if kind != "E":
        head[:, 0] = head[:, 13 if kind == "S" else 14:] = 0
    sub = img[bottom - hh:bottom, left:left + hw]
    sub[head[..., 3] > 0] = head[head[..., 3] > 0]

    # front legs come down over the rim, no outline on top so they grow out of the chest
    def paw(x, y):
        img[y:y + 4, x:x + 4] = INK
        img[y + 4, x + 1:x + 3] = INK
        img[y:y + 4, x + 1:x + 3] = fur
        img[y + 2:y + 4, x + 1:x + 3] = cream

    if kind == "S":
        paw(17, 31 + paddle)
        paw(27, 32 - paddle)
    elif kind == "E":
        paw(29, 31 + paddle)
        paw(24, 32 - paddle)
    else:
        s = paddle
        stroke(img, [(25, 33), (27, 34), (28, 34), (30, 33), (31, 33), (32, 32), (33, 31), (34, 30), (34 + s, 29), (34 + s, 28)])
    return img[:, ::-1] if flip else img


def make_floaty():
    dirs = ["N", "S", "E", "W", "NE", "NW", "SE", "SW"]
    tube = make_tube()
    sheet = np.zeros((48 * 4, 48 * 8, 4))
    for r in range(4):
        for c, d in enumerate(dirs):
            sheet[r * 48:r * 48 + 48, c * 48:c * 48 + 48] = floaty(d, r % 2, r > 1, tube)
    save(sheet, "cat_float")
    # hind legs seen through the water, 2 kicks of 24x16
    img = np.zeros((16, 48, 4))
    for f in range(2):
        for x0, ln, lean in ((5, 7 + 3 * f, -1), (14, 10 - 3 * f, 1)):
            for y in range(ln):
                x = f * 24 + x0 + (lean if y > ln - 4 else 0)
                w0, w1 = (1, 4) if y == ln - 1 else (0, 5)
                img[y, x + w0:x + w1] = rgb("#f2d9a8" if y > ln - 4 else "#d9a873", 120 - y * 6)
    save(img, "cat_float_legs")


# ---------------------------------------------------------------- splash crown: 8 frames of 64x56, waterline at y=44
def make_splash():
    N, k = 8, 9
    img = np.zeros((56, 64 * N, 4))
    jag = rng.uniform(0.45, 1, k)
    heights = [7, 14, 19, 19, 15, 9, 4, 2]
    radii = [8, 10, 13, 16, 18, 20, 22, 24]
    Y, X = np.mgrid[0:56, 0:64]
    for f in range(N):
        cell = img[:, f * 64:f * 64 + 64]
        h, r = heights[f], radii[f]
        ring = np.hypot((X - 31.5) / r, (Y - 43) / (r * 0.45))
        for front in (False, True):
            lobes = []
            for x in range(64):
                q = (x - 31.5) / (r * 1.06)
                if abs(q) >= 1:
                    continue
                th = math.acos(q) * (1 if front else -1)
                tt = (th % (2 * math.pi)) / (2 * math.pi) * k
                lobe = jag[int(tt) % k] * (0.25 + 0.75 * math.sin((tt % 1) * math.pi) ** 0.8)
                base = 43 + math.sin(th) * r * 0.45
                top = base - h * lobe * (0.6 if front else 1)
                lobes.append((x, top, base, lobe))
            for x, top, base, lobe in lobes:
                for y in range(round(top), round(base) + 1):
                    up = (base - y) / max(1, base - top)
                    # the sheet thins out from the bottom as it falls
                    if f >= 4 and math.sin(x * 0.8 + y * 0.5) * 0.5 + 0.5 < (f - 3.4) * 0.3 - up * 0.25:
                        continue
                    c = ("#a9e7ee", 235) if front else ("#68c1d8", 215)
                    if up > 0.55:
                        c = ("#d3f7f5", 240) if front else ("#98dde8", 225)
                    if y <= round(top) + 1:
                        c = ("#ffffff", 250)
                    cell[y, x] = rgb(*c)
        if f >= 2:  # foam left on the water
            foam = (np.abs(ring - 1) < (0.1 if f < 6 else 0.06)) & (np.sin(np.arctan2(Y - 43, X - 31.5) * 7 + f) > -0.75 + f * 0.12)
            cell[foam] = rgb("#f4fffd", 235 if f < 6 else 170)
        for i in range(k):  # beads thrown off the rim
            a = (i + 0.5) / k * 2 * math.pi
            x = int(31.5 + math.cos(a) * (6 + f * 3.1))
            y = int(43 + math.sin(a) * (3 + f * 1.4) - (f * 10.5 - f * f * 1.45) * jag[i])
            if 1 <= f <= 6 and 1 <= y < 52:
                cell[y:y + 2, x:x + 2] = rgb("#ffffff")
                cell[y + 1, x + 1] = rgb("#a9e7ee")
    save(img, "splash")


make_base(); make_shimmer(); make_dock(); make_pads(); make_reeds(); make_koi(); make_floaty(); make_splash()
