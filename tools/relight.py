"""Night bake: turn captured (lit) gaussian splats into one lights-off world.

The captured colours are albedo x whatever light was on during the scan. This
script pulls those apart and rebuilds the lighting from scratch. Every splat in
the scene file is loaded into one shared room frame and treated as a single
world, so repairs, shadows and light all carry across the seams between them.

  0. repair     -- cut out reconstruction debris, press sagging ceilings and
                   bulging walls back onto their planes.
  1. de-light   -- estimate the captured illumination as a smooth 3D field and
                   divide it out, leaving a per-splat surface value (albedo).
  2. kill       -- light fixtures and windows are forced to dead/dark values
                   instead of being treated as bright surfaces.
  3. occlusion  -- a voxel density grid gives ambient occlusion and shadows.
  4. re-light   -- surviving emitters (monitor screens, small lamps) light every
                   splat with distance falloff, facing and traced shadows.

Nothing is graded here. Each output .spz stores three *layers* in its colour
channels, which the viewer's shader turns into colour at runtime:

    R = albedo x ambient occlusion      (tinted red -> the darkness itself)
    G, B = light from the emitters mapped to that channel (sqrt encoded)

Keeping them separate means ambient level, emitter brightness and per-emitter
flicker stay live controls rather than being burnt in.

usage: python -I tools/relight.py scenes/<scene>.json

Traced terms (occlusion, per-emitter irradiance) are cached at the scene's
"cache" path and reused while the repaired geometry is unchanged.
"""
import json
import os
import sys
import time

import numpy as np
import scipy.ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spz  # noqa: E402

SCENE = json.load(open(sys.argv[1]))
CACHE = SCENE.get("cache")
rng = np.random.default_rng(7)
BOUNCE = 0.012   # unshadowed fill from each screen, as a fraction of its direct light
SHEEN = 0.16     # minimum reflectance toward emitter light (black plastic still glints)
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
ANG = np.radians(SCENE["room_angle_deg"])
U = np.array([np.cos(ANG), 0, -np.sin(ANG)], np.float32)
V = np.array([np.sin(ANG), 0, np.cos(ANG)], np.float32)

t0 = time.time()
def log(*a):
    print(f"[{time.time() - t0:6.1f}s]", *a, flush=True)

# --------------------------------------------------------------------------
# Scene entries written in a capture's own frame ("frame": "<splat name>") are
# converted to the room frame here, using that splat's alignment. Everything
# below this point only ever sees room-frame numbers.
# --------------------------------------------------------------------------
ALIGN = {sp["name"]: sp["align"] for sp in SCENE["splats"] if "align" in sp}

def _to_room(frame, uc, vc):
    al = ALIGN[frame]
    turn = np.radians(al["yaw_deg"])
    c, s = round(np.cos(turn)), round(np.sin(turn))
    assert s == 0, "capture-frame entries assume the capture is turned by 0 or 180 degrees"
    return al["to"]["u"] + c * (uc - al["anchor"]["u"]), al["to"]["v"] + c * (vc - al["anchor"]["v"])

def _box(frame, b):
    (u0, v0), (u1, v1) = _to_room(frame, b[0], b[4]), _to_room(frame, b[1], b[5])
    return [min(u0, u1), max(u0, u1), b[2], b[3], min(v0, v1), max(v0, v1)]

def _pt(frame, p):
    uu, vv = _to_room(frame, p[0], p[-1])
    return [uu, vv] if len(p) == 2 else [uu, p[1], vv]

for key in ("remove", "clone", "despeckle", "flatten", "press", "dead_lights", "windows", "locally_lit", "lamps", "ceiling_patches", "walk"):
    for e in SCENE.get(key, []):
        fr = e.pop("frame", None)
        if not fr:
            continue
        e["was_frame"] = fr
        for k in ("box", "even"):
            if k in e:
                e[k] = _box(fr, e[k])
        if "except" in e:
            e["except"] = [_box(fr, b) for b in e["except"]]
        if "from" in e:
            e["from"] = _box(fr, e["from"])
        for k in ("pivot", "fade_from", "fade_to"):
            if k in e:
                e[k] = _pt(fr, e[k])
        if "match" in e and isinstance(e["match"], list):
            e["match"] = _box(fr, e["match"])
        if "tiles" in e:
            (u0, v0) = _to_room(fr, 0.0, 0.0)
            e["tiles"] = [[_to_room(fr, t[0], t[2])[0] - u0, t[1], _to_room(fr, t[0], t[2])[1] - v0] for t in e["tiles"]]
        if "center" in e:
            e["center"] = _pt(fr, e["center"])
        if "points" in e:
            e["points"] = [_pt(fr, p) for p in e["points"]]
        if key == "press" and e["axis"] != "y":
            e["to"] = _to_room(fr, e["to"], e["to"])["uv".index(e["axis"])]
        if key == "walk":
            (u0, v0), (u1, v1) = _to_room(fr, e["u"][0], e["v"][0]), _to_room(fr, e["u"][1], e["v"][1])
            e["u"], e["v"] = sorted([u0, u1]), sorted([v0, v1])

# what the viewer needs to know about the world: its frame and where one may walk
if "world" in SCENE:
    def _world(c):
        return [round(float(x), 3) for x in (c[0] * U + c[2] * V + np.array([0, c[1], 0]))]
    json.dump({"room_angle_deg": SCENE["room_angle_deg"],
               "lamps": [{"name": l["name"], "center": _world(l["center"]), "radius": l["radius"]} for l in SCENE.get("lamps", [])],
               "walk": [{"name": w["name"], "u": [round(x, 3) for x in w["u"]], "v": [round(x, 3) for x in w["v"]]} for w in SCENE.get("walk", [])]},
              open(SCENE["world"], "w"), indent=2)

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

# --------------------------------------------------------------------------
# Load every splat into one set of arrays, in room-frame coordinates (u, y, v)
# --------------------------------------------------------------------------
parts = []
for i, sp in enumerate(SCENE["splats"]):
    d = spz.load(sp["source"])
    R = spz.quat_to_mat(d["rot"])                                  # columns = gaussian axes (world)
    sc = np.exp(d["log_scale"])
    nrm = R[np.arange(d["n"]), :, np.argmin(sc, 1)]                # thinnest axis = surface normal
    # how far each gaussian reaches (1 sigma) along the room axes u, y, v
    Rr = np.einsum("ka,nab->nkb", np.stack([U, np.array([0, 1, 0], np.float32), V]), R)
    reach = np.sqrt(np.einsum("nkb,nb->nk", Rr * Rr, sc * sc))
    parts.append(dict(
        P=np.stack([d["pos"] @ U, d["pos"][:, 1], d["pos"] @ V], 1),
        Nn=np.stack([nrm @ U, nrm[:, 1], nrm @ V], 1),
        rgb=np.clip(d["rgb"], 0, 1), alpha=d["alpha"], scales=sc, reach=reach, rot=d["rot"][:, :3].copy(),
        owner=np.full(d["n"], i, np.int8),
    ))
    sp["n_src"], sp["frac_bits"] = d["n"], d["frac_bits"]
    log(f"loaded '{sp['name']}': {d['n']} splats")
    del d, R, Rr
cat = lambda k: np.concatenate([p[k] for p in parts])
P, normal, rgb, alpha, scales, owner, reach, rot0 = (cat(k) for k in ("P", "Nn", "rgb", "alpha", "scales", "owner", "reach", "rot"))
del parts
N0 = len(P)
lum = rgb @ LUMA
names = [sp["name"] for sp in SCENE["splats"]]

def in_box(b, pts=None):
    p = P if pts is None else pts
    return (p[:, 0] > b[0]) & (p[:, 0] < b[1]) & (p[:, 1] > b[2]) & (p[:, 1] < b[3]) & (p[:, 2] > b[4]) & (p[:, 2] < b[5])

def of_splat(spec):
    """Mask for an optional "splat": name restriction on a scene entry."""
    return owner == names.index(spec["splat"]) if "splat" in spec else np.ones(len(P), bool)

# --------------------------------------------------------------------------
# 0. Repair
# --------------------------------------------------------------------------
# Debris (floaters, "melted" geometry, door leaves standing in an open doorway)
# is cut before anything else, so it neither renders nor casts shadows. A cut
# may carry a colour match, for debris that rests on real objects and can only
# be told apart by tone, and exception boxes for real things inside empty air.
# "by_extent": k makes a cut size-aware: a splat goes if it *reaches* into the box
# (centre +/- k sigma), not only if its centre is inside. Badly constrained
# regions are full of long needles anchored in a wall and stabbing across the
# room; flat wall and floor splats are thin along their normal and survive.
keep = np.ones(N0, bool)
for cut in SCENE.get("remove", []):
    if "by_extent" in cut:
        b, k = cut["box"], cut["by_extent"]
        hit = np.ones(N0, bool)
        for ax in range(3):
            hit &= (P[:, ax] + k * reach[:, ax] > b[2 * ax]) & (P[:, ax] - k * reach[:, ax] < b[2 * ax + 1])
        hit &= of_splat(cut)
    else:
        hit = in_box(cut["box"]) & of_splat(cut)
    for ex in cut.get("except", []):
        hit &= ~in_box(ex)
    if "match" in cut:
        mt = cut["match"]
        hit &= (lum > mt["lum"][0]) & (lum < mt["lum"][1]) & (rgb[:, 0] - rgb[:, 2] > mt.get("min_warmth", -1))
        if "max_chroma" in mt:
            hit &= (rgb.max(1) - rgb.min(1)) < mt["max_chroma"]
        if "min_size" in mt:
            hit &= scales.max(1) > mt["min_size"]
    keep &= ~hit
    log(f"removed '{cut['name']}': {hit.sum()} splats")

# Despeckle. A surface filmed from one side is built of layers; the layers that
# were hidden behind the front one were never constrained and carry junk colour.
# Seen from the other side they are in front, and the wall turns to confetti.
# Within each small cell, splats whose colour is far from the cell's own colour
# (relative to how varied that cell honestly is) are dropped; a second pass
# re-estimates the cell colour without them. Detailed areas have high variance
# and so keep their detail.
for ds in SCENE.get("despeckle", []):
    sel = np.flatnonzero(keep & of_splat(ds) & (in_box(ds["box"]) if "box" in ds else True)
                         & ~np.any([in_box(bx) for bx in ds.get("except", [])] or [np.zeros(N0, bool)], 0))
    ijk = np.floor(P[sel] / ds.get("cell", 0.12)).astype(np.int64)
    key = (ijk[:, 0] + 4096) * (1 << 26) + (ijk[:, 1] + 4096) * (1 << 13) + (ijk[:, 2] + 4096)
    _, inv = np.unique(key, return_inverse=True)
    K = inv.max() + 1
    c = rgb[sel].astype(np.float64)
    w = np.ones(len(sel))
    for _ in range(2):
        n = np.maximum(np.bincount(inv, w, K), 1e-9)
        mean = np.stack([np.bincount(inv, w * c[:, a], K) for a in range(3)], 1) / n[:, None]
        dist = np.linalg.norm(c - mean[inv], axis=1)
        spread = np.sqrt(np.bincount(inv, w * dist ** 2, K) / n)
        bad = dist > np.maximum(ds.get("min_dist", 0.16), ds.get("k", 2.2) * spread[inv])
        w = (~bad).astype(np.float64)
    few = np.bincount(inv, minlength=K)[inv] < ds.get("min_count", 6)       # too few to judge
    bad &= ~few
    keep[sel[bad]] = False
    log(f"despeckle '{ds['name']}': dropped {bad.sum()} of {len(sel)} splats")

P, normal, rgb, alpha, scales, owner, lum, rot0 = (a[keep] for a in (P, normal, rgb, alpha, scales, owner, lum, rot0))
del reach
N = len(P)
moved = np.zeros(N, bool)
reshaped = np.zeros(N, bool)             # splats rebuilt as flat discs (see "press")
recoloured = np.zeros(N, bool)           # splats whose captured colour was smoothed
new_rot = np.zeros((N, 3), np.uint8)
tone_fixes = []          # (weight, reference mask): evened out once albedo and light exist
WORLD_AXES = np.stack([U, np.array([0, 1, 0], np.float32), V])     # room axes u, y, v in world xyz
src_row = np.flatnonzero(keep)           # which source-file row each splat came from

# Texture reuse. Where a surface was never captured properly there is nothing
# to repair, but the same building has plenty of the same wall, floor, ceiling
# and door captured well a few metres away. A clone copies every splat in a
# source box to one or more new places ("tiles": shifts [du, dy, dv]),
# optionally turned about a vertical pivot first, so a ruined stretch can be
# rebuilt out of real captured texture instead of smoothed colour.
extra = {k: [] for k in ("P", "normal", "rgb", "alpha", "scales", "owner", "lum", "rot0", "src", "turned", "recol")}
for cl in SCENE.get("clone", []):
    src = np.flatnonzero(in_box(cl["from"]) & of_splat(cl))
    turn = np.radians(cl.get("turn_deg", 0))
    c_, s_ = np.cos(turn), np.sin(turn)
    Rm = np.array([[c_, 0, -s_], [0, 1, 0], [s_, 0, c_]], np.float32)        # acts on (u, y, v)
    pivot = np.array([cl["pivot"][0], 0, cl["pivot"][1]], np.float32) if "pivot" in cl else np.zeros(3, np.float32)
    # "shrink": [su, sy, sv] scales the copy about the centre of its source box before anything else
    # (and its splats by sy), so a square metre of plain wall becomes a small, dense, flat plate.
    base = P[src]
    if "shrink" in cl:
        b_ = cl["from"]
        c0 = np.array([(b_[0] + b_[1]) / 2, (b_[2] + b_[3]) / 2, (b_[4] + b_[5]) / 2], np.float32)
        base = c0 + (base - c0) * np.array(cl["shrink"], np.float32)
    Pp = (base - pivot) @ Rm.T + pivot
    # The captures are not metric: the same door is 2.3 m tall at one end of the
    # corridor and 2.0 m at the other. "y_scale" squashes a copy about the floor
    # so a door or wall borrowed from a taller stretch fits where it is going.
    if "y_scale" in cl:
        y_floor = cl.get("y_floor", -0.06)
        Pp[:, 1] = y_floor + (Pp[:, 1] - y_floor) * cl["y_scale"]
    Nn = normal[src] @ Rm.T
    rb = rot0[src]
    if cl.get("turn_deg", 0):
        Rw = (WORLD_AXES.T @ Rm @ WORLD_AXES).astype(np.float64)
        rb = spz.mat_to_quat_bytes(Rw[None] @ spz.quat_to_mat(rb).astype(np.float64))
    # "match": tint the copy toward the colour of a reference box at the place it
    # is going; with fade_from/fade_to the tint (and an optional height ramp,
    # dy_ramp) eases off along that line, so both ends of the copy meet their
    # neighbours without a step in tone or level.
    # "gain": the same tint given outright as [r, g, b], for when the place the
    # copy is going has nothing left worth measuring.
    gain = None
    if "gain" in cl:
        gain = np.array(cl["gain"], np.float32)
    elif "match" in cl:
        ref = in_box(cl["match"]) & of_splat(cl)
        gain = np.clip(rgb[ref].mean(0) / np.maximum(rgb[src].mean(0), 1e-3), 0.6, 1.8)
    for t in cl["tiles"]:
        Pt = Pp + np.array(t, np.float32)
        f = np.zeros(len(src), np.float32)
        if "fade_from" in cl:
            a = np.array([cl["fade_from"][0], cl["fade_from"][1]], np.float32)
            dvec = np.array([cl["fade_to"][0], cl["fade_to"][1]], np.float32) - a
            f = np.clip(((Pt[:, [0, 2]] - a) @ dvec) / (dvec @ dvec), 0, 1)
        if "dy_ramp" in cl:
            Pt[:, 1] += cl["dy_ramp"][0] + (cl["dy_ramp"][1] - cl["dy_ramp"][0]) * f
        col = rgb[src] if gain is None else np.clip(rgb[src] * gain[None] ** (1 - f)[:, None], 0, 1)
        # "paint": {"rows": [...], "palette": {char: [r, g, b]}, "left": "v+"|"v-"} colours each copied
        # splat from a small character bitmap laid over the copy (rows top to bottom; "left" = which
        # end of v, in the entry's own frame, is the picture's left edge). With "shrink" this makes
        # signs out of real wall.
        if "paint" in cl:
            pt = cl["paint"]; rows = pt["rows"]
            vv = Pt[:, 2]; yy = Pt[:, 1]
            left_max = (pt.get("left", "v+") == "v+") != (cl.get("was_frame") == "hall")      # hall v runs the other way
            x = (vv.max() - vv) / max(float(np.ptp(vv)), 1e-6) if left_max else (vv - vv.min()) / max(float(np.ptp(vv)), 1e-6)
            yn = (yy.max() - yy) / max(float(np.ptp(yy)), 1e-6)
            ci = np.clip((x * len(rows[0])).astype(int), 0, len(rows[0]) - 1); ri = np.clip((yn * len(rows)).astype(int), 0, len(rows) - 1)
            grid = np.array([[pt["palette"][ch] for ch in row] for row in rows], np.float32)
            col = grid[ri, ci]
        extra["P"].append(Pt); extra["normal"].append(Nn)
        extra["rot0"].append(rb); extra["src"].append(src_row[src])
        extra["turned"].append(np.full(len(src), bool(cl.get("turn_deg", 0)) or "shrink" in cl))
        extra["recol"].append(np.full(len(src), gain is not None or "paint" in cl))
        extra["rgb"].append(col); extra["lum"].append(col @ LUMA)
        for k, arr in (("alpha", alpha), ("scales", scales), ("owner", owner)):
            extra[k].append(np.clip(arr[src] * cl["shrink"][1], cl.get("min_sigma", 0.0), cl.get("max_sigma", 1e9)) if k == "scales" and "shrink" in cl else arr[src])   # min/max_sigma: round blobs, no needles (the viewer snaps far-away centres to ~1.5 cm, so a plate needs blobs that bridge that)
    log(f"clone '{cl['name']}': {len(src)} splats x {len(cl['tiles'])}")
if extra["P"]:
    n_new = sum(len(a) for a in extra["P"])
    P = np.concatenate([P] + extra["P"]); normal = np.concatenate([normal] + extra["normal"])
    rgb = np.concatenate([rgb] + extra["rgb"]); alpha = np.concatenate([alpha] + extra["alpha"])
    scales = np.concatenate([scales] + extra["scales"]); owner = np.concatenate([owner] + extra["owner"])
    lum = np.concatenate([lum] + extra["lum"]); rot0 = np.concatenate([rot0] + extra["rot0"])
    src_row = np.concatenate([src_row] + extra["src"])
    moved = np.concatenate([moved, np.ones(n_new, bool)])
    reshaped = np.concatenate([reshaped, np.concatenate(extra["turned"])])
    recoloured = np.concatenate([recoloured, np.concatenate(extra["recol"])])
    new_rot = np.concatenate([new_rot, np.concatenate(extra["rot0"])])
    N = len(P)
del extra

# Lay splats flat into the surface they belong to. A capture filmed walking one
# way reconstructs walls, floors and ceilings out of long needles pointing back
# along the camera rays: crisp from where it was filmed, an explosion of shards
# from anywhere else. Wherever the splats in a small cell lie in a plane, each
# one's covariance is projected into that plane (same colour, same footprint
# seen head-on, no reach along the normal) and its centre pulled onto the plane.
# Cells that are not flat -- a tree, a chair, a corner -- are left alone.
for fl in SCENE.get("flatten", []):
    sel = np.flatnonzero(of_splat(fl) & ~np.any([in_box(b) for b in fl.get("except", [])] or [np.zeros(N, bool)], 0))
    cellsz = fl.get("cell", 0.3)
    ijk = np.floor(P[sel] / cellsz).astype(np.int64)
    key = (ijk[:, 0] + 4096) * (1 << 26) + (ijk[:, 1] + 4096) * (1 << 13) + (ijk[:, 2] + 4096)
    uniq, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    K = len(uniq)
    mean = np.stack([np.bincount(inv, P[sel][:, a], K) for a in range(3)], 1) / cnt[:, None]
    dP = P[sel] - mean[inv]
    # this is a building: surfaces face along u, y or v. A cell is a surface if
    # its splats are much thinner along one of those axes than along the others.
    var = np.stack([np.bincount(inv, dP[:, a] ** 2, K) for a in range(3)], 1) / cnt[:, None]
    thin = np.argmin(var, 1)
    vs = np.sort(var, 1)
    flat = (cnt >= fl.get("min_count", 12)) & (np.sqrt(vs[:, 0]) < fl.get("max_thickness", 0.06))         & (vs[:, 0] < fl.get("planarity", 0.35) * vs[:, 1])
    ok = flat[inv]
    idx = sel[ok]
    n_room = np.eye(3, dtype=np.float32)[thin[inv[ok]]]            # plane normal, room frame
    # pull the centre most of the way onto the plane
    off = (dP[ok] * n_room).sum(1, keepdims=True)
    P[idx] -= fl.get("pull", 0.85) * off * n_room
    # project each covariance into the plane and rebuild the gaussian from it
    n_w = n_room @ WORLD_AXES
    STEP = 200_000
    for a in range(0, len(idx), STEP):
        ii = idx[a:a + STEP]
        R = spz.quat_to_mat(rot0[ii]).astype(np.float64)
        B = R * scales[ii][:, None, :]
        nw = n_w[a:a + STEP].astype(np.float64)
        Bp = B - nw[:, :, None] * np.einsum("na,nab->nb", nw, B)[:, None, :]
        l2, e2 = np.linalg.eigh(Bp @ Bp.transpose(0, 2, 1))             # [0] ~ 0 along the normal
        e2[:, :, 0] = np.cross(e2[:, :, 1], e2[:, :, 2])                 # right-handed, exact normal
        sc2 = np.sqrt(np.maximum(l2, 0))
        sc2[:, 0] = 0.003
        sc2[:, 1:] = np.clip(sc2[:, 1:], 0.004, fl.get("max_scale", 0.12))
        scales[ii] = sc2.astype(np.float32)
        new_rot[ii] = spz.mat_to_quat_bytes(e2)
    normal[idx] = n_room
    moved[idx] = True
    reshaped[idx] = True
    log(f"flatten '{fl['name']}': {len(idx)} of {len(sel)} splats laid into {int(flat.sum())} flat cells of {K}")

# Where debris hung from a ceiling, the ceiling itself was dragged down into a
# funnel. Press that sag back up to the level of the ceiling around it.
for patch in SCENE.get("ceiling_patches", []):
    r = np.hypot(P[:, 0] - patch["center"][0], P[:, 2] - patch["center"][1])
    Rad = patch["radius"]
    slab = P[:, 1] > patch["above_y"]
    ring = slab & (r > Rad) & (r < Rad + 0.3)
    level = np.percentile(P[ring, 1], 15)
    w = np.where(slab, 1 - smoothstep(0.55 * Rad, Rad, r), 0).astype(np.float32)
    lift = w * np.maximum(level - P[:, 1], 0)
    sag = lift > 0.004
    P[sag, 1] += lift[sag] + rng.uniform(0, 0.012, sag.sum()).astype(np.float32)
    normal[w > 0.3] = (0, 1, 0)
    moved |= sag
    tone_fixes.append((w, ring))
    log(f"ceiling patch '{patch['name']}': pressed {sag.sum()} splats up to y={level:.3f}")

# Bulges, smears and warped surfaces: everything inside a box is pressed flat
# onto a plane (axis 0 = u, 1 = y, 2 = v). Badly reconstructed surfaces are made
# of long needle-shaped splats pointing every way, so moving them is not enough:
# each pressed splat is rebuilt as a small disc lying in the plane. "smooth"
# additionally pulls each splat's colour toward the local colour of the surface
# (random-coloured debris becomes plain wall; real features bigger than a
# hand-span survive). "even" blends night tone toward a clean reference box.
for pr in SCENE.get("press", []):
    ax = "uyv".index(pr["axis"])
    hit = in_box(pr["box"]) & of_splat(pr)
    P[hit, ax] = pr["to"] + rng.uniform(-0.008, 0.008, hit.sum()).astype(np.float32)
    if "stretch_top_to" in pr and hit.any():
        # a wall that came out short (its floor was misjudged as higher than it is):
        # scale it up from the floor until its top reaches the given height
        top = np.percentile(P[hit, 1], 98)
        k = max(1.0, (pr["stretch_top_to"] + 0.05) / (top + 0.05))
        P[hit, 1] = -0.05 + (P[hit, 1] + 0.05) * k
        log(f"   stretched x{k:.2f} (top was y={top:.2f})")
    nvec = np.zeros(3, np.float32); nvec[ax] = 1
    normal[hit] = nvec
    moved |= hit

    # disc in the plane: radius from the splat's own footprint, clamped
    ss = np.sort(scales[hit], 1)
    r = np.clip(np.sqrt(ss[:, 1] * ss[:, 2]), pr.get("min_radius", 0.010), pr.get("max_radius", 0.07))
    scales[hit] = np.stack([r, r, np.full_like(r, 0.004)], 1)
    t1, t2 = (WORLD_AXES[k] for k in range(3) if k != ax)
    n_w = np.cross(t1, t2)
    new_rot[hit] = spz.mat_to_quat_bytes(np.stack([t1, t2, n_w], 1)[None].astype(np.float64))[0]
    reshaped |= hit

    if pr.get("smooth", 0) > 0 and hit.any():
        CELL = 0.25
        a2, b2 = (P[hit][:, k] for k in range(3) if k != ax)
        ia = ((a2 - a2.min()) / CELL).astype(int); ib = ((b2 - b2.min()) / CELL).astype(int)
        shp = (ia.max() + 1, ib.max() + 1)
        cell = ia * shp[1] + ib
        order = np.argsort(cell)
        starts = np.flatnonzero(np.r_[True, cell[order][1:] != cell[order][:-1]])
        ends = np.r_[starts[1:], len(order)]
        med = np.zeros((shp[0] * shp[1], 3), np.float32); have = np.zeros(shp[0] * shp[1], np.float32)
        col = rgb[hit][order]
        for s0, s1 in zip(starts, ends):
            med[cell[order[s0]]] = np.median(col[s0:s1], 0); have[cell[order[s0]]] = 1
        med = med.reshape(*shp, 3); have = have.reshape(shp)
        wsum = np.maximum(ndi.gaussian_filter(have, 0.8), 1e-4)
        med = np.stack([ndi.gaussian_filter(med[..., c] * have, 0.8) / wsum for c in range(3)], -1)
        coords = [(a2 - a2.min()) / CELL - 0.5, (b2 - b2.min()) / CELL - 0.5]
        local = np.stack([ndi.map_coordinates(med[..., c], coords, order=1, mode="nearest") for c in range(3)], 1)
        rgb[hit] += pr["smooth"] * (local - rgb[hit])
        recoloured |= hit

    if pr.get("even"):
        ref = in_box(pr["even"]) & ~hit
        tone_fixes.append((hit.astype(np.float32) * pr.get("even_strength", 0.8), ref))
    log(f"press '{pr['name']}': {hit.sum()} splats onto {pr['axis']}={pr['to']:.2f}")
lum = rgb @ LUMA

u, y, v = P[:, 0], P[:, 1], P[:, 2]
normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-9
ssort = np.sort(scales, 1)
flatness = 1.0 - ssort[:, 0] / (ssort[:, 1] + 1e-9)  # 1 = disc, 0 = ball
area = 2.0 * np.pi * ssort[:, 1] * ssort[:, 2]

def write_splat(i, sp, path, colour=None):
    """Write splat i back out through the repairs; colour=None keeps the captured colours."""
    mine = owner == i
    header, blocks = spz.raw_blocks(sp["source"])
    rows = src_row[mine] - sum(s["n_src"] for s in SCENE["splats"][:i])
    blocks = [b[rows] for b in blocks]
    if colour is not None:
        blocks[2] = colour
    elif recoloured[mine].any():
        rc = recoloured[mine]
        blocks[2][rc] = spz.colour_bytes(rgb[mine][rc])
    rs = reshaped[mine]
    if rs.any():
        blocks[3][rs] = spz.scale_bytes(np.log(scales[mine][rs]))
        blocks[4][rs] = new_rot[mine][rs]
    mv = moved[mine]
    if mv.any():
        Pm = P[mine][mv]
        world = np.outer(Pm[:, 0], U) + np.outer(Pm[:, 2], V)
        world[:, 1] = Pm[:, 1]
        blocks[0][mv] = spz.pos_bytes(world, sp["frac_bits"])
    spz.save(path, header, blocks)
    log(f"wrote {path}: {mine.sum()} splats ({mv.sum()} moved or cloned)")

# The repaired geometry in its captured colours: the "lights on" half of the
# before/after, and the way to judge repairs without waiting for the light
# trace (--preview stops here).
for i, sp in enumerate(SCENE["splats"]):
    if "daylight" in sp:
        write_splat(i, sp, sp["daylight"])
if "--preview" in sys.argv:
    sys.exit(0)

geom_sig = float(P.sum(dtype=np.float64))
cached = dict(np.load(CACHE)) if CACHE and os.path.exists(CACHE) else None
if cached is not None and (len(cached["ao"]) != N or float(cached["geom_sig"]) != geom_sig):
    log("cache does not match this geometry -- retracing")
    cached = None

# --------------------------------------------------------------------------
# Emitters that survive the night
# --------------------------------------------------------------------------
emitters = []
emissive = np.zeros(N, bool)

# Screens: find each panel's surface and put sample points just off the glass.
for mon in SCENE.get("monitors", []):
    b = mon["box"]
    box = in_box(b)
    glow = box & (rgb[:, 2] > rgb[:, 0] * 1.12) & (lum > 0.06)
    # screen surface v = f(u): a parabola (handles curved panels) through the
    # per-column median depth. Fitting columns rather than raw splats keeps a
    # densely captured half from deciding where a sparsely captured half sits.
    edges = np.arange(b[0], b[1] + 1e-6, 0.08)
    cu, cv = [], []
    for e0, e1 in zip(edges[:-1], edges[1:]):
        col = glow & (u >= e0) & (u < e1) & (y > b[2] + 0.1) & (y < b[3] - 0.1)
        if col.sum() >= 40:
            hist, he = np.histogram(v[col], bins=np.arange(b[4], b[5] + 0.02, 0.02))
            k = np.argmax(np.convolve(hist, [1, 1, 1], "same"))      # densest depth = the glass
            near = col & (np.abs(v - (he[k] + 0.01)) < 0.04)
            cu.append(np.median(u[near])); cv.append(np.median(v[near]))
    coef = np.polyfit(cu, cv, 2)
    on = glow & (np.abs(v - np.polyval(coef, u)) < 0.035)
    u0, u1 = np.percentile(u[on], [1.5, 98.5])
    y0, y1 = np.percentile(y[on], [3, 97])
    rect = box & (u > u0 - 0.01) & (u < u1 + 0.01) & (y > y0 - 0.01) & (y < y1 + 0.01)
    depth = v - np.polyval(coef, u)          # + is behind the glass
    # the glass itself, plus anything screen-coloured hovering just off it: parts of
    # a screen that were half hidden during capture reconstruct as a loose cloud
    shell = rect & ((np.abs(depth) < 0.045) | (glow & (depth > -0.11) & (depth < 0.06)))
    us = u0 + (np.arange(mon["samples"]) + 0.5) / mon["samples"] * (u1 - u0)
    slope = np.polyval(np.polyder(coef), us)
    n_uv = np.stack([slope, -np.ones_like(slope)], 1)
    n_uv /= np.linalg.norm(n_uv, axis=1, keepdims=True)
    pts = np.stack([us + n_uv[:, 0] * 0.07, np.full_like(us, (y0 + y1) / 2), np.polyval(coef, us) + n_uv[:, 1] * 0.07], 1)
    area_m2 = (u1 - u0) * (y1 - y0)
    emitters.append(dict(
        name=mon["name"], kind="screen", power=mon["power"], mask=shell,
        points=pts.astype(np.float32), normals=np.stack([n_uv[:, 0], np.zeros(len(us)), n_uv[:, 1]], 1).astype(np.float32),
        per_sample=area_m2 / mon["samples"], end_margin=0.06, range=mon.get("range", 14.0),
        bounce=BOUNCE * area_m2, center=np.array([(u0 + u1) / 2, (y0 + y1) / 2, np.polyval(coef, (u0 + u1) / 2)], np.float32),
        value=np.clip(0.36 + 0.62 * lum[shell], 0, 0.88),
    ))
    emissive |= shell
    log(f"screen '{mon['name']}': {shell.sum()} splats, u {u0:.2f}..{u1:.2f}  y {y0:.2f}..{y1:.2f}  area {area_m2:.2f} m2")

# Lamps: a cluster of small lights treated as one soft omnidirectional source
# (e.g. a string of fairy lights). Its bright, saturated splats are the bulbs.
for lamp in SCENE.get("lamps", []):
    c = np.array(lamp["center"], np.float32)
    near = (np.linalg.norm((P - c) * np.array([1, lamp.get("y_squash", 1.0), 1], np.float32), axis=1) < lamp["radius"]) & of_splat(lamp)
    chroma = rgb.max(1) - rgb.min(1)
    bulbs = near & (chroma > lamp.get("min_chroma", 0.30)) & (lum > lamp.get("min_lum", 0.30))         & (scales.max(1) < lamp.get("max_bulb_size", 0.02))
    pts = np.array(lamp["points"], np.float32)
    emitters.append(dict(
        name=lamp["name"], kind="lamp", power=lamp["power"], mask=bulbs,
        points=pts, normals=None, per_sample=1.0 / len(pts), end_margin=lamp["radius"] * 0.9,
        range=lamp.get("range", 9.0), bounce=0.0, center=c, near=near,
        value=np.clip(lamp.get("bulb_base", 0.42) + 0.5 * lum[bulbs], 0, 0.9),
    ))
    emissive |= bulbs
    log(f"lamp '{lamp['name']}': {bulbs.sum()} bulb splats of {near.sum()} nearby")

# --------------------------------------------------------------------------
# 1. De-light: divide out the captured illumination
# --------------------------------------------------------------------------
VOX_L = 0.06
lo = P.min(0) - 0.3
dims_l = np.ceil((P.max(0) + 0.3 - lo) / VOX_L).astype(int)
flat_l = np.ravel_multi_index(np.clip(((P - lo) / VOX_L).astype(np.int32), 0, dims_l - 1).T, dims_l)
w_l = np.where(emissive, 0.0, alpha).astype(np.float64)
num = np.bincount(flat_l, w_l * lum, minlength=dims_l.prod()).reshape(dims_l).astype(np.float32)
den = np.bincount(flat_l, w_l, minlength=dims_l.prod()).reshape(dims_l).astype(np.float32)
del flat_l, w_l

def light_field(sigma_m):
    s = sigma_m / VOX_L
    f = ndi.gaussian_filter(num, s, mode="constant") / np.maximum(ndi.gaussian_filter(den, s, mode="constant"), 1e-4)
    return ndi.map_coordinates(f, ((P - lo) / VOX_L - 0.5).T, order=1, mode="nearest")

L_big = light_field(0.90)     # keeps furniture-scale value differences
L_small = light_field(0.17)   # wipes out local pools of light completely
del num, den
log("illumination fields done")

# Dead fixtures: bright splats inside each fixture box.
blown = rgb.min(1) > 0.93
dead = np.zeros(N, bool)
dead_value = np.zeros(N, np.float32)
for fx in SCENE.get("dead_lights", []):
    tube = in_box(fx["box"]) & of_splat(fx) & (lum > fx.get("min_lum", 0.78)) & ~emissive
    dead |= tube
    dead_value[tube] = fx.get("albedo", 0.10)
    log(f"dead light '{fx['name']}': {tube.sum()} splats")

# Distance from every splat to the nearest captured light source (dead fixture
# or window), via a coarse distance transform. Close to one, the tight field is
# used so its pool of light is wiped off the surfaces around it.
VOX_D = 0.10
dims_d = np.ceil((P.max(0) + 0.3 - lo) / VOX_D).astype(int)
src = np.zeros(dims_d, bool)
gi = np.clip(((P[dead] - lo) / VOX_D).astype(int), 0, dims_d - 1)
src[gi[:, 0], gi[:, 1], gi[:, 2]] = True
for win in SCENE.get("windows", []):
    b = win["box"]
    a = np.clip(((np.array([b[0], b[2], b[4]]) - lo) / VOX_D).astype(int), 0, dims_d - 1)
    c = np.clip(((np.array([b[1], b[3], b[5]]) - lo) / VOX_D).astype(int) + 1, 1, dims_d)
    src[a[0]:c[0], a[1]:c[1], a[2]:c[2]] = True
dist_src = ndi.distance_transform_edt(~src) * VOX_D
dist_src = ndi.map_coordinates(dist_src.astype(np.float32), ((P - lo) / VOX_D - 0.5).T, order=1, mode="nearest")
del src
w_local = 1.0 - smoothstep(0.7, 1.9, dist_src)
# whole regions that had their own lights on everywhere
for reg in SCENE.get("locally_lit", []):
    b, soft = reg["box"], reg.get("soft", 0.25)
    inside = np.minimum.reduce([smoothstep(b[2 * k] - soft, b[2 * k] + soft, P[:, k]) * (1 - smoothstep(b[2 * k + 1] - soft, b[2 * k + 1] + soft, P[:, k])) for k in range(3)])
    w_local = np.maximum(w_local, inside * of_splat(reg))
L = np.exp((1 - w_local) * np.log(L_big + 0.03) + w_local * np.log(L_small + 0.03))
del L_big, L_small, dist_src

x = lum / L * 0.62
albedo = 1.25 * x / (1.0 + x)          # soft shoulder, matte wall -> ~0.48
for w, ref in tone_fixes:
    albedo += 0.85 * w * (np.median(albedo[ref]) - albedo)

# --------------------------------------------------------------------------
# 2. Kill the captured light sources
# --------------------------------------------------------------------------
albedo[dead] = dead_value[dead]         # dead tube / panel: a dull grey shape, not a glow
for win in SCENE.get("windows", []):
    box = in_box(win["box"]) & of_splat(win)
    if win.get("drape"):
        albedo[box] = (0.45 * albedo[box] + 0.55 * 0.30) * 0.72        # backlit folds -> flat heavy drape
    bright = box & ((lum > win["bright_lum"]) if "bright_lum" in win else blown)
    albedo[bright] = 0.012             # where daylight came through: night
    log(f"window '{win['name']}': {box.sum()} splats, {bright.sum()} blacked out")

# --------------------------------------------------------------------------
# 3. Occlusion grid
# --------------------------------------------------------------------------
VOX = 0.04
dims = np.ceil((P.max(0) + 0.3 - lo) / VOX).astype(int)
solid = np.where(emissive, 0.0, alpha * np.minimum(area, 4 * VOX * VOX))
sigma = np.bincount(np.ravel_multi_index(np.clip(((P - lo) / VOX).astype(np.int32), 0, dims - 1).T, dims),
                    solid, minlength=dims.prod()).astype(np.float32).reshape(dims)
sigma *= 2.0 / VOX ** 3                # extinction per metre; x2 so walls are properly opaque
dims_f = dims.astype(np.float32)
log(f"occlusion grid {tuple(int(d) for d in dims)}")

def optical_depth(p0, dirn, t_start, t_len, steps, ramp=0.0):
    """Integrate extinction from p0 + dirn*t_start over t_len (per-ray arrays).

    ramp > 0 fades density in over the first `ramp` metres, so the fuzzy shell
    of the surface a ray starts on does not shadow itself at grazing angles.
    """
    jit = rng.random((len(p0), 1), dtype=np.float32)
    rel = (np.arange(steps, dtype=np.float32)[None] + jit) / steps * t_len[:, None]
    t = t_start[:, None] + rel
    g = (p0[:, None, :] + dirn[:, None, :] * t[..., None] - lo) / VOX
    g = np.clip(g, 0, dims_f - 1).astype(np.int32)
    dens = sigma[g[..., 0], g[..., 1], g[..., 2]]
    if ramp > 0:
        dens = dens * smoothstep(0.0, ramp, rel)
    return dens.sum(1) * (t_len / steps)

CH = 150_000
def trace_ao():
    # ambient occlusion: how open is the space around the splat
    phi = (1 + 5 ** 0.5) / 2
    ico = np.array([[-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0], [0, -1, phi], [0, 1, phi],
                    [0, -1, -phi], [0, 1, -phi], [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]], np.float32)
    ico /= np.linalg.norm(ico, axis=1, keepdims=True)
    ao = np.zeros(N, np.float32)
    for s in range(0, N, CH):
        p = P[s:s + CH]
        acc = np.zeros(len(p), np.float32)
        for dvec in ico:
            tau = optical_depth(p, np.broadcast_to(dvec, p.shape), np.full(len(p), 0.07, np.float32), np.full(len(p), 0.55, np.float32), 8)
            acc += np.exp(-tau)
        ao[s:s + CH] = acc / len(ico)
    return ao

ao_raw = cached["ao"] if cached else trace_ao()
ao = np.clip(ao_raw / 0.5, 0, 1)       # an open flat wall sees half the sphere -> 1.0
ao = 0.30 + 0.70 * ao ** 1.2
log("ambient occlusion done, mean", ao.mean().round(3))

# --------------------------------------------------------------------------
# 4. Re-light from the surviving emitters
# --------------------------------------------------------------------------
def trace_emitter(em):
    E = np.zeros(N, np.float32)
    reach = np.flatnonzero(np.linalg.norm(P - em["center"], axis=1) < em["range"])
    for k, lp in enumerate(em["points"]):
        for s in range(0, len(reach), CH):
            idx = reach[s:s + CH]
            p = P[idx]
            to_l = lp[None] - p
            dist = np.linalg.norm(to_l, axis=1)
            w = to_l / dist[:, None]
            # screens throw light forward; lamps in every direction
            cos_e = np.clip(-(w @ em["normals"][k]), 0, 1) ** 1.3 if em["normals"] is not None else np.ones(len(p), np.float32)
            ndl = np.abs((normal[idx] * w).sum(1))
            facing = 1.0 - flatness[idx] * 0.8 * (1.0 - ndl)             # flat splats shade, blobs don't
            lit = cos_e > 1e-3
            T = np.zeros(len(p), np.float32)
            if lit.any():
                # lift the ray origin off its own surface: along the splat normal
                # (turned toward the light) for flat splats, along the ray for blobs
                nl = normal[idx][lit]
                wl = w[lit]
                nl = nl * np.sign((nl * wl).sum(1, keepdims=True) + 1e-6)
                fl = flatness[idx][lit, None]
                origin = p[lit] + 0.03 * wl + 0.04 * (fl * nl + (1 - fl) * wl)
                seg = np.maximum(dist[lit] - 0.07 - em["end_margin"], 1e-3)
                T[lit] = np.exp(-optical_depth(origin, wl, np.zeros(lit.sum(), np.float32), seg, 56, ramp=0.14))
            E[idx] += em["per_sample"] * cos_e * facing * T / (np.pi * (dist * dist + 0.06))
    return E

traced = {}
for em in emitters:
    E = cached["E_" + em["name"]] if cached else trace_emitter(em)
    traced["E_" + em["name"]] = E
    # faint unshadowed bounce so the room a screen sits in reads as one space
    dc = np.linalg.norm(P - em["center"], axis=1)
    em["E"] = em["power"] * (E + em["bounce"] / (np.pi * (dc * dc + 1.2)))
    log(f"light '{em['name']}': sqrt(E) pct 50/90/99 = {np.percentile(np.sqrt(em['E']), [50, 90, 99]).round(3)}")
del sigma

if CACHE and not cached:
    np.savez(CACHE, ao=ao_raw, geom_sig=geom_sig, **traced)
    log("cached traced terms ->", CACHE)

# --------------------------------------------------------------------------
# Compose layers and write each splat back out
# --------------------------------------------------------------------------
ambient = albedo * ao
refl = SHEEN + (1 - SHEEN) * albedo    # dark things still catch a sheen
by_name = {em["name"]: em for em in emitters}

for i, sp in enumerate(SCENE["splats"]):
    mine = owner == i
    mapping = sp["layers"]             # emitter name -> "g" | "b"
    chan = {}
    for ch in "gb":
        ems = [by_name[n] for n, c in mapping.items() if c == ch]
        energy = sum((em["E"][mine] for em in ems), np.zeros(mine.sum(), np.float32))
        chan[ch] = refl[mine] * np.sqrt(energy)                         # sqrt = display encoding
    amb = ambient[mine].copy()

    # repaired patches: pressed-together splats occlude each other and catch
    # light unevenly, so the finished layers are evened out, not just the albedo
    for w, ref in tone_fixes:
        if not (w[mine] > 0).any():
            continue
        wm, rm = w[mine], ref[mine]
        amb += wm * (np.median(amb[rm]) - amb)
        for ch in "gb":
            chan[ch] += wm * (np.median(chan[ch][rm]) - chan[ch])

    # a lamp's own body (the tree) is lit by its bulbs but must stay clearly below
    # bulb level, so the shader can tell a bulb from a lit needle
    for em in emitters:
        if em["kind"] == "lamp" and em["name"] in mapping:
            body = em["near"][mine] & ~em["mask"][mine]
            ch = mapping[em["name"]]
            chan[ch][body] = np.minimum(chan[ch][body], 0.24)

    # emitters themselves: carry their own picture as value, on their own channel
    for em in emitters:
        m = em["mask"][mine]
        if not m.any() or em["name"] not in mapping:
            continue
        for ch in "gb":
            chan[ch][m] = 0.0
        chan[mapping[em["name"]]][m] = em["value"][mine[em["mask"]]]
        amb[m] = 0.02

    # dithered: 8 bits is thin for a scene this dark
    write_splat(i, sp, sp["output"], spz.colour_bytes(np.stack([amb, chan["g"], chan["b"]], 1), rng))
