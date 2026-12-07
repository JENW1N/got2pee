"""Rig a captured standing figure: skeleton, skin weights, night layers, runtime files.

    python -I tools/creature_rig.py scenes/creatures/bill.json [--check]

A captured person is a hollow shell of splats standing with arms at the sides
and legs together, so the usual automatic binding (distance to bones, or heat
diffusing through the body) bleeds straight across the places where arm meets
flank and thigh meets thigh. Instead the weights here are *analytic*: the rig
description says where the joints are and where the gaps between touching parts
run, and each splat's weights are smooth functions of where it sits along its
limb. Limbs are near-cylinders, which is exactly the case hand-painted weights
approximate anyway.

Writes <out>.spz (captured colours), <out>_night.spz (light layers, see
src/creatures/creatureShade.js), <out>.rig.json and <out>.skin.bin
(N x [4 bone indices, 4 weights], uint8), plus check images in debug/<name>/.
"""
import sys, json, math, struct
sys.path.insert(0, "tools")
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
import spz, ortho
from creature_pose import rot, fk, mat_to_quat, skin

cfg = json.load(open(sys.argv[1]))
name, out = cfg["name"], cfg["out"]
dbg = f"debug/{name}/"
J = {k: np.array(v, float) for k, v in cfg["joints"].items()}
B = cfg["bands"]
d = np.load(cfg["canon"])
P, rgb, alpha, scales, R = d["P"].astype(float), d["rgb"], d["alpha"], d["scales"], d["R"]
N = len(P)
x, y, z = P.T
cx = cfg["center_x"]
lum = rgb @ np.array([0.2126, 0.7152, 0.0722])


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ skeleton
BONES = [  # name, parent, joint (head of the bone), tail joint
    ("hips", None, "hips", "spine"), ("spine", "hips", "spine", "chest"), ("chest", "spine", "chest", "upperChest"),
    ("upperChest", "chest", "upperChest", "neck"), ("neck", "upperChest", "neck", "head"), ("head", "neck", "head", "headTop"),
]
for s in "LR":
    BONES += [(f"clavicle{s}", "upperChest", f"clavicle{s}", f"shoulder{s}"), (f"upperArm{s}", f"clavicle{s}", f"shoulder{s}", f"elbow{s}"),
              (f"foreArm{s}", f"upperArm{s}", f"elbow{s}", f"wrist{s}"), (f"foreTwist{s}", f"foreArm{s}", f"elbow{s}", f"wrist{s}"),
              (f"hand{s}", f"foreArm{s}", f"wrist{s}", f"handEnd{s}")]
for s in "LR":
    BONES += [(f"thigh{s}", "hips", f"hip{s}", f"knee{s}"), (f"shin{s}", f"thigh{s}", f"knee{s}", f"ankle{s}"),
              (f"foot{s}", f"shin{s}", f"ankle{s}", f"ball{s}"), (f"toe{s}", f"foot{s}", f"ball{s}", f"toeEnd{s}")]
SOFT = cfg.get("soft", {})
names = [b[0] for b in BONES] + list(SOFT)
ix = {n: i for i, n in enumerate(names)}
bones = [{"name": n, "parent": ix[p] if p else -1, "pos": J[h].round(4).tolist(), "tail": J[t].round(4).tolist()} for n, p, h, t in BONES]
for n, s in SOFT.items():
    bones.append({"name": n, "parent": ix[s["parent"]], "pos": s["center"], "tail": s["center"], "soft": True})
nb = len(bones)
W = np.zeros((N, nb), np.float32)

def along(pts, poly):
    """arc length of the nearest point on a polyline, and the distance to it"""
    best_d = np.full(len(pts), 1e9); best_u = np.zeros(len(pts)); acc = 0.0
    for a, b in zip(poly[:-1], poly[1:]):
        ab = b - a; L = np.linalg.norm(ab)
        t = np.clip((pts - a) @ ab / (L * L), 0, 1)
        dist = np.linalg.norm(pts - (a + t[:, None] * ab), axis=1)
        closer = dist < best_d
        best_d[closer] = dist[closer]; best_u[closer] = acc + t[closer] * L
        acc += L
    return best_u, best_d

# ------------------------------------------------------------------ neighbours; bare skin
tree = cKDTree(P)
_, nn = tree.query(P, k=12, workers=-1)
mx_, mn_ = rgb.max(1), rgb.min(1)
ch_ = np.maximum(mx_ - mn_, 1e-6)
hue = np.where(mx_ == rgb[:, 0], ((rgb[:, 1] - rgb[:, 2]) / ch_) % 6,
               np.where(mx_ == rgb[:, 1], (rgb[:, 2] - rgb[:, 0]) / ch_ + 2, (rgb[:, 0] - rgb[:, 1]) / ch_ + 4)) * 60
skin_raw = ((ch_ / np.maximum(mx_, 1e-6) > 0.30) & (hue > 8) & (hue < 34) & (lum > 0.12)).astype(np.float32)
bare = skin_raw[nn].mean(1) > 0.5                          # majority of the neighbourhood: single splats are noisy
# skin in shadow too: the side of the arm that faces the body is dark, but it is still red-brown
red_raw = ((ch_ / np.maximum(mx_, 1e-6) > 0.30) & (hue < 36)).astype(np.float32)
reddish = red_raw[nn].mean(1) > 0.5

# ------------------------------------------------------------------ which part is a splat in
# Arm and flank touch but are different bodies: below the armpit the split is hard (a splat is
# arm or it is not -- anything in between gets smeared into a veil when the arm lifts), and
# below the sleeve only bare skin can be arm (the hand rests on the trouser pocket).
FUSED = cfg.get("arms") == "fused"   # hands in pockets: the sleeves never leave the body, so they stay torso (bend with it, no split to tear)
aw = cfg.get("arm_wall")
A = {"L": np.zeros(N, np.float32), "R": np.zeros(N, np.float32)}
drop = np.zeros(N, bool)       # shadow that only existed because the arm was pressed against the body
for dr in cfg.get("drop", []):  # floaters named in the rig description: a box, optionally only a luminance range inside it
    bx = dr["box"]; lr = dr.get("lum", [-1, 9])
    drop |= (x > bx[0]) & (x < bx[1]) & (y > bx[2]) & (y < bx[3]) & (z > bx[4]) & (z < bx[5]) & (lum > lr[0]) & (lum < lr[1]) & (rgb[:, 0] - rgb[:, 1] > dr.get("red_min", -9))
for s, sg in (() if FUSED else (("L", 1.0), ("R", -1.0))):
    wy, wx = np.array(aw[s]).T
    xw = np.interp(y, wy, wx)
    _, d_arm = along(P, [J[f"shoulder{s}"], J[f"elbow{s}"], J[f"wrist{s}"], J[f"handEnd{s}"]])
    below = ((reddish & (d_arm < aw["reach"]) & (sg * (x - cx) > 0.12))            # skin near the arm's line, either side of the gap
             | ((sg * (x - xw) > 0) & (y > aw["sleeve_y"]))).astype(np.float32)   # the sleeve
    below = (below[nn].mean(1) > 0.5).astype(np.float32)   # no stragglers on the wrong side
    crevice = (sg * (x - cx) > 0.12) & (y > J[f"handEnd{s}"][1] - 0.04) & (y < aw["armpit_y"])
    drop |= crevice & (y > J[f"wrist{s}"][1] + 0.03) & (below > 0.5) & (d_arm > 0.045) & (lum < 0.13)   # dark floaters between arm and flank
    drop |= crevice & (below < 0.5) & (d_arm < 0.075) & (reddish | (lum < 0.12))  # the arm's and hand's shadow and ghost left on the clothes
    ap = np.array([np.interp(aw["armpit_y"], wy, wx), aw["armpit_y"]]); ac = np.array(aw["acromion"][s])
    e = (ac - ap) / np.linalg.norm(ac - ap); nrm = sg * np.array([e[1], -e[0]])
    above = sstep(-0.025, 0.025, (x - ap[0]) * nrm[0] + (y - ap[1]) * nrm[1])
    k = sstep(aw["armpit_y"] - 0.03, aw["armpit_y"] + 0.03, y)
    A[s] = ((1 - k) * below + k * above) * sstep(J[f"handEnd{s}"][1] - 0.08, J[f"handEnd{s}"][1] - 0.04, y)
arm = np.clip(A["L"] + A["R"], 0, 1)

sy, sx = np.array(cfg["leg_split_x"]).T
lsb = np.interp(y, *np.array(cfg["leg_split_band"]).T) if "leg_split_band" in cfg else B["leg_split"]   # baggy trousers: one tube above the knee, so the halves blend
gL = sstep(-lsb, lsb, x - np.interp(y, sy, sx))
# the black seam where the thighs pressed together: gone; the gap is closed with real cloth further down
if cfg.get("seam_drop", True):
    drop |= (np.abs(x - np.interp(y, sy, sx)) < 0.04) & (y > 0.14) & (y < cfg["crease"]["crotch"][1] + 0.02) & (lum < 0.13)
cr = cfg["crease"]; C = np.array(cr["crotch"])
sh_ = cfg.get("shirt", {"lum_min": 0.36, "y_min": 0.84})   # cloth that hangs over the thighs but belongs to the torso; null = the crease alone decides
shirt = (lum > sh_["lum_min"]) & (y > sh_["y_min"]) if sh_ else np.zeros(N, bool)
Lg = {}
for s, sg, gate in (("L", 1.0, gL), ("R", -1.0, 1 - gL)):
    D_ = np.array([cx + sg * cr["hip_out"], cr["hip_y"]])
    e = (D_ - C) / np.linalg.norm(D_ - C); nrm = sg * np.array([e[1], -e[0]])
    dd = (x - C[0]) * nrm[0] + (y - C[1]) * nrm[1]
    Lg[s] = sstep(-cr["blend"], cr["blend"], dd) * gate * (1 - arm) * np.where(shirt, 0.0, 1.0)
col = np.clip(1 - arm - Lg["L"] - Lg["R"], 0, 1)          # torso / neck / head column

# ------------------------------------------------------------------ column, by height
bs = B["spine"]
S_spine = sstep(J["spine"][1] - bs, J["spine"][1] + bs, y)
S_chest = sstep(J["chest"][1] - bs, J["chest"][1] + bs, y)
S_upper = sstep(J["upperChest"][1] - bs, J["upperChest"][1] + bs, y)
nc_ = cfg.get("neck_central", [0.07, 0.11])
central = 1 - sstep(nc_[0], nc_[1], np.abs(x - cx))
if "head_free_y" in cfg:      # above this height there is nothing but head (wide hair must not hang on to the shoulders)
    central = np.maximum(central, sstep(cfg["head_free_y"] - 0.02, cfg["head_free_y"] + 0.02, y))
S_neck = sstep(-B["neck"], B["neck"], y - J["neck"][1] + 0.30 * (z - J["neck"][2])) * central   # collar: lower in front
S_head = sstep(-0.025, 0.025, y - J["head"][1] + 0.45 * (z - J["head"][2])) * S_neck              # jaw line: chin belongs to the head
W[:, ix["hips"]] = col * (1 - S_spine)
W[:, ix["spine"]] = col * (S_spine - S_chest)
W[:, ix["chest"]] = col * (S_chest - S_upper)
up = col * (S_upper - S_neck)
W[:, ix["neck"]] = col * (S_neck - S_head)
W[:, ix["head"]] = col * S_head
for s, sg in (("L", 1.0), ("R", -1.0)):                     # the shoulder girdle rides on the clavicle
    k = sstep(0.05, 0.15, sg * (x - cx)) * sstep(J["upperChest"][1] + 0.02, J["upperChest"][1] + 0.09, y) * 0.65
    W[:, ix[f"clavicle{s}"]] = up * k
W[:, ix["upperChest"]] = up - W[:, ix["clavicleL"]] - W[:, ix["clavicleR"]]

# ------------------------------------------------------------------ arms, by distance along the arm
for s in ("" if FUSED else "LR"):
    poly = [J[f"shoulder{s}"], J[f"elbow{s}"], J[f"wrist{s}"], J[f"handEnd{s}"]]
    L1, L2 = np.linalg.norm(poly[1] - poly[0]), np.linalg.norm(poly[2] - poly[1])
    u, _ = along(P, poly)
    S_e = sstep(L1 - B["elbow"], L1 + B["elbow"], u); S_w = sstep(L1 + L2 - B["wrist"], L1 + L2 + B["wrist"], u)
    tw = np.clip((u - L1) / L2, 0, 1)
    W[:, ix[f"upperArm{s}"]] = A[s] * (1 - S_e)
    W[:, ix[f"foreArm{s}"]] = A[s] * (S_e - S_w) * (1 - tw)
    W[:, ix[f"foreTwist{s}"]] = A[s] * (S_e - S_w) * tw
    W[:, ix[f"hand{s}"]] = A[s] * S_w

# ------------------------------------------------------------------ legs, by height
for s in "LR":
    yk, ya, zb = J[f"knee{s}"][1], J[f"ankle{s}"][1], J[f"ball{s}"][2]
    below_knee = 1 - sstep(yk - B["knee"], yk + B["knee"], y)
    foot = 1 - sstep(ya - B["ankle"], ya + B["ankle"], y)
    if cfg.get("toe_axis") == "bone":
        td = (J[f"toeEnd{s}"] - J[f"ball{s}"]) * np.array([1, 0, 1]); td /= np.linalg.norm(td)
        toe = sstep(-B["ball"], B["ball"], (P - J[f"ball{s}"]) @ td) * foot
    else:
        toe = sstep(zb - B["ball"], zb + B["ball"], z) * foot
    W[:, ix[f"thigh{s}"]] = Lg[s] * (1 - below_knee)
    W[:, ix[f"shin{s}"]] = Lg[s] * (below_knee - foot)
    W[:, ix[f"foot{s}"]] = Lg[s] * (foot - toe)
    W[:, ix[f"toe{s}"]] = Lg[s] * toe

# ------------------------------------------------------------------ soft tissue: front of the torso
zc = np.interp(y, *np.array(cfg.get("torso_axis_z", [[0.84, 0.0], [1.0, 0.015], [1.2, 0.0], [1.44, -0.028]])).T)
core = [ix[n] for n in ("hips", "spine", "chest", "upperChest")]
for n, s in SOFT.items():
    c = np.array(s["center"])
    g = s["peak"] * np.exp(-((P - c) ** 2).sum(1) / (2 * s["sigma"] ** 2)) * (1.0 if s.get("all_round") else sstep(-0.02, 0.06, z - zc))
    take = W[:, core].sum(1) * g
    W[:, core] *= (1 - g)[:, None]
    W[:, ix[n]] = take

# ------------------------------------------------------------------ four influences, 8 bits
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
top = np.argsort(-W, 1)[:, :4]
wt = np.take_along_axis(W, top, 1)
wt /= wt.sum(1, keepdims=True)
q8 = np.floor(wt * 255).astype(int)
q8[np.arange(N), 0] += 255 - q8.sum(1)                       # the strongest bone absorbs the rounding
assert (q8.sum(1) == 255).all() and q8.min() >= 0
skin_bin = np.concatenate([top, q8], 1).astype(np.uint8)
wq = q8 / 255.0
print("bones", nb, "| mean influences per splat", round(float((q8 > 0).sum(1).mean()), 2),
      "| splats per bone:", {n: int((top[:, 0] == i).sum()) for i, n in enumerate(names)})

sig = np.sort(scales, 1)[:, 1]
qrest = None

def posed(local=None, offset=None):
    D, t, pw = fk(bones, local, offset)
    Pp, _ = skin(P, top, wq, mat_to_quat(D), t)
    Pp[drop] = 1e3
    return Pp, pw

def skel_overlay(pw):
    ov = []
    for i, b in enumerate(bones):
        if b["parent"] >= 0 and not b.get("soft"):
            ov.append((pw[b["parent"]], pw[i], (255, 255, 0)))
    for i, b in enumerate(bones):
        ov.append((pw[i], (255, 60, 60) if not b.get("soft") else (60, 255, 255), 4))
    return ov

if "--check" in sys.argv or True:
    # 1. the skeleton over the capture
    _, pw0 = posed()
    tails = [(np.array(b["pos"]), np.array(b["tail"]), (255, 160, 0)) for b in bones if not b.get("soft")]
    ortho.sheet(dbg + "rig_skeleton.png", P, rgb * 0.55 + 0.25, alpha * 0.6, sig, looks=("z-", "x-", "x+"), S=330,
                bg=(0.1, 0.1, 0.1), overlay=tails + skel_overlay(pw0))
    # 2. who owns what
    rng = np.random.default_rng(3)
    pal = rng.uniform(0.15, 1.0, (nb, 3))
    ortho.sheet(dbg + "rig_weights.png", P, wq[:, :, None].__mul__(pal[top]).sum(1), alpha, sig, looks=("z-", "x-", "z+", "x+"), S=330, bg=(0.1, 0.1, 0.1))
    # 3. stress poses
    X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    poses = {
        "arms_out": {"upperArmL": rot(Z, 75), "upperArmR": rot(Z, -75), "foreArmL": rot(X, -40), "foreArmR": rot(X, -40)},
        "stride": {"thighL": rot(X, -32), "shinL": rot(X, 28), "thighR": rot(X, 22), "shinR": rot(X, 35), "footR": rot(X, 20),
                   "upperArmL": rot(X, 25), "upperArmR": rot(X, -28), "foreArmR": rot(X, -30), "spine": rot(Y, -10), "chest": rot(Y, -8)},
        "twist_bow": {"spine": rot(X, 14) @ rot(Y, 18), "chest": rot(X, 10) @ rot(Y, 14), "neck": rot(Y, 22), "head": rot(Y, 28) @ rot(X, 12),
                      "handR": rot(Y, 80), "foreTwistR": rot(Y, 48), "clavicleL": rot(Z, 14), "clavicleR": rot(Z, -14)},
        "squat": {"thighL": rot(X, -70) @ rot(Z, 10), "shinL": rot(X, 95), "footL": rot(X, -25), "thighR": rot(X, -70) @ rot(Z, -10),
                  "shinR": rot(X, 95), "footR": rot(X, -25), "upperArmL": rot(X, -60), "upperArmR": rot(X, -60), "foreArmL": rot(X, -50), "foreArmR": rot(X, -50)},
    }
    offs = {"squat": {"hips": (0, -0.33, -0.12)}, "twist_bow": {"belly": (0, 0, 0.04), "breath": (0, 0.01, 0.03)}}
    rows = []
    for lk in ("z-", "x-"):
        ims = []
        for pn, loc in poses.items():
            Pp, pw = posed(loc, offs.get(pn))
            ims.append(ortho.render(Pp, rgb, alpha, sig, lk, box=[-0.95, 0.95, -0.05, 1.95, -0.95, 0.95], S=190, bg=(0.16, 0.16, 0.18)))
        rows.append(np.concatenate(ims, 1))
    ortho.save(dbg + "rig_poses.png", np.concatenate(rows, 0))
    print("wrote check images in", dbg)

# ------------------------------------------------------------------ night layers
# Outward normal: the local surface orientation, signed by the direction away from the part's axis.
Q = P[nn] - P[nn].mean(1, keepdims=True)
cov = np.einsum("nki,nkj->nij", Q, Q)
ew, ev = np.linalg.eigh(cov)
nrm = ev[:, :, 0]
planar = 1 - ew[:, 0] / np.maximum(ew[:, 1], 1e-12)
dom = top[:, 0]
axis_a = np.array([b["pos"] for b in bones])[dom]; axis_b = np.array([b["tail"] for b in bones])[dom]
ab = axis_b - axis_a; L2 = np.maximum((ab * ab).sum(1), 1e-9)
tt = np.clip(((P - axis_a) * ab).sum(1) / L2, 0, 1)
radial = P - (axis_a + tt[:, None] * ab)
torso_like = np.isin(dom, [ix[n] for n in ["hips", "spine", "chest", "upperChest", "clavicleL", "clavicleR"] + list(SOFT)])
radial[torso_like] = P[torso_like] - np.stack([np.full(torso_like.sum(), cx), P[torso_like, 1], zc[torso_like]], 1)
headc = (J["head"] + J["headTop"]) / 2 + np.array([0, 0.0, 0.0])
radial[dom == ix["head"]] = P[dom == ix["head"]] - headc
radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-9)
nrm *= np.where((nrm * radial).sum(1) < 0, -1.0, 1.0)[:, None]
nrm = np.where((planar > 0.5)[:, None], nrm, radial)
# a little smoothing: capture noise makes single-splat normals sparkle under a moving light
nrm = nrm[nn[:, :8]].mean(1); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)

# ambient occlusion from how much body sits just outside the surface (armpits, between the legs, under the chin)
VOX = 0.02
lo = P.min(0) - 6 * VOX
g = np.zeros(np.ceil((P.max(0) - lo) / VOX).astype(int) + 7, np.float32)
np.add.at(g, tuple(np.floor((P - lo) / VOX).astype(int).T), 1.0)
g = ndi.gaussian_filter(np.minimum(g, 6.0) / 6.0, 1.6)
probe = P + nrm * 0.07
occl = ndi.map_coordinates(g, ((probe - lo) / VOX - 0.5).T, order=1, mode="nearest")
ao = np.clip(1.12 - 2.6 * occl, 0.3, 1.0)

# albedo: take out the overhead lobby lighting (tops bright, undersides dark), keep material contrast
lit = 0.62 + 0.30 * np.clip(nrm[:, 1], -1, 1) + 0.08 * np.clip(nrm[:, 2], -1, 1)
xa = lum / np.maximum(lit, 0.25) * 0.62
albedo = np.clip(1.25 * xa / (1 + xa), 0, 1)
print("albedo pct 5/50/95", np.percentile(albedo, [5, 50, 95]).round(2), "ao pct", np.percentile(ao, [5, 50, 95]).round(2))

# ------------------------------------------------------------------ write
smax = 0.02
sc = np.minimum(scales, smax)                                # no needles: they turn into spikes when a joint bends
rot_bytes = spz.mat_to_quat_bytes(R.astype(np.float64))
Rq = spz.quat_to_mat(rot_bytes)                              # the rotation as the viewer will decode it
n_local = np.einsum("nji,nj->ni", Rq, nrm)                   # normal in the splat's own frame: it then follows the skinning for free
n_local /= np.maximum(np.linalg.norm(n_local, axis=1, keepdims=True), 1e-9)
o = n_local[:, :2] / np.abs(n_local).sum(1, keepdims=True)   # octahedral
neg = n_local[:, 2] < 0
o[neg] = (1 - np.abs(o[neg][:, ::-1])) * np.where(o[neg] >= 0, 1.0, -1.0)
night = np.stack([np.clip(albedo * ao, 0, 1), o[:, 0] * 0.5 + 0.5, o[:, 1] * 0.5 + 0.5], 1)

kp = ~drop
print("dropped", int(drop.sum()), "crevice splats")

# ------------------------------------------------------------------ close the limbs
# The camera never saw the inside of an arm pressed to the body or of a thigh pressed to the
# other thigh, so each limb is a tube with a strip missing -- and the strip shows as soon as the
# limb moves away. A limb is close to symmetric about its bone, so the missing strip is filled
# with the opposite side of the same limb, turned half way round the bone. Same cloth, same skin,
# same weights; the light layers carry over unchanged because the normal is stored in the splat's
# own frame and the splat turns with it.
SECT, TBIN, THIN = 16, 0.03, 4
src_all, P_new, R_new = [], [], []
for bn in cfg.get("close_limbs", []):
    bi = ix[bn]; a0 = np.array(bones[bi]["pos"]); b0 = np.array(bones[bi]["tail"])
    axis = (b0 - a0) / np.linalg.norm(b0 - a0)
    sel = np.flatnonzero(kp & (top[:, 0] == bi) & (wq[:, 0] > 0.55))
    rel = P[sel] - a0; tt = rel @ axis; rad = rel - tt[:, None] * axis
    u_ = np.cross(axis, [0, 0, 1.0]); u_ /= np.linalg.norm(u_); v_ = np.cross(axis, u_)
    sector = np.floor((np.arctan2(rad @ v_, rad @ u_) + np.pi) / (2 * np.pi) * SECT).astype(int) % SECT
    tb = np.floor(tt / TBIN).astype(int); tb -= tb.min()
    cnt = np.zeros((tb.max() + 1, SECT), int); np.add.at(cnt, (tb, sector), 1)
    need = cnt[tb, (sector + SECT // 2) % SECT] < THIN          # nothing opposite this splat: it becomes the opposite
    src = sel[need]
    H = 2 * np.outer(axis, axis) - np.eye(3)                     # half turn about the bone
    src_all.append(src); P_new.append((P[src] - a0) @ H.T + a0); R_new.append(np.einsum("ij,njk->nik", H, Rq[src]))
    print(f"  closed {bn}: +{len(src)} splats")
if src_all:
    src_all = np.concatenate(src_all); P_new = np.concatenate(P_new); R_new = np.concatenate(R_new)
else:
    src_all = np.zeros(0, int); P_new = np.zeros((0, 3)); R_new = np.zeros((0, 3, 3))
keep_i = np.flatnonzero(kp)
order = np.concatenate([keep_i, src_all])                        # originals, then the fill
P_out = np.concatenate([P[keep_i], P_new])
rot_out = np.concatenate([rot_bytes[keep_i], spz.mat_to_quat_bytes(R_new.astype(np.float64)) if len(src_all) else np.zeros((0, 3), np.uint8)])
N = len(order)
header = struct.pack("<IIIBBBB", 0x5053474E, 2, N, 0, 12, 0, 0)
common = [spz.pos_bytes(P_out, 12), np.clip(np.round(alpha[order] * 255), 0, 255).astype(np.uint8).reshape(N, 1)]
tail = [spz.scale_bytes(np.log(sc[order])), rot_out]
spz.save(out + ".spz", header, common + [spz.colour_bytes(rgb[order])] + tail)
spz.save(out + "_night.spz", header, common + [spz.colour_bytes(night[order])] + tail)
skin_bin[order].tofile(out + ".skin.bin")
gr = cfg.get("grip")
json.dump({"name": name, "splats": N, "height": float(d["height"]), "bones": bones,
           "grip": {"bone": gr["hand"], "pos": (J["wrist" + gr["hand"][-1]] + np.array(gr["offset"])).round(4).tolist()} if gr else None,
           "eyes": cfg["eyes"], **({"eyePair": cfg["eye_pair"]} if "eye_pair" in cfg else {}), "joints": {k: v.round(4).tolist() for k, v in J.items()}},
          open(out + ".rig.json", "w"), indent=1)
print("wrote", out + ".spz, _night.spz, .rig.json, .skin.bin", "|", N, "splats")
# what the night file will look like under a light from the front-right, as a sanity check of normals and AO
Ldir = np.array([-0.5, 0.3, 0.8]); Ldir /= np.linalg.norm(Ldir)
shade = night[:, :1] * (0.15 + 0.85 * np.clip(nrm @ Ldir, 0, 1))[:, None] * np.array([0.5, 0.75, 1.0])
ortho.sheet(dbg + "rig_night_preview.png", P[kp], np.clip(shade * 1.6, 0, 1)[kp], alpha[kp], sig[kp], looks=("z-", "x-", "z+"), S=330, bg=(0, 0, 0))
ortho.sheet(dbg + "rig_normals.png", P[kp], (nrm * 0.5 + 0.5)[kp], alpha[kp], sig[kp], looks=("z-", "x-", "z+"), S=330, bg=(0, 0, 0))
