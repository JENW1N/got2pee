"""Offline orthographic render of a box of a splat file -- for inspecting repairs
without the live viewer (which lags when the machine is busy).

usage: python -I tools/slice.py <out.png> <look> u0 u1 y0 y1 v0 v1 [file] [px_per_m] [frame]
  look   direction we look along: u+ u- v+ v- y+ y-   (y+ = from below, y- = from above)
  frame  "hall" (default; the hallway capture's own frame) or "room"
Image x axis: v (for u/y looks) or u (for v looks), increasing left to right.
"""
import sys, math
sys.path.insert(0, "tools")
import numpy as np
import spz
from PIL import Image


def render(path, look, box, S=140, frame="hall", angle=36.75):
    u0, u1, y0, y1, v0, v1 = box
    d = spz.load(path)
    P = d["pos"]
    a = math.radians(angle)
    u = P[:, 0] * math.cos(a) - P[:, 2] * math.sin(a)
    v = P[:, 0] * math.sin(a) + P[:, 2] * math.cos(a)
    if frame == "hall":
        u, v = -32.18 - u, 27.265 - v
    y = P[:, 1]
    m = (u > u0) & (u < u1) & (y > y0) & (y < y1) & (v > v0) & (v < v1)
    u, v, y = u[m], v[m], y[m]
    rgb = np.clip(d["rgb"][m], 0, 1)
    al = np.clip(d["alpha"][m], 0, 1)
    sc = np.exp(d["log_scale"][m])
    sig = np.sort(sc, 1)[:, 1]            # middle axis ~ footprint of a surface splat
    axis, sign = look[0], (1 if look[1] == "+" else -1)
    if axis == "u":
        X, Y, D, w, h = v - v0, y1 - y, u * sign, v1 - v0, y1 - y0
    elif axis == "v":
        X, Y, D, w, h = u - u0, y1 - y, v * sign, u1 - u0, y1 - y0
    else:
        X, Y, D, w, h = v - v0, u - u0, y * sign, v1 - v0, u1 - u0
    W, H = int(w * S), int(h * S)
    img = np.zeros((H, W, 3))
    trans = np.ones((H, W))               # transmittance so far (front to back)
    xi = (X * S).astype(int)
    yi = (Y * S).astype(int)
    rad = np.clip(np.round(sig * S * 1.6).astype(int), 0, 7)
    slab = np.floor((D - D.min()) / 0.03).astype(int)
    for s in range(slab.max() + 1):
        sel = np.flatnonzero(slab == s)
        if not len(sel):
            continue
        col = np.zeros((H, W, 3))
        wsum = np.zeros((H, W))
        keep = np.ones((H, W))
        for r in np.unique(rad[sel]):
            g = sel[rad[sel] == r]
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    f = math.exp(-(dx * dx + dy * dy) / (2 * max(r / 1.6, 0.5) ** 2))
                    if f < 0.1:
                        continue
                    xx, yy = xi[g] + dx, yi[g] + dy
                    ok = (xx >= 0) & (xx < W) & (yy >= 0) & (yy < H)
                    aa = al[g][ok] * f
                    np.add.at(wsum, (yy[ok], xx[ok]), aa)
                    np.add.at(col, (yy[ok], xx[ok]), rgb[g][ok] * aa[:, None])
                    np.multiply.at(keep, (yy[ok], xx[ok]), 1 - aa)
        cov = 1 - keep
        mean = col / np.maximum(wsum, 1e-6)[..., None]
        img += (trans * cov)[..., None] * mean
        trans *= keep
    # whatever is left uncovered shows as magenta, so holes are obvious
    img += trans[..., None] * np.array([1.0, 0.0, 1.0])
    return (np.clip(img, 0, 1) * 255).astype(np.uint8), int(m.sum())


if __name__ == "__main__":
    out, look = sys.argv[1], sys.argv[2]
    box = list(map(float, sys.argv[3:9]))
    path = sys.argv[9] if len(sys.argv) > 9 else "public/hall_repaired.spz"
    S = int(sys.argv[10]) if len(sys.argv) > 10 else 140
    frame = sys.argv[11] if len(sys.argv) > 11 else "hall"
    im, n = render(path, look, box, S, frame)
    Image.fromarray(im).save(out)
    print("wrote", out, im.shape[1], "x", im.shape[0], "from", n, "splats")
