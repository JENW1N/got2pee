"""Sweep the loose splats out of a rigged creature.

A person captured standing with their arms at their sides leaves debris where the parts touched:
specks hanging in the gap between arm and flank, scraps of trouser that went with the hand, haze
between the thighs. At rest it hides in the crevice. The moment the rig opens the arm, it shows.

So the creature is opened up (arms out, legs apart, elbows bent) and looked at in that pose:

  1. islands   anything not physically connected to the body once it is opened up
  2. shell     every limb is roughly a tube and the trunk a barrel: for each patch of each part,
               find where the surface is (how far from the bone most splats sit) and drop what
               floats outside it
  3. strays    splats with nobody near them

Works on the files tools/creature_rig.py wrote and rewrites them in place (the same splats are
removed from <base>.spz, <base>_night.spz and <base>.skin.bin). The untouched originals are kept
in debug/<name>/preclean/ and every run starts again from those.

  python -I tools/creature_clean.py public/creatures/bill [--dry] [--shell 0.012] [--trunk 0.016]
"""
import sys, os, json, shutil
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

sys.path.insert(0, "tools")
import spz, ortho
from creature_pose import rot, fk, mat_to_quat, skin

args = sys.argv[1:]
base = args[0]
opt = {a.lstrip("-"): (args[i + 1] if i + 1 < len(args) and not args[i + 1].startswith("--") else "1") for i, a in enumerate(args) if a.startswith("--")}
name = os.path.basename(base)
dbg = f"debug/{name}"
keep_dir = f"{dbg}/preclean"
os.makedirs(keep_dir, exist_ok=True)
FILES = [".spz", "_night.spz", ".skin.bin", ".rig.json"]
for ext in FILES:
    if not os.path.exists(f"{keep_dir}/{name}{ext}"):
        shutil.copy2(base + ext, f"{keep_dir}/{name}{ext}")
src = f"{keep_dir}/{name}"

rig = json.load(open(src + ".rig.json"))
bones = rig["bones"]; names = [b["name"] for b in bones]; bi = {n: i for i, n in enumerate(names)}
N = rig["splats"]
raw = np.fromfile(src + ".skin.bin", np.uint8).reshape(N, 8)
idx, wgt = raw[:, :4].astype(int), raw[:, 4:].astype(float) / 255.0
d = spz.load(src + ".spz")
P, rgb, al = d["pos"].astype(float), d["rgb"], d["alpha"]
sc = np.exp(d["log_scale"]); sig = np.sort(sc, 1)[:, 1]; big = sc.max(1)
dom = idx[np.arange(N), wgt.argmax(1)]
solid = al > 0.2

GROUPS = {
    "armL": ["upperArmL", "foreArmL", "foreTwistL", "handL"], "armR": ["upperArmR", "foreArmR", "foreTwistR", "handR"],
    "legL": ["thighL", "shinL", "footL", "toeL"], "legR": ["thighR", "shinR", "footR", "toeR"],
    "trunk": ["hips", "spine", "chest", "upperChest", "clavicleL", "clavicleR", "belly", "breath"], "head": ["neck", "head"],
}
group = np.full(N, "", dtype=object)
for g, bs in GROUPS.items():
    for b in bs:
        if b in bi: group[dom == bi[b]] = g


def pose(local):
    D, t, pw = fk(bones, local)
    Pp, _ = skin(P, idx, wgt, mat_to_quat(D), t)
    return Pp


OPEN = {"upperArmL": rot((0, 0, 1), 55), "upperArmR": rot((0, 0, 1), -55), "foreArmL": rot((1, 0, 0), -30), "foreArmR": rot((1, 0, 0), -30),
        "thighL": rot((0, 0, 1), 17), "thighR": rot((0, 0, 1), -17)}
Po = pose(OPEN)
drop = np.zeros(N, bool); why = {}

# ---------------------------------------------------------------- 1. islands
vox = float(opt.get("vox", 0.014))
lo = Po.min(0) - 2 * vox
ijk = np.floor((Po - lo) / vox).astype(int)
dims = ijk.max(0) + 3
occ = np.zeros(dims, bool)
occ[tuple(ijk[solid].T)] = True
lab, n = ndi.label(occ, structure=np.ones((3, 3, 3)))
sizes = np.bincount(lab.ravel()); sizes[0] = 0
body = sizes.argmax()
near_body = ndi.binary_dilation(lab == body, structure=np.ones((3, 3, 3)))
isl = ~near_body[tuple(ijk.T)]
why["islands"] = isl & ~drop; drop |= isl

# ---------------------------------------------------------------- 2. shell
def shell(mask, origin, axis, ds, dth, margin, min_n=6, pct=70, round_cap=None, mirror_cap=None):
    """mask: splats of one part; origin/axis: the bone (rest space). Returns the splats floating outside the surface."""
    out = np.zeros(N, bool)
    ids = np.flatnonzero(mask & ~drop)
    if len(ids) < 50: return out
    a = axis / np.linalg.norm(axis)
    e1 = np.cross(a, [0, 0, 1.0]); e1 = e1 / np.linalg.norm(e1) if np.linalg.norm(e1) > 0.2 else np.array([1.0, 0, 0])
    e2 = np.cross(a, e1)
    v = P[ids] - origin
    s = v @ a; x = v @ e1; y = v @ e2
    r = np.hypot(x, y); th = np.arctan2(y, x)
    si = np.floor((s - s.min()) / ds).astype(int); ns = si.max() + 1
    nt = int(round(2 * np.pi / dth)); ti = np.floor((th + np.pi) / (2 * np.pi) * nt).astype(int) % nt
    ref = np.full((ns, nt), np.nan)
    key = si * nt + ti
    order = np.argsort(key); ks = key[order]
    starts = np.flatnonzero(np.r_[True, ks[1:] != ks[:-1]]); ends = np.r_[starts[1:], len(ks)]
    for a0, a1 in zip(starts, ends):
        m = order[a0:a1]; m = m[solid[ids[m]]]
        if len(m) >= min_n: ref.flat[ks[a0]] = np.percentile(r[m], pct)
    # a patch's surface is judged with its neighbours: one clump of debris must not vouch for itself
    pad = np.concatenate([ref[:, -1:], ref, ref[:, :1]], 1)
    pad = np.concatenate([pad[:1], pad, pad[-1:]], 0)
    st = np.stack([pad[i:i + ns, j:j + nt] for i in range(3) for j in range(3)])
    with np.errstate(all="ignore"):
        sm = np.nanmedian(st, 0)
    surf = np.where(np.isnan(sm), np.inf, sm)
    with np.errstate(all="ignore"):
        if round_cap:      # a limb is close to round: the side that faced the body was never seen, and may not be fatter than the rest
            ring = np.nanmedian(np.where(np.isfinite(surf), surf, np.nan), 1, keepdims=True)
            surf = np.where(np.isnan(ring), surf, np.minimum(surf, ring * round_cap))
        if mirror_cap:     # a trunk is the same on both sides
            tc = (np.arange(nt) + 0.5) / nt * 2 * np.pi - np.pi
            mi = np.floor(((np.pi - tc + np.pi) % (2 * np.pi)) / (2 * np.pi) * nt).astype(int) % nt
            surf = np.minimum(surf, surf[:, mi] * mirror_cap)
    out[ids[r > surf[si, ti] + margin + 0.5 * sig[ids]]] = True
    return out


m_limb = float(opt.get("shell", 0.012)); m_trunk = float(opt.get("trunk", 0.016))
for b in ["upperArmL", "foreArmL", "upperArmR", "foreArmR", "thighL", "shinL", "thighR", "shinR"]:
    if b not in bi: continue
    B = bones[bi[b]]; part = dom == bi[b]
    tw = b.replace("foreArm", "foreTwist")
    if tw != b and tw in bi: part |= dom == bi[tw]
    s_ = shell(part, np.array(B["pos"]), np.array(B["tail"]) - np.array(B["pos"]), 0.025, np.radians(20), m_limb,
               round_cap=None if b.startswith("shin") else float(opt.get("round", 1.22)))   # a trouser leg flares at the cuff
    why["shell:" + b] = s_ & ~drop; drop |= s_
if "hips" in bi and "upperChest" in bi:
    o = np.array(bones[bi["hips"]]["pos"]); top = np.array(bones[bi["upperChest"]]["tail"])
    s_ = shell(group == "trunk", o, top - o, 0.025, np.radians(12), m_trunk, mirror_cap=float(opt.get("mirror", 1.1)))
    why["shell:trunk"] = s_ & ~drop; drop |= s_

# ---------------------------------------------------------------- 2b. skin where no skin belongs
# --skinband y0,y1: between these heights, skin-coloured splats that move with the trunk or the legs
# are bits of the hands that were resting there when he was captured
if "skinband" in opt:
    y0, y1 = map(float, opt["skinband"].split(","))
    # what skin looks like here is learnt from the bare forearms and hands; what cloth looks like, from
    # everything else at those heights. Brightness is ignored (shadowed skin is still skin).
    chroma = rgb[:, :2] / np.maximum(rgb.sum(1, keepdims=True), 1e-3)
    band = (P[:, 1] > y0) & (P[:, 1] < y1) & solid
    arm_b = [bi[n] for n in ("foreArmL", "foreArmR", "foreTwistL", "foreTwistR", "handL", "handR") if n in bi]
    ref_s = chroma[np.isin(dom, arm_b) & solid]; ref_c = chroma[band & np.isin(group, ["trunk", "legL", "legR"])]
    def maha(x, ref):
        mu = np.median(ref, 0); cov = np.cov((ref - mu).T) + 1e-6 * np.eye(2)
        dlt = x - mu
        return np.einsum("ni,ij,nj->n", dlt, np.linalg.inv(cov), dlt)
    ds_, dc_ = maha(chroma, ref_s), maha(chroma, ref_c)
    skin_c = (ds_ < 7.0) & (dc_ > 5.0) & (ds_ < dc_)
    print("  skin chroma", np.median(ref_s, 0).round(3), "cloth chroma", np.median(ref_c, 0).round(3))
    sk = skin_c & (P[:, 1] > y0) & (P[:, 1] < y1) & np.isin(group, ["trunk", "legL", "legR"]) & (np.abs(P[:, 0] - np.median(P[:, 0])) > 0.12)   # hands hang at the sides
    why["hand scraps"] = sk & ~drop; drop |= sk

# ---------------------------------------------------------------- 3. strays (opened up, so the crevices cannot hide them)
ok = np.flatnonzero(solid & ~drop)
tree = cKDTree(Po[ok])
k = int(opt.get("k", 8))
dk = tree.query(Po, k=k + 1)[0][:, -1]
lim = float(opt.get("stray", 0.022))
st = (dk > lim + 1.5 * sig) & (group != "head")
why["strays"] = st & ~drop; drop |= st
# see-through haze has no surface to belong to: keep it only where it sits in a dense neighbourhood
hz = (~solid) & (dk > 0.012 + sig) & (group != "head")
why["haze"] = hz & ~drop; drop |= hz

# ---------------------------------------------------------------- 4. heal the flanks
# --heal y0,y1: between these heights the sides of the trunk were hidden behind the arms, and what the
# capture guessed there is speckled with arm colour and shadow. Cutting it would open holes, so those
# splats are kept and repainted with what the cloth looks like just round the corner.
# --healcrotch y0,y1: the same for the insides of the thighs.
heal = np.zeros(N, bool); new_rgb = np.zeros((N, 3)); new_r = np.zeros(N)
cx = np.median(P[:, 0])
rgbn = spz.load(src + "_night.spz")["rgb"]


def repaint(part, y0, y1, zone_side, good_side, squash):
    """Repaint the odd-coloured splats of `part` in the zone from the seen cloth beside it."""
    tr = part & ~drop & (P[:, 1] > y0 - 0.05) & (P[:, 1] < y1 + 0.05)
    good = np.flatnonzero(tr & solid & good_side)
    zone = np.flatnonzero(tr & zone_side & (P[:, 1] > y0) & (P[:, 1] < y1))
    if len(good) < 200 or not len(zone): return
    nn = cKDTree(P[good] * squash).query(P[zone] * squash, k=24)[1]          # same height, same face (front/back)
    med = np.median(rgb[good][nn], 1)
    bad = np.abs(rgb[zone] - med).sum(1) > float(opt.get("tol", 0.22))
    ids = zone[bad]; heal[ids] = True
    # keep a little of each splat's own shading so the repaint is not flat
    lum = rgb[ids].mean(1, keepdims=True) / np.maximum(med[bad].mean(1, keepdims=True), 1e-3)
    new_rgb[ids] = med[bad] * np.clip(lum, 0.85, 1.1)
    new_r[ids] = np.median(rgbn[good][nn[bad]][:, :, 0], 1)


lat = np.abs(P[:, 0] - cx)
if "heal" in opt:        # the flanks, hidden behind the arms
    y0, y1 = map(float, opt["heal"].split(",")); side_w = float(opt.get("side", 0.13))
    repaint(group == "trunk", y0, y1, lat >= side_w, lat < side_w, [0.35, 1.0, 1.0])
if "healcrotch" in opt:  # the insides of the thighs, hidden behind each other
    y0, y1 = map(float, opt["healcrotch"].split(",")); in_w = float(opt.get("inner", 0.085))
    legs = np.isin(group, ["legL", "legR"]) | (dom == bi["hips"])
    repaint(legs, y0, y1, lat < in_w, lat >= in_w, [0.5, 1.0, 1.0])
if heal.any(): why["(repainted)"] = heal

print(f"{name}: {N} splats, dropping {int(drop.sum())} ({100 * drop.mean():.2f}%), repainting {int(heal.sum())}")
for kname, m in why.items():
    if m.sum(): print(f"  {kname:16s} {int(m.sum()):6d}")

# ---------------------------------------------------------------- review: opened up, before | after | what went (red)
box = [-1.15, 1.15, -0.05, 2.0, -0.6, 0.6]
bg = (0.16, 0.16, 0.18)
S = int(opt.get("S", 330))
rows = []
for lk in ["z-", "z+"]:
    a = ortho.render(Po, rgb, al, sig, lk, box=box, S=S, bg=bg)
    Pk = Po.copy(); Pk[drop] = 1e3
    rgb2 = rgb.copy()
    if heal.any(): rgb2[heal] = new_rgb[heal]
    b_ = ortho.render(Pk, rgb2, al, sig, lk, box=box, S=S, bg=bg)
    red = np.tile(np.array([[1.0, 0.1, 0.1]]), (N, 1)); Pr = Po.copy(); Pr[~drop] = 1e3
    c = ortho.render(Pr, red, np.maximum(al, 0.6), np.maximum(sig, 0.004), lk, box=box, S=S, bg=bg)
    rows.append(np.concatenate([a, b_, c], 1))
ortho.save(f"{dbg}/clean_{name}.png", np.concatenate(rows, 0))
print("wrote", f"{dbg}/clean_{name}.png")

if "dry" in opt: sys.exit(0)
keep = ~drop
for ext in [".spz", "_night.spz"]:
    header, blocks = spz.raw_blocks(src + ext)
    blocks = [b.copy() for b in blocks]
    if heal.any():
        ids = np.flatnonzero(heal)
        if ext == ".spz": blocks[2][ids] = spz.colour_bytes(new_rgb[ids])
        else:
            nr = rgbn[ids].copy(); nr[:, 0] = new_r[ids]          # night file: red is albedo x occlusion, the rest is the normal
            blocks[2][ids, 0] = spz.colour_bytes(nr)[:, 0]
    spz.save(base + ext, header, [b[keep] for b in blocks])
raw[keep].tofile(base + ".skin.bin")
rig["splats"] = int(keep.sum()); rig["cleaned"] = int(drop.sum())
json.dump(rig, open(base + ".rig.json", "w"), indent=1)
print("wrote", base, "|", int(keep.sum()), "splats")
