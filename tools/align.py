"""Bring a second capture into the first capture's world.

Captures come out of reconstruction with their own origin, heading and -- as it
turns out -- their own idea of vertical scale and of what "level" means. This
re-expresses one capture in the shared room frame so the two can simply be
loaded together:

  * rotate/translate so an anchor point (a doorway) lands on its counterpart
  * squash the vertical axis (the hallway came out ~1.3x too tall)
  * level the floor (it sagged 0.8 m end to end)
  * drop everything outside a keep-box (stray splats tens of metres away)

Positions, orientations and sizes of the gaussians are all rewritten; colours
are untouched.

usage: python -I tools/align.py scenes/<scene>.json <splat name>
"""
import json
import os
import sys

import numpy as np
import scipy.ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spz  # noqa: E402

scene = json.load(open(sys.argv[1]))
entry = next(s for s in scene["splats"] if s["name"] == sys.argv[2])
cfg = entry["align"]


def frame(deg):
    t = np.radians(deg)
    return np.array([np.cos(t), 0, -np.sin(t)]), np.array([np.sin(t), 0, np.cos(t)])


Uc, Vc = frame(cfg["capture_angle_deg"])          # the capture's own wall-aligned frame
Uw, Vw = frame(scene["room_angle_deg"])           # the shared room frame
Y = np.array([0.0, 1.0, 0.0])

d = spz.load(cfg["capture"])
header, blocks = spz.raw_blocks(cfg["capture"])
pos = d["pos"].astype(np.float64)
uc, vc, yc = pos @ Uc, pos @ Vc, pos[:, 1]
print("loaded", d["n"], "splats")

# --- level the floor: height field of the lowest dense layer, heavily smoothed
CELL = 0.5
iu = np.floor((uc - uc.min()) / CELL).astype(int)
iv = np.floor((vc - vc.min()) / CELL).astype(int)
shape = (iu.max() + 1, iv.max() + 1)
floor_guess = cfg["floor_y"]
low = np.abs(yc - floor_guess) < 0.7
cell = np.ravel_multi_index((iu[low], iv[low]), shape)
order = np.argsort(cell)
cs, ys = cell[order], yc[low][order]
starts = np.flatnonzero(np.r_[True, cs[1:] != cs[:-1]])
ends = np.r_[starts[1:], len(cs)]
height = np.zeros(shape[0] * shape[1])
weight = np.zeros(shape[0] * shape[1])
for a, b in zip(starts, ends):
    if b - a >= 60:
        h, e = np.histogram(ys[a:b], bins=np.arange(floor_guess - 0.7, floor_guess + 0.72, 0.03))
        k = np.argmax(np.convolve(h, [1, 2, 1], "same"))
        if h[k] > 0.12 * (b - a):                  # a real floor is a spike, not a smear
            height[cs[a]] = e[k] + 0.015
            weight[cs[a]] = 1.0
height = height.reshape(shape)
weight = weight.reshape(shape)
sig = cfg.get("floor_smooth_m", 1.5) / CELL
cover = ndi.gaussian_filter(weight, sig)
field = ndi.gaussian_filter(height * weight, sig) / np.maximum(cover, 1e-6)
have = cover > 1e-3
nearest = ndi.distance_transform_edt(~have, return_indices=True)[1]
field = field[tuple(nearest)]                      # cells with no floor borrow the nearest one
floor_at = ndi.map_coordinates(field, [(uc - uc.min()) / CELL - 0.5, (vc - vc.min()) / CELL - 0.5],
                               order=1, mode="nearest")
print(f"floor height field: {field[have].min():.2f} .. {field[have].max():.2f} (capture units)")

# --- map into the room frame
sy = cfg["y_scale"]
turn = np.radians(cfg["yaw_deg"])
c, s = np.cos(turn), np.sin(turn)
du, dv = uc - cfg["anchor"]["u"], vc - cfg["anchor"]["v"]
u = cfg["to"]["u"] + c * du - s * dv
v = cfg["to"]["v"] + s * du + c * dv
y = cfg["to"]["floor_y"] + sy * (yc - floor_at)
new_pos = np.outer(u, Uw) + np.outer(y, Y) + np.outer(v, Vw)

# linear part acting on each gaussian: capture xyz -> world xyz
M = (np.outer(Uw, c * Uc - s * Vc) + np.outer(Vw, s * Uc + c * Vc) + np.outer(Y, Y)) @ (np.eye(3) + (sy - 1) * np.outer(Y, Y))
assert abs(np.linalg.det(M) - sy) < 1e-6

keep = np.ones(len(pos), bool)
kb = cfg.get("keep_box")
if kb:
    # u, v in the capture's own frame; y in metres above the shared floor
    keep = (uc > kb[0]) & (uc < kb[1]) & (y > kb[2]) & (y < kb[3]) & (vc > kb[4]) & (vc < kb[5])
print(f"keep-box drops {(~keep).sum()} splats")

# --- gaussians: covariance' = (M R S)(M R S)^T  ->  new axes and sizes by SVD
R = spz.quat_to_mat(d["rot"][keep]).astype(np.float64)
S = np.exp(d["log_scale"][keep].astype(np.float64))
n = int(keep.sum())
new_rot = np.empty((n, 3), np.uint8)
new_scale = np.empty((n, 3), np.uint8)
STEP = 250_000
for a in range(0, n, STEP):
    B = (M @ R[a:a + STEP]) * S[a:a + STEP, None, :]
    W, sv, _ = np.linalg.svd(B)
    W[np.linalg.det(W) < 0, :, 2] *= -1
    new_rot[a:a + STEP] = spz.mat_to_quat_bytes(W)
    new_scale[a:a + STEP] = spz.scale_bytes(np.log(np.maximum(sv, 1e-9)))

spz.save(entry["source"], header,
         [spz.pos_bytes(new_pos[keep], d["frac_bits"]), blocks[1][keep], blocks[2][keep], new_scale, new_rot])
print("wrote", entry["source"], n, "splats")
