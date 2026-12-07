"""Turn the supplied pixel-art sword model into a crisp gaussian-splat prop.

    python -I tools/sword_splat.py                       # 1.15 m sword -> public/creatures/
    python -I tools/sword_splat.py --length 1.3 --name sword_big

Input (captures/sword.zip, read in memory, nothing in it is executed):
    source/Sword.zip -> Sword.FBX   binary FBX: every pixel of a 16x16 sprite extruded into a box
    textures/Sword_tex.png          atlas of flat colour blocks the UVs point into

What it does
    1. Parses the binary FBX (node records, zlib arrays) for Vertices,
       PolygonVertexIndex and LayerElementUV.
    2. Recovers the sprite: the mesh's flat caps are one quad per pixel, so their
       centres give the occupancy grid and their UVs the colour.  The model is
       drawn on the diagonal of the sprite (pixels are diamonds), handle = the
       brown end.  Both sides of the mesh must agree.
    3. Rebuilds the sword procedurally from that grid: every visible face (front,
       back, and each side whose neighbouring pixel is empty) is tiled with thin,
       nearly opaque gaussians lying in the face.  The tiling is graded: rings of
       small splats along the border of every pixel face (sharp pixel boundaries,
       no ballooning past the silhouette) and bigger ones inside (solid).  Set
       RINGS = () and INNER = (15, 0.5) for a plain regular 15 x 15 grid.
    4. Writes
         <out>/<name>.spz        real colours
         <out>/<name>_night.spz  same splats, same order, colour = light layers:
                                 R = albedo luminance, G = emissive strength, B = 0
         <out>/<name>.json       metadata (frame, grip, tip, sprite pixels, ...)
       and reads both files back to check that nothing was lost in the encoding.

Sword space (the frame of the output): metres, right-handed.
    origin  centre of the grip (the brown run between pommel and crossguard)
    +Y      along the sword toward the blade tip (the sprite's diagonal)
    X-Y     the pixel plane; sprite column +i runs along (+1,+1,0)/sqrt2 and row
            +j (up) along (-1,+1,0)/sqrt2, so pixel (i, j) has its centre at
            X = (i - j) * step, Y = (i + j - w0) * step, step = pixel / sqrt2
    Z       the thin axis; the sword is one pixel thick (--thickness, in pixels)
    Overall length pommel tip to blade tip = --length.

Emissive rule (G of the night file): brown pixels 0; diamond pixels EMISSIVE_RANGE
by luminance (darkest shade -> low end, palest -> 1); the dark teal outline
pixels EMISSIVE_OUTLINE in the parts listed in OUTLINE_GLOW_PARTS, else 0.
"""
import argparse
import io
import json
import math
import os
import struct
import sys
import zipfile
import zlib

import numpy as np
from PIL import Image

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)
sys.path.insert(0, TOOLS)          # -I leaves the script directory off sys.path
import spz  # noqa: E402

# ---- splat layout ---------------------------------------------------------
ALPHA = 0.98                 # opacity of every splat
SIGMA_N = 0.0004             # sigma along the face normal, metres
# Border rings of a pixel face, outer first: (cells along the side of the square
# still to fill, in-plane sigma / cell size).  Then the middle that is left:
# (n, k) -> n x n splats.  The sigma ratios trade solidity against edge softness:
# 0.5 leaves ~17% see-through spots between splats, 0.6 ~6%, 0.7 ~3%.
RINGS = ((28, 0.60), (18, 0.60))
INNER = (8, 0.65)
# Where a face ends at a convex edge of its pixel (cap meets wall, wall meets
# wall round an outer corner) its splats are squeezed back by this much, so their
# tails do not stick out past the corner: (caps, walls), metres.  Insetting both
# faces of an edge opens a hairline along it, so only the caps step back and the
# walls run right up to the edge.  Coplanar and concave joins are never inset.
EDGE_INSET = (0.0005, 0.0)
MAX_SPLATS = 60000

# ---- light layers ---------------------------------------------------------
LUMA = np.array([0.2126, 0.7152, 0.0722])
EMISSIVE_RANGE = (0.35, 1.0)     # diamond pixels, darkest shade .. palest
EMISSIVE_OUTLINE = 0.12          # dark teal outline pixels
OUTLINE_LUM = 0.25               # a diamond-hued pixel darker than this is outline
OUTLINE_GLOW_PARTS = ("blade", "guard", "pommel")   # where the outline keeps its faint glow

MAX_MEMBER = 64 << 20            # refuse anything bigger from the archive


# ---------------------------------------------------------------------------
# input
# ---------------------------------------------------------------------------
def _member(z, pred, what):
    hits = [i for i in z.infolist() if pred(i.filename.lower())]
    if not hits:
        raise SystemExit(f"sword.zip: no {what} found")
    info = hits[0]
    if info.file_size > MAX_MEMBER:
        raise SystemExit(f"{info.filename}: too large")
    with z.open(info) as f:
        data = f.read(MAX_MEMBER + 1)
    if len(data) > MAX_MEMBER:
        raise SystemExit(f"{info.filename}: too large")
    return data


def read_archive(path):
    """-> (FBX bytes, texture as (H, W, 3) uint8)."""
    with zipfile.ZipFile(path) as z:
        inner = _member(z, lambda n: n.endswith(".zip"), "inner model zip")
        tex = _member(z, lambda n: n.startswith("textures/") and n.endswith(".png"), "texture")
    with zipfile.ZipFile(io.BytesIO(inner)) as z:
        fbx = _member(z, lambda n: n.endswith(".fbx"), "FBX")
    return fbx, np.asarray(Image.open(io.BytesIO(tex)).convert("RGB"))


def fbx_tree(data):
    """Binary FBX -> {name: [(props, children), ...]} nested the same way."""
    if data[:21] != b"Kaydara FBX Binary  \x00":
        raise SystemExit("not a binary FBX file")
    version = struct.unpack_from("<I", data, 23)[0]
    head, hsz = ("<QQQ", 24) if version >= 7500 else ("<III", 12)
    dtypes = {"f": "<f4", "d": "<f8", "l": "<i8", "i": "<i4", "b": "u1"}
    scalars = {"Y": "<h", "C": "<?", "I": "<i", "F": "<f", "D": "<d", "L": "<q"}

    def node(off):
        end, nprops, _ = struct.unpack_from(head, data, off)
        if end == 0:
            return None, None, off + hsz + 1
        nl = data[off + hsz]
        name = data[off + hsz + 1: off + hsz + 1 + nl].decode("ascii", "replace")
        p = off + hsz + 1 + nl
        props = []
        for _ in range(nprops):
            t = chr(data[p]); p += 1
            if t in scalars:
                props.append(struct.unpack_from(scalars[t], data, p)[0]); p += struct.calcsize(scalars[t])
            elif t in dtypes:
                n, enc, clen = struct.unpack_from("<III", data, p); p += 12
                raw = data[p:p + clen]; p += clen
                size = n * np.dtype(dtypes[t]).itemsize
                if size > MAX_MEMBER:
                    raise SystemExit("FBX array too large")
                if enc == 1:
                    raw = zlib.decompressobj().decompress(raw, size)
                props.append(np.frombuffer(raw, dtypes[t], n))
            elif t in "SR":
                n = struct.unpack_from("<I", data, p)[0]; p += 4
                props.append(data[p:p + n].decode("utf8", "replace") if t == "S" else data[p:p + n]); p += n
            else:
                raise SystemExit(f"FBX: unknown property type {t!r}")
        children = {}
        while p < end:
            cname, c, p = node(p)
            if cname is None:
                break
            children.setdefault(cname, []).append(c)
        return name, (props, children), end

    top, off = {}, 27
    while off < len(data) - hsz:
        name, n, off = node(off)
        if name is None:
            break
        top.setdefault(name, []).append(n)
    return top


def read_mesh(fbx):
    """-> vertices (V,3), polygons [index arrays], per-polygon-vertex UVs (K,2) in file order."""
    tree = fbx_tree(fbx)
    geos = [g for g in tree["Objects"][0][1].get("Geometry", []) if "Vertices" in g[1]]
    if len(geos) != 1:
        raise SystemExit(f"expected one mesh in the FBX, found {len(geos)}")
    g = geos[0][1]
    verts = g["Vertices"][0][0][0].reshape(-1, 3).astype(np.float64)
    pvi = g["PolygonVertexIndex"][0][0][0].astype(np.int64)
    ends = np.flatnonzero(pvi < 0)                       # a negative index closes a polygon; real index = ~v
    idx = np.where(pvi < 0, ~pvi, pvi)
    polys = np.split(idx, ends[:-1] + 1)
    uvn = g["LayerElementUV"][0][1]
    uv = uvn["UV"][0][0][0].reshape(-1, 2).astype(np.float64)
    mapping = uvn["MappingInformationType"][0][0][0]
    ref = uvn["ReferenceInformationType"][0][0][0]
    direct = ref == "Direct"
    uvi = None if direct else uvn["UVIndex"][0][0][0].astype(np.int64)
    if mapping == "ByPolygonVertex":
        puv = uv if direct else uv[uvi]
    elif mapping in ("ByVertice", "ByVertex", "ByControlPoint"):
        puv = uv[idx] if direct else uv[uvi[idx]]
    else:
        raise SystemExit(f"FBX: unsupported UV mapping {mapping}")
    if len(puv) != len(idx):
        raise SystemExit("FBX: UV layer does not match the polygons")
    return verts, polys, puv


# ---------------------------------------------------------------------------
# sprite recovery
# ---------------------------------------------------------------------------
def _lines(v, step):
    """Sorted 1D lattice coordinates -> integer line index per value (gaps of several steps allowed)."""
    order = np.argsort(v)
    s = v[order]
    brk = np.flatnonzero(np.diff(s) > 0.4 * step)
    centres = np.array([c.mean() for c in np.split(s, brk + 1)])
    line = np.concatenate([[0], np.cumsum(np.maximum(1, np.round(np.diff(centres) / step)))]).astype(int)
    lab = np.zeros(len(v), int)
    lab[order] = np.repeat(line, np.diff(np.concatenate([[0], brk + 1, [len(s)]])))
    return lab


def recover_sprite(verts, polys, puv, tex):
    """-> dict(rgb (n,3) uint8, i, j (n,) sprite column / row-from-bottom, size)."""
    ext = verts.max(0) - verts.min(0)
    thin, long_ = int(np.argmin(ext)), int(np.argmax(ext))
    across = 3 - thin - long_
    H, W = tex.shape[:2]
    caps = {1: [], -1: []}
    k = 0
    for poly in polys:
        P = verts[poly]
        uvs = puv[k:k + len(poly)]
        k += len(poly)
        nrm = np.zeros(3)
        for a in range(len(P)):                           # Newell normal
            b = (a + 1) % len(P)
            nrm += np.cross(P[a], P[b])
        nrm /= np.linalg.norm(nrm) + 1e-12
        if abs(nrm[thin]) < 0.9:
            continue                                      # a side wall
        if len(poly) != 4:
            raise SystemExit("cap face is not a quad: the mesh is not one quad per pixel")
        c = uvs.mean(0)
        samples = np.concatenate([[c], c + 0.8 * (uvs - c)])
        px = np.clip((samples[:, 0] * W).astype(int), 0, W - 1)
        py = np.clip(((1.0 - samples[:, 1]) * H).astype(int), 0, H - 1)
        cols = tex[py, px]
        if (cols != cols[0]).any():
            raise SystemExit("cap face spans more than one colour block of the atlas")
        e = np.roll(P, -1, 0) - P
        ang = np.degrees(np.arctan2(e[:, long_], e[:, across])) % 90.0
        if (np.abs(ang - 45.0) > 8.0).any():
            raise SystemExit("cap edges are not on the diagonal: this is not a diagonal sprite")
        caps[1 if nrm[thin] > 0 else -1].append((P[:, across].mean(), P[:, long_].mean(), np.linalg.norm(e, axis=1).mean(), cols[0]))

    grids = {}
    for side, rows in caps.items():
        a = np.array([r[0] for r in rows]); l = np.array([r[1] for r in rows])
        step = np.median([r[2] for r in rows]) / math.sqrt(2.0)     # half a pixel diagonal
        u, w = _lines(a, step), _lines(l, step)
        rgb = np.array([r[3] for r in rows], np.uint8)
        if len(set(zip(u.tolist(), w.tolist()))) != len(u):
            raise SystemExit("two cap faces landed on the same pixel")
        grids[side] = (u, w, rgb)
    gp = {(a, b): tuple(c) for a, b, c in zip(grids[1][0].tolist(), grids[1][1].tolist(), grids[1][2].tolist())}
    gm = {(a, b): tuple(c) for a, b, c in zip(grids[-1][0].tolist(), grids[-1][1].tolist(), grids[-1][2].tolist())}
    if gp != gm:
        raise SystemExit("the two sides of the mesh disagree about the sprite")

    u, w, rgb = grids[1]
    wood = rgb[:, 0].astype(int) > rgb[:, 2].astype(int) + 8          # brown: red over blue
    if not wood.any() or wood.all():
        raise SystemExit("cannot tell handle from blade by colour")
    flipped = w[wood].mean() > w[~wood].mean()                        # handle must be at the low end
    if flipped:
        u, w = u.max() - u, w.max() - w                               # half a turn in the pixel plane
    w = w - w.min()
    u_axis = u[w == 0]
    if len(u_axis) != 1 or len(u[w == w.max()]) != 1 or u[w == w.max()][0] != u_axis[0]:
        raise SystemExit("pommel and tip are not single pixels on one axis")
    d = u - u_axis[0]
    if ((w + d) % 2).any():
        raise SystemExit("pixel centres do not sit on a diagonal lattice")
    i, j = (w + d) // 2, (w - d) // 2
    if min(i.min(), j.min()) < 0:
        raise SystemExit("sprite extends past its own corner; unexpected layout")
    # mesh axes of sword X, Y, Z (rows), a proper rotation
    ex = np.zeros(3); ex[across] = -1.0 if flipped else 1.0
    ey = np.zeros(3); ey[long_] = -1.0 if flipped else 1.0
    M = np.stack([ex, ey, np.cross(ex, ey)])
    order = np.lexsort((i, j))
    return dict(i=i[order], j=j[order], rgb=rgb[order], size=int(max(i.max(), j.max())) + 1, mesh_to_sword=M,
                mesh_pixel=float(np.median([r[2] for r in caps[1]])), mesh_thickness=float(ext[thin]))


def classify(sp):
    """Adds per-pixel part, wood flag, luminance and emissive strength; returns the grip centre row w0."""
    i, j, rgb = sp["i"], sp["j"], sp["rgb"]
    w, d = i + j, i - j
    lum = (rgb / 255.0) @ LUMA
    wood = rgb[:, 0].astype(int) > rgb[:, 2].astype(int) + 8
    axis_wood = w[wood & (d == 0)]
    if not len(axis_wood):
        raise SystemExit("no brown pixel on the sword axis: cannot place the grip")
    w0 = 0.5 * (axis_wood.min() + axis_wood.max())
    above = ~wood & (w > w0)
    rows = np.unique(w[above])
    half = np.array([np.abs(d[above & (w == r)]).max() for r in rows])
    blade_half = half[len(half) // 2:].max()                           # the upper half of it is all blade
    wide = rows[half > blade_half]
    guard_top = wide.max() if len(wide) else -1
    part = np.where(wood, "grip", np.where(w < w0, "pommel", np.where(w <= guard_top, "guard", "blade")))
    outline = ~wood & (lum < OUTLINE_LUM)
    body = ~wood & ~outline
    lo, hi = lum[body].min(), lum[body].max()
    em = np.zeros(len(lum))
    em[body] = EMISSIVE_RANGE[0] + (EMISSIVE_RANGE[1] - EMISSIVE_RANGE[0]) * (lum[body] - lo) / max(hi - lo, 1e-9)
    em[outline & np.isin(part, OUTLINE_GLOW_PARTS)] = EMISSIVE_OUTLINE
    sp.update(part=part, wood=wood, outline=outline, lum=lum, emissive=em)
    return float(w0)


# ---------------------------------------------------------------------------
# geometry
# ---------------------------------------------------------------------------
def face_template(su, sv):
    """Splats for one su x sv face: (m, 3) rows of (u, v, in-plane sigma), u, v centred on the face."""
    out = []
    lo_u, lo_v, wu_side, wv_side = -su / 2, -sv / 2, su, sv
    for n, ring_k in RINGS:
        cell = wu_side / n
        nv = max(2, int(round(wv_side / cell)))
        cu = lo_u + (np.arange(n) + 0.5) * cell
        cv = lo_v + (np.arange(nv) + 0.5) * (wv_side / nv)
        U, V = np.meshgrid(cu, cv)
        ring = np.zeros(U.shape, bool)
        ring[0] = ring[-1] = True
        ring[:, 0] = ring[:, -1] = True
        sig = ring_k * math.sqrt(cell * wv_side / nv)
        out.append(np.stack([U[ring], V[ring], np.full(ring.sum(), sig)], 1))
        lo_u += cell; wu_side -= 2 * cell
        lo_v += wv_side / nv; wv_side -= 2 * wv_side / nv
    cell = wu_side / INNER[0]
    nv = max(1, int(round(wv_side / cell)))
    cu = lo_u + (np.arange(INNER[0]) + 0.5) * cell
    cv = lo_v + (np.arange(nv) + 0.5) * (wv_side / nv)
    U, V = np.meshgrid(cu, cv)
    out.append(np.stack([U.ravel(), V.ravel(), np.full(U.size, INNER[1] * math.sqrt(cell * wv_side / nv))], 1))
    return np.concatenate(out)


def build(sp, w0, length, thickness_px):
    """-> positions, per-splat sigma (N,3), rotations (N,3,3), pixel index per splat, and the dimensions."""
    i, j = sp["i"], sp["j"]
    step = length / ((i + j).max() + 2)                  # half a pixel diagonal: pommel tip to blade tip in steps
    pixel = step * math.sqrt(2.0)
    thick = pixel * thickness_px
    ei = np.array([1.0, 1.0, 0.0]) / math.sqrt(2.0)      # sprite column direction
    ej = np.array([-1.0, 1.0, 0.0]) / math.sqrt(2.0)     # sprite row (up) direction
    ez = np.array([0.0, 0.0, 1.0])
    centre = np.stack([(i - j) * step, (i + j - w0) * step, np.zeros(len(i))], 1)
    occupied = set(zip(i.tolist(), j.tolist()))
    cap, wall = face_template(pixel, pixel), face_template(pixel, thick)
    # name, offset from the pixel centre, in-plane axes u and v, splat rotation (normal last), the neighbour
    # that hides the face, template, face size, and the neighbours across the u- / u+ / v- / v+ edges
    # (None: that edge always meets a cap)
    R_cap, R_i, R_j = np.stack([ei, ej, ez], 1), np.stack([ej, ez, ei], 1), np.stack([ez, ei, ej], 1)
    along_i, along_j = ((-1, 0), (1, 0)), ((0, -1), (0, 1))
    faces = [
        ("front", ez * thick / 2, ei, ej, R_cap, None, cap, (pixel, pixel), along_i + along_j),
        ("back", -ez * thick / 2, ei, ej, R_cap, None, cap, (pixel, pixel), along_i + along_j),
        ("+i", ei * pixel / 2, ej, ez, R_i, (1, 0), wall, (pixel, thick), along_j + (None, None)),
        ("-i", -ei * pixel / 2, ej, ez, R_i, (-1, 0), wall, (pixel, thick), along_j + (None, None)),
        ("+j", ej * pixel / 2, ei, ez, R_j, (0, 1), wall, (pixel, thick), along_i + (None, None)),
        ("-j", -ej * pixel / 2, ei, ez, R_j, (0, -1), wall, (pixel, thick), along_i + (None, None)),
    ]
    P, S, R, owner, counts = [], [], [], [], {}
    for k in range(len(i)):
        for name, off, a, b, rot, nb, tpl, (su, sv), edges in faces:
            if nb is not None and (int(i[k]) + nb[0], int(j[k]) + nb[1]) in occupied:
                continue                                 # wall between two pixels: never seen
            # convex edges: the pixel across that edge is empty (or the edge meets a cap)
            inset = EDGE_INSET[0 if nb is None else 1]
            ins = [inset if e is None or (int(i[k]) + e[0], int(j[k]) + e[1]) not in occupied else 0.0 for e in edges]
            u = tpl[:, :1] * (1 - (ins[0] + ins[1]) / su) + (ins[0] - ins[1]) / 2
            v = tpl[:, 1:2] * (1 - (ins[2] + ins[3]) / sv) + (ins[2] - ins[3]) / 2
            P.append(centre[k] + off + u * a + v * b)
            S.append(np.stack([tpl[:, 2], tpl[:, 2], np.full(len(tpl), SIGMA_N)], 1))
            R.append(np.broadcast_to(rot, (len(tpl), 3, 3)))
            owner.append(np.full(len(tpl), k))
            counts[name] = counts.get(name, 0) + 1
    dims = dict(step=step, pixel=pixel, thickness=thick, centre=centre, faces=counts, per_cap=len(cap), per_wall=len(wall))
    return np.concatenate(P), np.concatenate(S), np.concatenate(R), np.concatenate(owner), dims


def zero_exact(cb, values):
    """colour_bytes puts 0 one step above zero; drop those bytes a step so 0 decodes to exactly 0."""
    floor = spz.colour_bytes(np.zeros(1))[0]
    cb = cb.copy()
    cb[(values <= 0) & (cb == floor)] = floor - 1
    return cb


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.path.join(ROOT, "captures", "sword.zip"))
    ap.add_argument("--out", default=os.path.join(ROOT, "public", "creatures"), help="output directory")
    ap.add_argument("--name", default="sword")
    ap.add_argument("--length", type=float, default=1.15, help="pommel tip to blade tip, metres")
    ap.add_argument("--thickness", type=float, default=1.0, help="thickness along Z, in sprite pixels")
    a = ap.parse_args()

    fbx, tex = read_archive(a.src)
    verts, polys, puv = read_mesh(fbx)
    sp = recover_sprite(verts, polys, puv, tex)
    w0 = classify(sp)
    i, j, rgb8 = sp["i"], sp["j"], sp["rgb"]
    n_px, size = len(i), sp["size"]

    # palette + ASCII: diamond shades 1.. (dark to pale), wood shades a..
    colours = sorted({tuple(c) for c in rgb8.tolist()}, key=lambda c: (np.array(c) / 255.0) @ LUMA)
    chars, nd, nw = {}, 0, 0
    for c in colours:
        if c[0] > c[2] + 8:
            chars[c] = "abcdefgh"[nw]; nw += 1
        else:
            nd += 1; chars[c] = str(nd)
    grid = [["."] * size for _ in range(size)]
    for k in range(n_px):
        grid[size - 1 - int(j[k])][int(i[k])] = chars[tuple(rgb8[k].tolist())]
    rows = ["".join(r) for r in grid]                    # top row first, like the item icon
    symmetric = all(grid[size - 1 - y][x] == grid[size - 1 - x][y] for x in range(size) for y in range(size))

    P, S, R, owner, dims = build(sp, w0, a.length, a.thickness)
    n = len(P)
    if n > MAX_SPLATS:
        raise SystemExit(f"{n} splats is over the budget of {MAX_SPLATS}; coarsen RINGS / INNER")
    step, pixel, thick = dims["step"], dims["pixel"], dims["thickness"]

    rgb = (rgb8 / 255.0)[owner]
    layers = np.stack([sp["lum"][owner], sp["emissive"][owner], np.zeros(n)], 1)
    header = struct.pack("<IIIBBBB", 0x5053474E, 2, n, 0, 12, 0, 0)
    common = dict(pos=spz.pos_bytes(P, 12), alpha=np.full((n, 1), round(ALPHA * 255), np.uint8),
                  scale=spz.scale_bytes(np.log(S)), rot=spz.mat_to_quat_bytes(R))
    os.makedirs(a.out, exist_ok=True)
    day = os.path.join(a.out, a.name + ".spz")
    night = os.path.join(a.out, a.name + "_night.spz")
    for path, cb in ((day, spz.colour_bytes(rgb)), (night, zero_exact(spz.colour_bytes(layers), layers))):
        spz.save(path, header, [common["pos"], common["alpha"], cb, common["scale"], common["rot"]])

    # ---- read back: does the encoding keep what was built? -----------------
    d, dn = spz.load(day), spz.load(night)
    assert d["n"] == dn["n"] == n and d["trailing"] == dn["trailing"] == 0
    assert np.array_equal(d["pos"], dn["pos"]) and np.array_equal(d["log_scale"], dn["log_scale"]) and np.array_equal(d["rot"], dn["rot"])
    pos_err = float(np.abs(d["pos"] - P).max())
    col_err = float(np.abs(d["rgb"] - rgb).max())
    lay_err = float(np.abs(dn["rgb"] - layers).max())
    scale_ratio = np.exp(d["log_scale"]) / S
    nrm_err = float(np.degrees(np.arccos(np.clip(np.abs((spz.quat_to_mat(d["rot"])[:, :, 2] * R[:, :, 2]).sum(1)), 0, 1))).max())
    assert pos_err <= 0.5 / 4096 + 1e-6, pos_err
    assert col_err < 0.005 and lay_err < 0.005, (col_err, lay_err)
    assert 0.96 < scale_ratio.min() and scale_ratio.max() < 1.04, (scale_ratio.min(), scale_ratio.max())
    assert nrm_err < 1.5, nrm_err
    assert abs(float(d["alpha"][0]) - ALPHA) < 0.003
    handle = sp["wood"][owner]
    assert float(dn["rgb"][handle, 1].max()) == 0.0 and float(dn["rgb"][:, 2].max()) == 0.0

    half_w = float((np.abs(i - j).max() + 1) * step)
    lo = [-half_w, float(-(w0 + 1) * step), -thick / 2]
    hi = [half_w, float(((i + j).max() + 1 - w0) * step), thick / 2]
    r6 = lambda v: [round(float(x), 6) for x in v]
    wood_w = (i + j)[sp["wood"]]
    below = (i + j)[~sp["wood"] & (i + j < w0)]
    above = (i + j)[~sp["wood"] & (i + j > w0)]
    starts = np.searchsorted(owner, np.arange(n_px))
    stops = np.searchsorted(owner, np.arange(n_px), side="right")
    meta = {
        "source": os.path.relpath(a.src, ROOT).replace("\\", "/"),
        "files": {"colour": a.name + ".spz", "night": a.name + "_night.spz"},
        "format": "SPZ v2, no spherical harmonics, 12 fractional position bits",
        "splat_count": n,
        "length": a.length,
        "pixel_size": round(pixel, 6),
        "pixel_step": round(step, 6),
        "thickness": round(thick, 6),
        "bbox": {"min": r6(lo), "max": r6(hi)},
        "splat_centre_bbox": {"min": r6(d["pos"].min(0)), "max": r6(d["pos"].max(0))},
        "frame": {
            "units": "metres", "handedness": "right",
            "origin": "centre of the grip (brown run between pommel and crossguard), mid thickness",
            "along": [0, 1, 0], "across": [1, 0, 0], "thin": [0, 0, 1],
            "note": "+Y points at the blade tip; the pixel plane is X-Y; front and back (+Z / -Z) look the same",
        },
        "grip": {
            "point": [0.0, 0.0, 0.0],
            "axis_along": [0, 1, 0], "axis_across": [1, 0, 0], "axis_thin": [0, 0, 1],
            "pixel": [int(round(w0 / 2)), int(round(w0 / 2))] if w0 % 2 == 0 else None,
            "brown_span_y": [round(float((wood_w.min() - 1 - w0) * step), 6), round(float((wood_w.max() + 1 - w0) * step), 6)],
            "free_span_y": [round(float((below.max() + 1 - w0) * step), 6), round(float((above.min() - 1 - w0) * step), 6)],
            "note": "free_span_y: from the top corners of the pommel to the bottom corners of the crossguard, on the axis",
        },
        "tip": r6([0.0, hi[1], 0.0]),
        "pommel": r6([0.0, lo[1], 0.0]),
        "sprite": {
            "size": [size, size],
            "indexing": "pixel (i, j): i = column from the left, j = row from the bottom; pommel (0, 0), tip (size-1, size-1)",
            "pixel_to_sword": "centre = ((i - j) * pixel_step, (i + j - w0) * pixel_step, 0)",
            "w0": w0,
            "axis_i": r6([math.sqrt(0.5), math.sqrt(0.5), 0.0]),
            "axis_j": r6([-math.sqrt(0.5), math.sqrt(0.5), 0.0]),
            "rows_top_to_bottom": rows,
            "mirror_symmetric": bool(symmetric),
        },
        "palette": {
            chars[c]: {
                "rgb": list(c), "hex": "#%02x%02x%02x" % c,
                "material": "wood" if c[0] > c[2] + 8 else ("diamond_outline" if (np.array(c) / 255.0) @ LUMA < OUTLINE_LUM else "diamond"),
                "luminance": round(float((np.array(c) / 255.0) @ LUMA), 4),
                "count": int((rgb8 == np.array(c, np.uint8)).all(1).sum()),
            } for c in colours
        },
        "night_layers": {
            "r": "albedo luminance (Rec.709 luma of the display colour)",
            "g": "emissive strength: 0 wood, %.2f..%.2f diamond by luminance, %.2f dark outline in %s" % (
                EMISSIVE_RANGE[0], EMISSIVE_RANGE[1], EMISSIVE_OUTLINE, "/".join(OUTLINE_GLOW_PARTS)),
            "b": "0",
        },
        "pixels": [
            {
                "i": int(i[k]), "j": int(j[k]), "char": chars[tuple(rgb8[k].tolist())],
                "rgb": rgb8[k].tolist(), "part": str(sp["part"][k]),
                "centre": r6(dims["centre"][k]),
                "albedo": round(float(sp["lum"][k]), 4), "emissive": round(float(sp["emissive"][k]), 4),
                "splats": [int(starts[k]), int(stops[k] - starts[k])],
            } for k in range(n_px)
        ],
        "layout": {
            "order": "splats are grouped by pixel in the order of 'pixels' ('splats' = [first, count]); within a pixel: front, back, then exposed walls +i, -i, +j, -j",
            "faces": dims["faces"], "splats_per_cap": dims["per_cap"], "splats_per_wall": dims["per_wall"],
            "opacity": ALPHA, "sigma_normal": SIGMA_N,
            "sigma_in_plane": sorted({round(float(s), 6) for s in np.exp(d["log_scale"][:, 0])}),
            "rings_cells_k": [list(r) for r in RINGS], "inner_cells_k": list(INNER), "edge_inset_caps_walls": list(EDGE_INSET),
        },
        "mesh": {
            "to_sword_rotation": sp["mesh_to_sword"].tolist(),
            "pixel_size_units": round(sp["mesh_pixel"], 3), "thickness_units": round(sp["mesh_thickness"], 3),
            "note": "the FBX is hand-made (uneven pixel pitch, caps at two heights); it was rebuilt as a clean flat lattice",
        },
    }
    with open(os.path.join(a.out, a.name + ".json"), "w", encoding="utf8") as f:
        json.dump(meta, f, indent=1)

    print("sprite (top row first):")
    for r in rows:
        print("   " + " ".join(r))
    print("palette:", ", ".join(f"{ch}={meta['palette'][ch]['hex']} {meta['palette'][ch]['material']}" for ch in sorted(meta["palette"])))
    print(f"{n_px} pixels, faces {dims['faces']}, {dims['per_cap']} splats per face -> {n} splats")
    print(f"pixel {pixel * 1000:.2f} mm (step {step * 1000:.3f} mm), thickness {thick * 1000:.2f} mm, length {a.length} m")
    print(f"grip (origin) at pixel row w0={w0}; tip {meta['tip']}; pommel {meta['pommel']}; bbox {meta['bbox']}")
    print(f"round trip: pos err {pos_err * 1000:.3f} mm, colour err {col_err:.4f}, layer err {lay_err:.4f}, "
          f"scale x{scale_ratio.min():.3f}..{scale_ratio.max():.3f}, normal err {nrm_err:.2f} deg")
    print("wrote", day, night, os.path.join(a.out, a.name + ".json"), sep="\n  ")


if __name__ == "__main__":
    main()
