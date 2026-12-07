"""Ethan as sticks: a strip of frames from tools/pose_dump_ethan.mjs, each seen from the side, the front and above.

    node tools/pose_dump_ethan.mjs "0.5:speed=0.8 4:stop" --every=0.1 --out=debug/ethan/anim/walk.json
    python -I tools/stick_ethan.py debug/ethan/anim/walk.json debug/ethan/anim/walk.png [px_per_metre=120] [from=0] [count=all] [step=1]

Rows: from his left side (he faces right), from in front (his left is on the right), from above (he faces up the
picture; this row keeps the world's orientation, so a turn shows as a turn; the other two turn with him).
Limbs are coloured by pair, front to back: arms red, second arms yellow, second legs green, legs blue; his left side
is the brighter of each. A hand or foot that is down is a filled dot, one in the air a ring. The pack is purple,
the spine white, the head a circle with a line where the face points. The grey line is the floor.
"""
import sys, json, math
from PIL import Image, ImageDraw

src, out = sys.argv[1:3]
S = float(sys.argv[3]) if len(sys.argv) > 3 else 120.0
first = int(sys.argv[4]) if len(sys.argv) > 4 else 0
count = int(sys.argv[5]) if len(sys.argv) > 5 else 0
step = int(sys.argv[6]) if len(sys.argv) > 6 else 1
D = json.load(open(src))
names, frames = D["names"], D["frames"][first::step]
if count:
    frames = frames[:count]
ix = {n: i for i, n in enumerate(names)}

PAIR = {"upperArm": 0, "foreArm": 0, "foreTwist": 0, "hand": 0, "clavicle": 0, "upperArm2": 1, "foreArm2": 1, "hand2": 1,
        "thigh2": 2, "shin2": 2, "foot2": 2, "thigh": 3, "shin": 3, "foot": 3, "toe": 3}
COL = [((255, 90, 70), (170, 50, 40)), ((255, 215, 60), (170, 135, 30)), ((90, 230, 110), (45, 140, 60)), ((90, 170, 255), (45, 95, 175))]


def colour(name):
    if name in ("hips", "spine", "chest", "upperChest", "neck"):
        return (235, 235, 235), 3
    if name == "head":
        return (235, 235, 235), 2
    if name == "pack":
        return (190, 110, 255), 5
    side = 0 if name.endswith("L") else 1
    return COL[PAIR.get(name[:-1], 0)][side], 2


HX, HZ, HY = 1.15, 1.2, 1.0          # half widths shown across and along him, and the height shown
CW = int(2 * HZ * S)
ROWS = [("side", int((HY + 0.08) * S)), ("front", int((HY + 0.08) * S)), ("top", int(2 * HZ * S))]
LABEL = 16
W = CW * len(frames) + 4 * (len(frames) - 1)
H = sum(h for _, h in ROWS) + LABEL + 4 * len(ROWS)
im = Image.new("RGB", (W, H), (28, 28, 32))
dr = ImageDraw.Draw(im)


def local(p, root):
    """world point -> his own frame (root at the origin, facing +z)"""
    x, y, z = p[0] - root[0], p[1] - root[1], p[2] - root[2]
    c, s = math.cos(-root[3]), math.sin(-root[3])
    return (x * c + z * s, y, -x * s + z * c)


for k, fr in enumerate(frames):
    root = fr["root"]
    x0 = k * (CW + 4)
    dr.text((x0 + 4, 2), f"{fr['time']:.2f}s  v={fr.get('speed', 0):.2f}" + (f"  rear {fr['rear']:.1f}" if fr.get("rear", 0) > 0.02 else "") + (f"  {fr['lunging']}" if fr.get("lunging") else ""), fill=(200, 200, 200))
    y0 = LABEL
    for view, h in ROWS:
        dr.rectangle([x0, y0, x0 + CW - 1, y0 + h - 1], fill=(40, 40, 46))
        if view == "side":        # looking at his left side: +z (ahead) to the right
            def pr(p, x0=x0, y0=y0, h=h):
                q = local(p, root); return (x0 + CW / 2 + q[2] * S, y0 + h - 0.06 * S - q[1] * S, q[0])
            depth = 1
        elif view == "front":     # looking at his face: his left (+x) on the right of the picture
            def pr(p, x0=x0, y0=y0, h=h):
                q = local(p, root); return (x0 + CW / 2 + q[0] * S, y0 + h - 0.06 * S - q[1] * S, q[2])
            depth = 1
        else:                     # from above, in the world's orientation, centred on him: +z up the picture, +x to the right
            def pr(p, x0=x0, y0=y0, h=h):
                return (x0 + CW / 2 + (p[0] - root[0]) * S, y0 + h / 2 - (p[2] - root[2]) * S, p[1])
            depth = 1
        if view != "top":
            fy = y0 + h - 0.06 * S
            dr.line([x0, fy, x0 + CW - 1, fy], fill=(110, 110, 110), width=1)
        else:      # a half-metre grid fixed to the world, so that travel shows
            g = 0.5
            for i in range(-4, 5):
                gx = (math.floor(root[0] / g) + i) * g; gz = (math.floor(root[2] / g) + i) * g
                px = x0 + CW / 2 + (gx - root[0]) * S; pz = y0 + h / 2 - (gz - root[2]) * S
                if x0 <= px < x0 + CW:
                    dr.line([px, y0, px, y0 + h - 1], fill=(52, 52, 60))
                if y0 <= pz < y0 + h:
                    dr.line([x0, pz, x0 + CW - 1, pz], fill=(52, 52, 60))
        # bones, the far ones first
        segs = []
        for i, n in enumerate(names):
            if n.startswith("foreTwist"):
                continue
            a, b = pr(fr["bones"][i][0]), pr(fr["bones"][i][1])
            col, wd = colour(n)
            segs.append(((a[2] + b[2]) / 2, a, b, col, wd, n))
        segs.sort(key=lambda s: s[0])
        for _, a, b, col, wd, n in segs:
            if n == "head":
                continue
            dr.line([a[0], a[1], b[0], b[1]], fill=col, width=wd)
        for _, a, b, col, wd, n in segs:      # joints
            if n in ("foreArmL", "foreArmR", "foreArm2L", "foreArm2R", "shinL", "shinR", "shin2L", "shin2R"):
                dr.ellipse([a[0] - 2.5, a[1] - 2.5, a[0] + 2.5, a[1] + 2.5], fill=(255, 255, 255))
        # hands and feet: down or up
        for l in fr["limbs"]:
            i = ix[l["name"]]
            a = pr(fr["bones"][i][0]); col, _ = colour(l["name"])
            r = 4
            if l["down"]:
                dr.ellipse([a[0] - r, a[1] - r, a[0] + r, a[1] + r], fill=col)
            else:
                dr.ellipse([a[0] - r, a[1] - r, a[0] + r, a[1] + r], outline=col, width=2)
        # the head
        hj, ht = fr["bones"][ix["head"]]
        mid = [(hj[i] + ht[i]) / 2 for i in range(3)]
        rad = 0.5 * math.dist(hj, ht) * S
        c = pr(mid)
        dr.ellipse([c[0] - rad, c[1] - rad, c[0] + rad, c[1] + rad], outline=(235, 235, 235), width=2)
        f = fr["face"]; e = fr["eye"]
        a = pr(e); b = pr([e[i] + 0.22 * f[i] for i in range(3)])
        dr.line([a[0], a[1], b[0], b[1]], fill=(80, 220, 255), width=2)
        if view == "top":      # which way the body is headed
            a = pr([root[0], 0, root[2]]); b = pr([root[0] + 0.2 * math.sin(root[3]), 0, root[2] + 0.2 * math.cos(root[3])])
            dr.line([a[0], a[1], b[0], b[1]], fill=(255, 255, 255), width=1)
            dr.ellipse([a[0] - 2, a[1] - 2, a[0] + 2, a[1] + 2], fill=(255, 255, 255))
        y0 += h + 4
im.save(out)
print("wrote", out, im.size)
