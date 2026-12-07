"""Cut one standing figure out of a room capture and put it in creature space.

    python -I tools/creature_extract.py captures/bill_capture.spz debug/bill/canon.npz \
        --angle 11.25 --box -1.5 0.25 37.88 39.2 --height 1.85

Creature space: metres, y up, origin on the floor midway between the ankles,
the figure faces +z and its left is +x.  The capture is neither metric nor
aligned, so the figure is found as the connected body of splats standing on the
floor inside --box (u0 u1 v0 v1 in the capture's wall-aligned frame, see
tools/survey.py), turned by its shoulder line and feet, and scaled so it is
--height tall.

Writes an .npz with everything later stages need: P (N,3), rgb, alpha, scales
(N,3, metres), R (N,3,3 splat axes), src (row in the capture).
"""
import sys, math, argparse
sys.path.insert(0, "tools")
import numpy as np
from scipy import ndimage as ndi
import spz, ortho

ap = argparse.ArgumentParser()
ap.add_argument("capture"); ap.add_argument("out")
ap.add_argument("--angle", type=float, required=True)
ap.add_argument("--box", type=float, nargs=4, required=True)
ap.add_argument("--height", type=float, default=1.85)
ap.add_argument("--sole", type=float, default=0.012, help="metres shaved off the bottom, where shoe and floor fuse")
a = ap.parse_args()

d = spz.load(a.capture)
P0 = d["pos"]; ang = math.radians(a.angle)
U = np.array([math.cos(ang), 0, -math.sin(ang)], np.float32); V = np.array([math.sin(ang), 0, math.cos(ang)], np.float32)
u, v, y = P0 @ U, P0 @ V, P0[:, 1]
u0, u1, v0, v1 = a.box
col = (u > u0) & (u < u1) & (v > v0) & (v < v1)

# the floor under the figure: the densest height near the bottom of the column
lowq = np.percentile(y[col], 2)
fl = col & (y < lowq + 0.4)
h, e = np.histogram(y[fl], bins=np.arange(lowq - 0.1, lowq + 0.4, 0.005))
floor = float(e[h.argmax()] + 0.0025)

# the body: biggest connected blob standing on it
m = col & (y > floor + 0.05)
Q = np.stack([u[m], y[m], v[m]], 1); rows = np.flatnonzero(m)
VOX = 0.03
ijk = np.floor((Q - Q.min(0)) / VOX).astype(int)
occ = np.zeros(ijk.max(0) + 1, bool); occ[tuple(ijk[d["alpha"][m] > 0.25].T)] = True
lab, n = ndi.label(ndi.binary_dilation(occ))
sizes = np.bincount(lab[tuple(ijk.T)], minlength=n + 1); sizes[0] = 0
body = lab[tuple(ijk.T)] == sizes.argmax()
top = float(Q[body, 1].max())
scale = a.height / (top - floor)
print(f"floor {floor:.3f}  top {top:.3f}  capture height {top - floor:.3f}  scale {scale:.4f}  body splats {body.sum()}")

# facing: shoulders give the axis, feet give the sign
B = Q[body]; hgt = (B[:, 1] - floor) * scale
tor = B[(hgt > 0.55 * a.height) & (hgt < 0.78 * a.height)][:, [0, 2]]
c = tor.mean(0); w, E = np.linalg.eigh(np.cov((tor - c).T))
side = E[:, 1]                                  # shoulder line in (u, v)
fwd = np.array([-side[1], side[0]])
feet = B[hgt < 0.06 * a.height][:, [0, 2]].mean(0); ank = B[(hgt > 0.07 * a.height) & (hgt < 0.14 * a.height)][:, [0, 2]].mean(0)
if (feet - ank) @ fwd < 0:
    fwd = -fwd
left = np.array([fwd[1], -fwd[0]])              # up x forward
print("forward (u,v)", fwd.round(3), " toes lead ankles by", round(float((feet - ank) @ fwd) * scale, 3), "m")
L3, F3, Y3 = left[0] * U + left[1] * V, fwd[0] * U + fwd[1] * V, np.array([0, 1, 0], np.float32)
M = np.stack([L3, Y3, F3]).astype(np.float32)   # capture xyz -> creature xyz
assert abs(np.linalg.det(M) - 1) < 1e-4

# now everything near the body down to the sole, in creature space (unscaled origin for the moment)
o_uv = ank
near = col & (y > floor + a.sole / scale) & (y < top + 0.05)
Pc = (P0[near] - (o_uv[0] * U + o_uv[1] * V + np.array([0, floor, 0], np.float32))) @ M.T * scale
rows = np.flatnonzero(near)
# keep: the body component at fine resolution, plus the soles under it (cut away the floor haze round the shoes)
VOX = 0.015
ijk = np.floor((Pc - Pc.min(0)) / VOX).astype(int)
occ = np.zeros(ijk.max(0) + 1, bool); occ[tuple(ijk[d["alpha"][near] > 0.2].T)] = True
# footprint of the shoes, taken a little above the floor where there is no haze
shoe = Pc[(Pc[:, 1] > 0.035) & (Pc[:, 1] < 0.10)]
g = 0.01; fo = np.array([Pc[:, 0].min(), Pc[:, 2].min()])
fp = np.zeros((int((Pc[:, 0].max() - fo[0]) / g) + 2, int((Pc[:, 2].max() - fo[1]) / g) + 2), bool)
lab2, n2 = ndi.label(ndi.binary_dilation(occ))
sz = np.bincount(lab2[tuple(ijk.T)], minlength=n2 + 1); sz[0] = 0
inbody = lab2[tuple(ijk.T)] == sz.argmax()
sh = Pc[inbody & (Pc[:, 1] > 0.05) & (Pc[:, 1] < 0.12)]
fp[((sh[:, 0] - fo[0]) / g).astype(int), ((sh[:, 2] - fo[1]) / g).astype(int)] = True
fp = ndi.binary_closing(fp, iterations=3)
fl_, fn_ = ndi.label(fp)                         # the two shoes are the two biggest patches
if fn_ > 2:
    order = np.argsort(ndi.sum(fp, fl_, range(1, fn_ + 1)))[::-1][:2] + 1
    fp = np.isin(fl_, order)
fp = ndi.binary_dilation(fp, iterations=1)
onfp = fp[((Pc[:, 0] - fo[0]) / g).astype(int), ((Pc[:, 2] - fo[1]) / g).astype(int)]
keep = inbody & ((Pc[:, 1] > 0.12) | onfp)
rows, Pc = rows[keep], Pc[keep]
# origin: midway between the ankles
lo = Pc[(Pc[:, 1] > 0.08) & (Pc[:, 1] < 0.14)]
ox, oz = lo[:, 0].mean(), lo[:, 2].mean()
Pc = Pc - np.array([ox, 0, oz], np.float32)
Pc[:, 1] -= a.sole                                # the shaved sole sits on y = 0
R = (M[None] @ spz.quat_to_mat(d["rot"][rows])).astype(np.float32)
scales = (np.exp(d["log_scale"][rows]) * scale).astype(np.float32)
print("kept", len(rows), "splats; bbox", Pc.min(0).round(3), Pc.max(0).round(3))
np.savez(a.out, P=Pc.astype(np.float32), rgb=d["rgb"][rows], alpha=d["alpha"][rows], scales=scales, R=R, src=rows,
         scale=scale, M=M, height=a.height)
sig = np.sort(scales, 1)[:, 1]
ortho.sheet(a.out.replace(".npz", ".png"), Pc, d["rgb"][rows], d["alpha"][rows], sig, looks=("z-", "x-", "z+", "x+", "y-"), S=330)
