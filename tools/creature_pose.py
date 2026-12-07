"""Posing a rigged creature offline: forward kinematics + dual-quaternion skinning
in numpy, the same maths the viewer runs on the GPU (src/creatures/rig.js feeds
Spark's SplatSkinning one rigid delta per bone; a splat blends up to four).

Used two ways:
  * by tools/creature_rig.py, to check skin weights in a few stress poses;
  * as a script, to render frames the JS animation code produced:
        node tools/pose_dump.mjs bill walk 0 2 8 > debug/bill/walk.json
        python -I tools/creature_pose.py public/creatures/bill debug/bill/walk.json debug/bill/walk.png

Conventions: every bone's rest orientation is the identity (creature axes), so a
bone's world rotation IS its skinning delta D, and its delta translation is
t = p_world - D @ p_rest.
"""
import sys, json, math
import numpy as np


def rot(axis, deg):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a)
    t = math.radians(deg); c, s = math.cos(t), math.sin(t)
    x, y, z = a
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


def fk(bones, local=None, offset=None):
    """bones: [{name, parent(index or -1), pos}], local: {name: 3x3 rotation in the parent's frame},
    offset: {name: xyz translation in the parent's frame}. -> D (nb,3,3), t (nb,3), world joint positions."""
    local, offset = local or {}, offset or {}
    nb = len(bones); D = np.zeros((nb, 3, 3)); pw = np.zeros((nb, 3))
    for i, b in enumerate(bones):
        Rl = np.asarray(local.get(b["name"], np.eye(3)))
        off = np.asarray(offset.get(b["name"], (0, 0, 0)), float)
        if b["parent"] < 0:
            D[i] = Rl; pw[i] = np.asarray(b["pos"]) + off
        else:
            p = b["parent"]
            D[i] = D[p] @ Rl
            pw[i] = pw[p] + D[p] @ (np.asarray(b["pos"]) - np.asarray(bones[p]["pos"]) + off)
    t = pw - np.einsum("bij,bj->bi", D, np.array([b["pos"] for b in bones]))
    return D, t, pw


def mat_to_quat(m):
    """(nb,3,3) -> (nb,4) xyzw"""
    q = np.zeros((len(m), 4))
    for i, r in enumerate(m):
        tr = r[0, 0] + r[1, 1] + r[2, 2]
        if tr > 0:
            s = math.sqrt(tr + 1) * 2; q[i] = [(r[2, 1] - r[1, 2]) / s, (r[0, 2] - r[2, 0]) / s, (r[1, 0] - r[0, 1]) / s, s / 4]
        elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
            s = math.sqrt(1 + r[0, 0] - r[1, 1] - r[2, 2]) * 2; q[i] = [s / 4, (r[0, 1] + r[1, 0]) / s, (r[0, 2] + r[2, 0]) / s, (r[2, 1] - r[1, 2]) / s]
        elif r[1, 1] > r[2, 2]:
            s = math.sqrt(1 + r[1, 1] - r[0, 0] - r[2, 2]) * 2; q[i] = [(r[0, 1] + r[1, 0]) / s, s / 4, (r[1, 2] + r[2, 1]) / s, (r[0, 2] - r[2, 0]) / s]
        else:
            s = math.sqrt(1 + r[2, 2] - r[0, 0] - r[1, 1]) * 2; q[i] = [(r[0, 2] + r[2, 0]) / s, (r[1, 2] + r[2, 1]) / s, s / 4, (r[1, 0] - r[0, 1]) / s]
    return q


def qmul(a, b):
    ax, ay, az, aw = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    bx, by, bz, bw = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def qrot(q, v):
    u = q[..., :3]; t = 2 * np.cross(u, v)
    return v + q[..., 3:4] * t + np.cross(u, t)


def skin(P, idx, wgt, q, t):
    """P (N,3), idx (N,4) int, wgt (N,4) float summing to 1, bone quats q (nb,4) xyzw and translations t (nb,3).
    -> posed P, per-splat blended quaternion (N,4)."""
    dual = 0.5 * qmul(np.concatenate([t, np.zeros((len(t), 1))], 1), q)        # (nb,4)
    bq = q[idx]; bd = dual[idx]                                                # (N,4,4)
    sign = np.where(np.einsum("nk,njk->nj", bq[:, 0], bq) < 0, -1.0, 1.0)[..., None]
    sign[:, 0] = 1
    w = wgt[..., None] * sign
    Q = (w * bq).sum(1); Dq = (w * bd).sum(1)
    n = np.linalg.norm(Q, axis=1, keepdims=True); Q /= n; Dq /= n
    conj = Q * np.array([-1, -1, -1, 1.0])
    tr = 2 * qmul(Dq, conj)[:, :3]
    return qrot(Q, P) + tr, Q


def load_rig(base):
    rig = json.load(open(base + ".rig.json"))
    n = rig["splats"]
    raw = np.fromfile(base + ".skin.bin", np.uint8).reshape(n, 8)
    return rig, raw[:, :4].astype(int), raw[:, 4:].astype(float) / 255.0


if __name__ == "__main__":
    sys.path.insert(0, "tools")
    import spz, ortho
    base, frames_path, out = sys.argv[1:4]
    looks = sys.argv[4].split(",") if len(sys.argv) > 4 else ["z-", "x-"]
    S = int(sys.argv[5]) if len(sys.argv) > 5 else 150
    rig, idx, wgt = load_rig(base)
    d = spz.load(base + ".spz")
    P, rgb, al = d["pos"].astype(float), d["rgb"], d["alpha"]
    sig = np.sort(np.exp(d["log_scale"]), 1)[:, 1]
    frames = json.load(open(frames_path))
    rows = []
    for lk in looks:
        ims = []
        for fr in frames["frames"]:
            q = np.array(fr["q"], float).reshape(-1, 4); t = np.array(fr["t"], float).reshape(-1, 3)
            Pp, _ = skin(P, idx, wgt, q, t)
            ov = []
            for pr in fr.get("props", []):                       # a prop is drawn as a line (grip -> tip)
                ov.append((np.array(pr["a"]), np.array(pr["b"]), (60, 220, 255)))
            box = frames.get("box", [-0.9, 0.9, -0.05, 2.05, -1.0, 1.0])
            ims.append(ortho.render(Pp, rgb, al, sig, lk, box=box, S=S, bg=(0.16, 0.16, 0.18), overlay=ov))
        rows.append(np.concatenate([np.pad(i, ((0, 0), (0, 4), (0, 0)), constant_values=70) for i in ims], 1))
    w = max(r.shape[1] for r in rows)
    rows = [np.pad(r, ((0, 4), (0, w - r.shape[1]), (0, 0)), constant_values=70) for r in rows]
    ortho.save(out, np.concatenate(rows, 0))
    print("wrote", out)
