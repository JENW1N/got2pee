"""Rig Ethan: a standing capture turned into an eight-limbed crawler.

    python -I tools/creature_rig_ethan.py scenes/creatures/ethan.json

He was captured standing, hands in his trouser pockets, in a black jacket with a backpack on. In the game he is prone
and low with his limbs splayed like a spider's, so every joint turns much further than the standing rigs (creature_rig.py)
ever ask of theirs, and he has four limbs he was not captured with. So this is its own tool:

  - the parts are cut hard and blended only in a short band at each joint (a smooth weight smeared over 90 degrees is a
    veil); the sleeve leaves the jacket along a wall that follows the gap between them, the legs leave under the jacket's
    hem, the backpack is one rigid piece on its own bone (it rides on top of him like an abdomen);
  - each arm and each leg is then copied whole onto a second chain of bones hung lower on the body: upperArm2/foreArm2/
    hand2 on the lower ribs, thigh2/shin2/foot2 at the waist. Same cloth, same folds, a different bone;
  - limbs are closed as in creature_rig.py (the strip the camera never saw, where sleeve met jacket and thigh met thigh,
    is filled with the opposite side turned half way round the bone), because every limb is seen from all sides now.

Writes the same files as creature_rig.py: <out>.spz, <out>_night.spz, <out>.rig.json, <out>.skin.bin, and check images in
debug/ethan/.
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
N0 = len(P)
x, y, z = P.T
cx = cfg["center_x"]
lum = rgb @ np.array([0.2126, 0.7152, 0.0722])


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def along(pts, poly):
    best_d = np.full(len(pts), 1e9); best_u = np.zeros(len(pts)); acc = 0.0
    for a, b in zip(poly[:-1], poly[1:]):
        ab = b - a; L = np.linalg.norm(ab)
        t = np.clip((pts - a) @ ab / (L * L), 0, 1)
        dist = np.linalg.norm(pts - (a + t[:, None] * ab), axis=1)
        closer = dist < best_d
        best_d[closer] = dist[closer]; best_u[closer] = acc + t[closer] * L
        acc += L
    return best_u, best_d


# ------------------------------------------------------------------ skeleton
X2 = cfg["second"]                                            # where the copied limbs hang: offsets from the real shoulder and hip
for s, sg in (("L", 1.0), ("R", -1.0)):
    oa = np.array(X2["arm"]) * np.array([sg, 1, 1]); ol = np.array(X2["leg"]) * np.array([sg, 1, 1])
    for a, b in (("shoulder", "shoulder2"), ("elbow", "elbow2"), ("wrist", "wrist2"), ("handEnd", "handEnd2")):
        J[b + s] = J[a + s] + oa
    for a, b in (("hip", "hip2"), ("knee", "knee2"), ("ankle", "ankle2"), ("toeEnd", "toeEnd2")):
        J[b + s] = J[a + s] + ol
BONES = [("hips", None, "hips", "spine"), ("spine", "hips", "spine", "chest"), ("chest", "spine", "chest", "upperChest"),
         ("upperChest", "chest", "upperChest", "neck"), ("neck", "upperChest", "neck", "head"), ("head", "neck", "head", "headTop")]
for s in "LR":
    BONES += [(f"clavicle{s}", "upperChest", f"clavicle{s}", f"shoulder{s}"), (f"upperArm{s}", f"clavicle{s}", f"shoulder{s}", f"elbow{s}"),
              (f"foreArm{s}", f"upperArm{s}", f"elbow{s}", f"wrist{s}"), (f"foreTwist{s}", f"foreArm{s}", f"elbow{s}", f"wrist{s}"),
              (f"hand{s}", f"foreArm{s}", f"wrist{s}", f"handEnd{s}")]
for s in "LR":
    BONES += [(f"thigh{s}", "hips", f"hip{s}", f"knee{s}"), (f"shin{s}", f"thigh{s}", f"knee{s}", f"ankle{s}"),
              (f"foot{s}", f"shin{s}", f"ankle{s}", f"ball{s}"), (f"toe{s}", f"foot{s}", f"ball{s}", f"toeEnd{s}")]
for s in "LR":
    BONES += [(f"upperArm2{s}", "chest", f"shoulder2{s}", f"elbow2{s}"), (f"foreArm2{s}", f"upperArm2{s}", f"elbow2{s}", f"wrist2{s}"),
              (f"hand2{s}", f"foreArm2{s}", f"wrist2{s}", f"handEnd2{s}")]
for s in "LR":
    BONES += [(f"thigh2{s}", "hips", f"hip2{s}", f"knee2{s}"), (f"shin2{s}", f"thigh2{s}", f"knee2{s}", f"ankle2{s}"),
              (f"foot2{s}", f"shin2{s}", f"ankle2{s}", f"toeEnd2{s}")]
BONES += [("pack", "upperChest", "pack", "packEnd")]
names = [b[0] for b in BONES]
ix = {n: i for i, n in enumerate(names)}
bones = [{"name": n, "parent": ix[p] if p else -1, "pos": J[h].round(4).tolist(), "tail": J[t].round(4).tolist()} for n, p, h, t in BONES]
nb = len(bones)
W = np.zeros((N0, nb), np.float32)

tree = cKDTree(P)
_, nn = tree.query(P, k=12, workers=-1)

# ------------------------------------------------------------------ things that are not him
drop = np.zeros(N0, bool)
for dr in cfg.get("drop", []):
    bx = dr["box"]; lr = dr.get("lum", [-1, 9])
    drop |= (x > bx[0]) & (x < bx[1]) & (y > bx[2]) & (y < bx[3]) & (z > bx[4]) & (z < bx[5]) & (lum > lr[0]) & (lum < lr[1])
# The capture's haze: specks with next to nothing round them (they hang about his sleeves and ride along with whatever
# limb they are nearest), taken off twice over because a few of them keep each other company; and the dark smear at
# floor level round his shoes, which was the floor.
CL = cfg.get("clean")
if CL:
    for _ in range(CL.get("passes", 2)):
        keep = np.flatnonzero(~drop)
        cnt = cKDTree(P[keep]).query_ball_point(P[keep], CL["radius"], workers=-1, return_length=True)
        drop[keep[cnt < CL["min"]]] = True
    drop |= (y < CL["floor_y"]) & (lum < CL["floor_lum"])
    print("cleaned off", int(drop.sum()), "splats of", N0)

# ------------------------------------------------------------------ the backpack: everything behind the jacket's back
pk = cfg["pack"]
zb = np.interp(y, *np.array(pk["back_z"]).T)                  # the jacket's back, by height
pack = sstep(-pk["blend"], pk["blend"], zb - z) * sstep(pk["y"][0] - 0.02, pk["y"][0] + 0.02, y) * (1 - sstep(pk["y"][1] - 0.02, pk["y"][1] + 0.02, y)) \
    * (1 - sstep(pk["half_width"] - 0.02, pk["half_width"] + 0.02, np.abs(x - cx)))
pack = (pack[nn].mean(1) > 0.5).astype(np.float32)             # one piece: no stragglers either side

# ------------------------------------------------------------------ the sleeves
aw = cfg["arm_wall"]
A = {}
for s, sg in (("L", 1.0), ("R", -1.0)):
    wy, wx = np.array(aw[s]).T
    xw = np.interp(y, wy, wx)
    below = (sg * (x - xw) > 0).astype(np.float32)
    below = (below[nn].mean(1) > 0.5).astype(np.float32)
    ap = np.array([np.interp(aw["armpit_y"], wy, wx), aw["armpit_y"]]); ac = np.array(aw["acromion"][s])
    e = (ac - ap) / np.linalg.norm(ac - ap); nrm_ = sg * np.array([e[1], -e[0]])
    above = sstep(-0.02, 0.02, (x - ap[0]) * nrm_[0] + (y - ap[1]) * nrm_[1])
    k = sstep(aw["armpit_y"] - 0.03, aw["armpit_y"] + 0.03, y)
    A[s] = ((1 - k) * below + k * above) * sstep(aw["cuff_y"] - 0.03, aw["cuff_y"] + 0.01, y) * (1 - pack)
arm = np.clip(A["L"] + A["R"], 0, 1)

# ------------------------------------------------------------------ the legs: everything under the jacket's hem, left and right
hm = cfg["hem"]
olive = ((rgb[:, 1] > rgb[:, 2] * 1.12) & (lum > hm["lum_min"])).astype(np.float32)    # trousers are olive, the jacket is black
olive = olive[nn].mean(1)
low = 1 - sstep(hm["y_low"] - 0.02, hm["y_low"] + 0.02, y)    # below the jacket altogether: trousers
band = (1 - low) * (1 - sstep(hm["y_high"] - 0.03, hm["y_high"] + 0.03, y))   # where hem and trousers overlap, colour decides: the hem is jacket
legs = np.clip(low + band * sstep(0.4, 0.7, olive), 0, 1) * (1 - arm) * (1 - pack)
sy, sx = np.array(cfg["leg_split_x"]).T
gL = sstep(-B["leg_split"], B["leg_split"], x - np.interp(y, sy, sx))
Lg = {"L": legs * gL, "R": legs * (1 - gL)}
col = np.clip(1 - arm - legs - pack, 0, 1)

# ------------------------------------------------------------------ the column, by height
bs = B["spine"]
S_spine = sstep(J["spine"][1] - bs, J["spine"][1] + bs, y)
S_chest = sstep(J["chest"][1] - bs, J["chest"][1] + bs, y)
S_upper = sstep(J["upperChest"][1] - bs, J["upperChest"][1] + bs, y)
hd = cfg["head"]
central = 1 - sstep(hd["neck_half_width"][0], hd["neck_half_width"][1], np.abs(x - cx))
central = np.maximum(central, sstep(hd["free_y"] - 0.02, hd["free_y"] + 0.02, y))          # above this there is nothing but head
hood = (z < np.interp(y, *np.array(hd["hood_z"]).T)) & (y < hd["free_y"])               # the hood lies behind his neck: it is jacket
S_neck = sstep(-B["neck"], B["neck"], y - J["neck"][1] + 0.30 * (z - J["neck"][2])) * central * np.where(hood, 0.0, 1.0)
S_head = sstep(-0.025, 0.025, y - J["head"][1] + 0.45 * (z - J["head"][2])) * S_neck
W[:, ix["hips"]] = col * (1 - S_spine)
W[:, ix["spine"]] = col * (S_spine - S_chest)
W[:, ix["chest"]] = col * (S_chest - S_upper)
up = col * (S_upper - S_neck)
W[:, ix["neck"]] = col * (S_neck - S_head)
W[:, ix["head"]] = col * S_head
for s, sg in (("L", 1.0), ("R", -1.0)):
    k = sstep(0.05, 0.15, sg * (x - cx)) * sstep(J["upperChest"][1] + 0.04, J["upperChest"][1] + 0.11, y) * 0.65
    W[:, ix[f"clavicle{s}"]] = up * k
W[:, ix["upperChest"]] = up - W[:, ix["clavicleL"]] - W[:, ix["clavicleR"]]
W[:, ix["pack"]] = pack

# ------------------------------------------------------------------ arms, by distance along the arm
for s in "LR":
    poly = [J[f"shoulder{s}"], J[f"elbow{s}"], J[f"wrist{s}"], J[f"handEnd{s}"]]
    L1, L2 = np.linalg.norm(poly[1] - poly[0]), np.linalg.norm(poly[2] - poly[1])
    u, _ = along(P, poly)
    S_e = sstep(L1 - B["elbow"], L1 + B["elbow"], u); S_w = sstep(L1 + L2 - B["wrist"], L1 + L2 + B["wrist"], u)
    W[:, ix[f"upperArm{s}"]] = A[s] * (1 - S_e)
    W[:, ix[f"foreArm{s}"]] = A[s] * (S_e - S_w)
    W[:, ix[f"hand{s}"]] = A[s] * S_w

# ------------------------------------------------------------------ legs, by height
PV = cfg.get("pelvis")
for s in "LR":
    yk, ya = J[f"knee{s}"][1], J[f"ankle{s}"][1]
    below_knee = 1 - sstep(yk - B["knee"], yk + B["knee"], y)
    foot = 1 - sstep(ya - B["ankle"], ya + B["ankle"], y)
    td = (J[f"toeEnd{s}"] - J[f"ball{s}"]) * np.array([1, 0, 1]); td /= np.linalg.norm(td)
    toe = sstep(-B["ball"], B["ball"], (P - J[f"ball{s}"]) @ td) * foot
    # The seat of his trousers is the pelvis, and the pelvis is one rigid piece: it goes with the hips, and each leg
    # begins below where the two of them part. (Given to the thighs, as it was, the seat was torn down the middle
    # every time they turned, and they turn more than a right angle: a cloud of shreds where his legs met his body.)
    S_pel = sstep(PV["crotch_y"] - PV["band"], PV["crotch_y"] + PV["band"], y) if PV else 0.0
    W[:, ix[f"thigh{s}"]] = Lg[s] * (1 - below_knee) * (1 - S_pel)
    W[:, ix["hips"]] += Lg[s] * S_pel
    W[:, ix[f"shin{s}"]] = Lg[s] * (below_knee - foot)
    W[:, ix[f"foot{s}"]] = Lg[s] * (foot - toe)
    W[:, ix[f"toe{s}"]] = Lg[s] * toe
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

# Where a limb leaves the body nothing is shared: a splat is limb, or it is body. (A shoulder or a hip here turns
# through more than a right angle, with the cloth a hand's width from the joint: every splat blended between the two
# was drawn out into a veil of specks round the limb's root.)
if cfg.get("hard_roots", True):
    for s in "LR":
        for limb in ([f"upperArm{s}", f"foreArm{s}", f"hand{s}"], [f"thigh{s}", f"shin{s}", f"foot{s}", f"toe{s}"]):
            li = [ix[n] for n in limb]; wl = W[:, li].sum(1)
            mixed = (wl > 1e-4) & (wl < 1 - 1e-4)
            to_limb = mixed & (wl >= 0.5); to_body = mixed & (wl < 0.5)
            keep = W[to_limb][:, li]; W[to_limb] = 0
            W[np.ix_(np.flatnonzero(to_limb), li)] = keep
            W[np.ix_(np.flatnonzero(to_body), li)] = 0
            print(f"  hard root {limb[0]}: {int(to_limb.sum())} to the limb, {int(to_body.sum())} to the body")
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

# ------------------------------------------------------------------ night layers (as creature_rig.py), on the captured body
Q = P[nn] - P[nn].mean(1, keepdims=True)
ew, ev = np.linalg.eigh(np.einsum("nki,nkj->nij", Q, Q))
nrm = ev[:, :, 0]
planar = 1 - ew[:, 0] / np.maximum(ew[:, 1], 1e-12)
dom0 = W.argmax(1)
axis_a = np.array([b["pos"] for b in bones])[dom0]; axis_b = np.array([b["tail"] for b in bones])[dom0]
ab = axis_b - axis_a; L2_ = np.maximum((ab * ab).sum(1), 1e-9)
tt = np.clip(((P - axis_a) * ab).sum(1) / L2_, 0, 1)
radial = P - (axis_a + tt[:, None] * ab)
zc = np.interp(y, *np.array(cfg["torso_axis_z"]).T)
torso_like = np.isin(dom0, [ix[n] for n in ("hips", "spine", "chest", "upperChest", "clavicleL", "clavicleR")])
radial[torso_like] = P[torso_like] - np.stack([np.full(torso_like.sum(), cx), P[torso_like, 1], zc[torso_like]], 1)
headc = (J["head"] + J["headTop"]) / 2
radial[dom0 == ix["head"]] = P[dom0 == ix["head"]] - headc
pc = (J["pack"] + J["packEnd"]) / 2
radial[dom0 == ix["pack"]] = P[dom0 == ix["pack"]] - pc
radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-9)
nrm *= np.where((nrm * radial).sum(1) < 0, -1.0, 1.0)[:, None]
nrm = np.where((planar > 0.5)[:, None], nrm, radial)
nrm = nrm[nn[:, :8]].mean(1); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
VOX = 0.02
lo = P.min(0) - 6 * VOX
g = np.zeros(np.ceil((P.max(0) - lo) / VOX).astype(int) + 7, np.float32)
np.add.at(g, tuple(np.floor((P - lo) / VOX).astype(int).T), 1.0)
g = ndi.gaussian_filter(np.minimum(g, 6.0) / 6.0, 1.6)
occl = ndi.map_coordinates(g, ((P + nrm * 0.07 - lo) / VOX - 0.5).T, order=1, mode="nearest")
ao = np.clip(1.12 - 2.6 * occl, 0.3, 1.0)
lit = 0.62 + 0.30 * np.clip(nrm[:, 1], -1, 1) + 0.08 * np.clip(nrm[:, 2], -1, 1)
xa = lum / np.maximum(lit, 0.25) * 0.62
albedo = np.clip(1.25 * xa / (1 + xa), 0, 1)
print("albedo pct 5/50/95", np.percentile(albedo, [5, 50, 95]).round(2), "ao pct", np.percentile(ao, [5, 50, 95]).round(2))

smax = 0.02
sc = np.minimum(scales, smax)
rot_bytes = spz.mat_to_quat_bytes(R.astype(np.float64))
Rq = spz.quat_to_mat(rot_bytes)
n_local = np.einsum("nji,nj->ni", Rq, nrm)
n_local /= np.maximum(np.linalg.norm(n_local, axis=1, keepdims=True), 1e-9)
o = n_local[:, :2] / np.abs(n_local).sum(1, keepdims=True)
neg = n_local[:, 2] < 0
o[neg] = (1 - np.abs(o[neg][:, ::-1])) * np.where(o[neg] >= 0, 1.0, -1.0)
night = np.stack([np.clip(albedo * ao, 0, 1), o[:, 0] * 0.5 + 0.5, o[:, 1] * 0.5 + 0.5], 1)

# ------------------------------------------------------------------ the list of splats to write: him, the closing strips, the copies
kp = ~drop
src = [np.flatnonzero(kp)]; Pn = [P[kp]]; Rn = [Rq[kp]]; Wn = [W[kp]]
SECT, TBIN, THIN = 16, 0.03, 4
for bn in cfg.get("close_limbs", []):
    bi = ix[bn]; a0 = np.array(bones[bi]["pos"]); b0 = np.array(bones[bi]["tail"])
    axis = (b0 - a0) / np.linalg.norm(b0 - a0)
    sel = np.flatnonzero(kp & (W.argmax(1) == bi) & (W.max(1) > 0.55))
    rel = P[sel] - a0; t_ = rel @ axis; rad = rel - t_[:, None] * axis
    u_ = np.cross(axis, [0, 0, 1.0]); u_ /= np.linalg.norm(u_); v_ = np.cross(axis, u_)
    sector = np.floor((np.arctan2(rad @ v_, rad @ u_) + np.pi) / (2 * np.pi) * SECT).astype(int) % SECT
    tb = np.floor(t_ / TBIN).astype(int); tb -= tb.min()
    cnt = np.zeros((tb.max() + 1, SECT), int); np.add.at(cnt, (tb, sector), 1)
    need = cnt[tb, (sector + SECT // 2) % SECT] < THIN
    s_ = sel[need]
    H = 2 * np.outer(axis, axis) - np.eye(3)
    src.append(s_); Pn.append((P[s_] - a0) @ H.T + a0); Rn.append(np.einsum("ij,njk->nik", H, Rq[s_])); Wn.append(W[s_])
    print(f"  closed {bn}: +{len(s_)} splats")
src = np.concatenate(src); Pn = np.concatenate(Pn); Rn = np.concatenate(Rn); Wn = np.concatenate(Wn)
n_body = len(src)

# the second arms and legs: every splat that is mostly limb, copied to the second chain
def copy_limb(chain_from, chain_to, root_to, offset, shrink_about, shrink):
    fi = [ix[n] for n in chain_from]
    wl = Wn[:, fi].sum(1)
    sel = np.flatnonzero(wl > 0.5)
    Wc = np.zeros((len(sel), nb), np.float32)
    for a, b in zip(chain_from, chain_to):
        Wc[:, ix[b]] += Wn[sel, ix[a]]
    # (A copy is all limb: what was shared with the body at its root is not shared with the body where it now hangs.
    # Shared, those splats were drawn out between the two into a thread of specks from the leg's root to the floor.)
    Wc /= np.maximum(Wc.sum(1, keepdims=True), 1e-9)
    Pc = (Pn[sel] - shrink_about) * shrink + shrink_about + offset
    return src[sel], Pc, Rn[sel], Wc, shrink

extra = []
for s, sg in (("L", 1.0), ("R", -1.0)):
    oa = np.array(X2["arm"]) * np.array([sg, 1, 1]); ol = np.array(X2["leg"]) * np.array([sg, 1, 1])
    extra.append(copy_limb([f"upperArm{s}", f"foreArm{s}", f"hand{s}"], [f"upperArm2{s}", f"foreArm2{s}", f"hand2{s}"], "chest", oa, J[f"shoulder{s}"], 1.0))
    extra.append(copy_limb([f"thigh{s}", f"shin{s}", f"foot{s}", f"toe{s}"], [f"thigh2{s}", f"shin2{s}", f"foot2{s}", f"foot2{s}"], "hips", ol, J[f"hip{s}"], 1.0))
for e in extra:
    src = np.concatenate([src, e[0]]); Pn = np.concatenate([Pn, e[1]]); Rn = np.concatenate([Rn, e[2]]); Wn = np.concatenate([Wn, e[3]])
N = len(src)
print("splats: body", n_body, "+ copies", N - n_body, "=", N)

# ------------------------------------------------------------------ spider legs
# A man's arms and legs in a jacket and cargo trousers are thick, and eight of them round one body are a heap of
# cloth. Each limb is drawn in toward its own bone and tapers to its tip: every splat moves along the line from the
# nearest point of the limb's bones, and is made smaller by as much. Nothing happens at the limb's root (so it still
# joins what it grows out of) and the full thinning is reached a little way down. The shoes are made smaller whole,
# about the ankle, and the joints of the foot move with them (the animator reads every length from the rig).
def nearest(pts, poly):
    best_d = np.full(len(pts), 1e9); best_u = np.zeros(len(pts)); best_c = np.zeros((len(pts), 3)); acc = 0.0
    for a, b in zip(poly[:-1], poly[1:]):
        ab = b - a; L = np.linalg.norm(ab)
        t = np.clip((pts - a) @ ab / (L * L), 0, 1)
        c = a + t[:, None] * ab
        dist = np.linalg.norm(pts - c, axis=1)
        closer = dist < best_d
        best_d[closer] = dist[closer]; best_u[closer] = acc + t[closer] * L; best_c[closer] = c[closer]
        acc += L
    return best_u, best_c, best_d, acc

fac = np.ones(N)                                              # how much smaller each splat has become
J_out = {k: v.copy() for k, v in J.items()}
SL = cfg.get("slim")
if SL:
    def slim(bone_names, joint_names, spec):
        wl = Wn[:, [ix[b] for b in bone_names]].sum(1)
        sel = np.flatnonzero(wl > 0.02)
        u, c, r, L = nearest(Pn[sel], [J[k] for k in joint_names])
        f0, f1 = spec["fade"]
        target = spec["from"] + (spec["to"] - spec["from"]) * np.clip((u - f1) / max(L - f1, 1e-6), 0, 1)
        k = 1 - wl[sel] * sstep(f0, f1, u) * (1 - target)
        full = (wl[sel] > 0.9) & (u > f1)
        print(f"  slim {bone_names[0]:11s} {len(sel):6d} splats | radius (median, 90%) {np.median(r[full]):.3f} {np.percentile(r[full], 90):.3f} -> {np.median(r[full] * k[full]):.3f} {np.percentile(r[full] * k[full], 90):.3f}")
        Pn[sel] = c + (Pn[sel] - c) * k[:, None]; fac[sel] *= k

    def small_foot(bone_names, ankle, joints, k0):
        wf = Wn[:, [ix[b] for b in bone_names]].sum(1)
        sel = np.flatnonzero(wf > 0.02)
        k = 1 - wf[sel] * (1 - k0)
        Pn[sel] = J[ankle] + (Pn[sel] - J[ankle]) * k[:, None]; fac[sel] *= k
        for j in joints: J_out[j] = J[ankle] + (J[j] - J[ankle]) * k0

    for s in "LR":
        slim([f"upperArm{s}", f"foreArm{s}", f"hand{s}"], [f"shoulder{s}", f"elbow{s}", f"wrist{s}", f"handEnd{s}"], SL["arm"])
        slim([f"upperArm2{s}", f"foreArm2{s}", f"hand2{s}"], [f"shoulder2{s}", f"elbow2{s}", f"wrist2{s}", f"handEnd2{s}"], SL["arm2"])
        slim([f"thigh{s}", f"shin{s}"], [f"hip{s}", f"knee{s}", f"ankle{s}"], SL["leg"])
        slim([f"thigh2{s}", f"shin2{s}"], [f"hip2{s}", f"knee2{s}", f"ankle2{s}"], SL["leg2"])
        small_foot([f"foot{s}", f"toe{s}"], f"ankle{s}", [f"ball{s}", f"toeEnd{s}"], SL["foot"])
        small_foot([f"foot2{s}"], f"ankle2{s}", [f"toeEnd2{s}"], SL["foot"])
    # His coat hangs to mid thigh, a wide bell with nothing inside it but what the camera guessed. Standing, nobody
    # sees up it; prone, its open end faces whoever is behind him. So below the chest the body is drawn in toward its
    # own axis and narrows to its end: a waist and a tail, closed, with the legs coming out of its sides.
    TL = SL.get("tail")
    if TL:
        wc = Wn[:, [ix["hips"], ix["spine"], ix["chest"]]].sum(1)
        sel = np.flatnonzero((wc > 0.02) & (Pn[:, 1] < TL["y"][-1]))
        yy = Pn[sel, 1]
        c = np.stack([np.full(len(sel), cx + TL.get("x", 0.0)), yy, np.interp(yy, *np.array(cfg["torso_axis_z"]).T) + TL.get("z", 0.0)], 1)
        k = 1 - wc[sel] * (1 - np.interp(yy, TL["y"], TL["k"]))
        Pn[sel] = c + (Pn[sel] - c) * k[:, None]; fac[sel] *= k
        print(f"  tail: {len(sel)} splats drawn in below y {TL['y'][-1]}")
    bones = [{"name": n, "parent": ix[p] if p else -1, "pos": J_out[h].round(4).tolist(), "tail": J_out[t].round(4).tolist()} for n, p, h, t in BONES]

# ------------------------------------------------------------------ four influences, 8 bits
Wn /= np.maximum(Wn.sum(1, keepdims=True), 1e-9)
top = np.argsort(-Wn, 1)[:, :4]
wt = np.take_along_axis(Wn, top, 1); wt /= wt.sum(1, keepdims=True)
q8 = np.floor(wt * 255).astype(int)
q8[np.arange(N), 0] += 255 - q8.sum(1)
assert (q8.sum(1) == 255).all() and q8.min() >= 0
skin_bin = np.concatenate([top, q8], 1).astype(np.uint8)
wq = q8 / 255.0
print("bones", nb, "| splats per bone:", {n: int((top[:, 0] == i).sum()) for i, n in enumerate(names)})

# ------------------------------------------------------------------ write
rot_out = spz.mat_to_quat_bytes(Rn.astype(np.float64))
header = struct.pack("<IIIBBBB", 0x5053474E, 2, N, 0, 12, 0, 0)
common = [spz.pos_bytes(Pn, 12), np.clip(np.round(alpha[src] * 255), 0, 255).astype(np.uint8).reshape(N, 1)]
sc_out = sc[src] * fac[:, None]
if SL and SL.get("spike"):
    # a thinned limb keeps its longest splats as bristles: none may be longer than this where the thinning is whole
    cap = smax + (SL["spike"] - smax) * np.clip((1 - fac) / 0.4, 0, 1)
    sc_out = np.minimum(sc_out, cap[:, None])
tail = [spz.scale_bytes(np.log(sc_out)), rot_out]
spz.save(out + ".spz", header, common + [spz.colour_bytes(rgb[src])] + tail)
spz.save(out + "_night.spz", header, common + [spz.colour_bytes(night[src])] + tail)
skin_bin.tofile(out + ".skin.bin")
json.dump({"name": name, "splats": N, "height": float(d["height"]), "bones": bones, "grip": None, "eyes": cfg["eyes"],
           "joints": {k: v.round(4).tolist() for k, v in J_out.items()}}, open(out + ".rig.json", "w"), indent=1)
print("wrote", out + ".spz, _night.spz, .rig.json, .skin.bin", "|", N, "splats")

# ------------------------------------------------------------------ check images
sig = np.sort(sc_out, 1)[:, 1]
C, Al = rgb[src], alpha[src]

def posed(local=None, offset=None):
    D, t, pw = fk(bones, local, offset)
    Pp, _ = skin(Pn, top, wq, mat_to_quat(D), t)
    return Pp, pw

_, pw0 = posed()
tails = [(np.array(b["pos"]), np.array(b["tail"]), (255, 160, 0)) for b in bones]
ov = [(pw0[b["parent"]], pw0[i], (255, 255, 0)) for i, b in enumerate(bones) if b["parent"] >= 0] + [(pw0[i], (255, 60, 60), 4) for i in range(nb)]
ortho.sheet(dbg + "rig_skeleton.png", Pn[:n_body], C[:n_body] * 0.55 + 0.25, Al[:n_body] * 0.6, sig[:n_body], looks=("z-", "x-", "x+"), S=330, bg=(0.1, 0.1, 0.1), overlay=tails + ov)
rng = np.random.default_rng(3)
pal = rng.uniform(0.15, 1.0, (nb, 3))
ortho.sheet(dbg + "rig_weights.png", Pn[:n_body], (wq[:n_body, :, None] * pal[top[:n_body]]).sum(1), Al[:n_body], sig[:n_body], looks=("z-", "x-", "z+", "x+"), S=330, bg=(0.1, 0.1, 0.1))
Xa, Ya, Za = (1, 0, 0), (0, 1, 0), (0, 0, 1)
poses = {
    "limbs_out": {"upperArmL": rot(Za, 80), "upperArmR": rot(Za, -80), "foreArmL": rot(Za, -70), "foreArmR": rot(Za, 70),
                  "upperArm2L": rot(Za, 60) @ rot(Xa, 30), "upperArm2R": rot(Za, -60) @ rot(Xa, 30), "foreArm2L": rot(Za, -80), "foreArm2R": rot(Za, 80),
                  "thighL": rot(Za, 55), "thighR": rot(Za, -55), "shinL": rot(Za, -75), "shinR": rot(Za, 75),
                  "thigh2L": rot(Za, 85) @ rot(Xa, -20), "thigh2R": rot(Za, -85) @ rot(Xa, -20), "shin2L": rot(Za, -95), "shin2R": rot(Za, 95)},
    "prone": {"hips": rot(Xa, 90), "neck": rot(Xa, -35), "head": rot(Xa, -45),
              "upperArmL": rot(Xa, -60) @ rot(Za, 70), "upperArmR": rot(Xa, -60) @ rot(Za, -70), "foreArmL": rot(Xa, 100), "foreArmR": rot(Xa, 100),
              "upperArm2L": rot(Xa, -95) @ rot(Za, 95), "upperArm2R": rot(Xa, -95) @ rot(Za, -95), "foreArm2L": rot(Xa, 105), "foreArm2R": rot(Xa, 105),
              "thighL": rot(Xa, -115) @ rot(Za, 35), "thighR": rot(Xa, -115) @ rot(Za, -35), "shinL": rot(Xa, 110), "shinR": rot(Xa, 110),
              "thigh2L": rot(Xa, -100) @ rot(Za, 85), "thigh2R": rot(Xa, -100) @ rot(Za, -85), "shin2L": rot(Xa, 105), "shin2R": rot(Xa, 105), "pack": rot(Xa, -6)},
}
offs = {"prone": {"hips": (0, -0.50, 0.0)}}
rows = []
for lk in ("z-", "x-", "y-"):
    ims = []
    for pn, loc in poses.items():
        Pp, pw = posed(loc, offs.get(pn))
        ims.append(ortho.render(Pp, C, Al, sig, lk, box=[-1.3, 1.3, -0.3, 1.9, -1.2, 1.6], S=150, bg=(0.16, 0.16, 0.18)))
    rows.append(np.concatenate(ims, 1))
h = max(r.shape[0] for r in rows); w = max(r.shape[1] for r in rows)
ortho.save(dbg + "rig_poses.png", np.concatenate([np.pad(r, ((0, 0), (0, w - r.shape[1]), (0, 0))) for r in rows], 0))
Ldir = np.array([-0.5, 0.3, 0.8]); Ldir /= np.linalg.norm(Ldir)
shade = night[:, :1] * (0.15 + 0.85 * np.clip(nrm @ Ldir, 0, 1))[:, None] * np.array([0.5, 0.75, 1.0])
ortho.sheet(dbg + "rig_night_preview.png", P[kp], np.clip(shade * 1.6, 0, 1)[kp], alpha[kp], np.sort(sc, 1)[kp, 1], looks=("z-", "x-", "z+"), S=330, bg=(0, 0, 0))
print("wrote check images in", dbg)
