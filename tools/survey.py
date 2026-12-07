"""Survey a captured splat before writing its scene file.

Finds the angle that lines the walls up with the axes, then renders a plan and
four wall elevations in that room frame (u, y, v) so fixtures, windows and
screens can be read off in metres.

usage: python -I tools/survey.py <in.spz> <out dir>
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spz  # noqa: E402

d = spz.load(sys.argv[1])
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
pos, rgb = d["pos"], np.clip(d["rgb"], 0, 1)

# wall alignment: the rotation that makes position histograms spikiest
body = pos[(pos[:, 1] > np.percentile(pos[:, 1], 15)) & (pos[:, 1] < np.percentile(pos[:, 1], 85))][::3]
best = (0, 0)
for deg in np.arange(0, 90, 0.25):
    t = np.radians(deg)
    score = 0.0
    for ax in ((np.cos(t), -np.sin(t)), (np.sin(t), np.cos(t))):
        c = body[:, 0] * ax[0] + body[:, 2] * ax[1]
        h, _ = np.histogram(c, bins=np.arange(c.min(), c.max() + 0.03, 0.03))
        score += float((h.astype(np.float64) ** 2).sum())
    best = max(best, (score, deg))
angle = best[1]
t = np.radians(angle)
u = pos @ np.array([np.cos(t), 0, -np.sin(t)], np.float32)
v = pos @ np.array([np.sin(t), 0, np.cos(t)], np.float32)
y = pos[:, 1]
print(f"room_angle_deg: {angle}")
for name, c in (("u", u), ("y", y), ("v", v)):
    print(f"  {name}: {np.percentile(c, [1, 50, 99]).round(2)}")

PPM = 220
def render(name, a, b, depth, mask, flip_a=False, flip_b=True):
    lo_a, hi_a = np.percentile(a, [0.5, 99.5]); lo_b, hi_b = np.percentile(b, [0.5, 99.5])
    m = mask & (a >= lo_a) & (a < hi_a) & (b >= lo_b) & (b < hi_b)
    o = np.argsort(depth[m])
    W, H = int((hi_a - lo_a) * PPM) + 1, int((hi_b - lo_b) * PPM) + 1
    px = ((a[m][o] - lo_a) * PPM).astype(int); py = ((b[m][o] - lo_b) * PPM).astype(int)
    if flip_a: px = W - 1 - px
    if flip_b: py = H - 1 - py
    img = np.zeros((H, W, 3), np.float32)
    img[py, px] = rgb[m][o]
    Image.fromarray((img * 255).astype(np.uint8)).save(f"{out}/{name}.png")
    print(f"  {name}.png  {W}x{H}  {PPM} px/m  origin a={lo_a:.2f} b={lo_b:.2f}")

um, vm = np.median(u), np.median(v)
render("plan", u, v, y, y < np.percentile(y, 60), flip_b=False)
render("wall_u_high", v, y, -u, u > um)                 # looking toward +u
render("wall_u_low", v, y, u, u < um, flip_a=True)      # looking toward -u
render("wall_v_high", u, y, -v, v > vm, flip_a=True)    # looking toward +v
render("wall_v_low", u, y, v, v < vm)                   # looking toward -v
