"""Minimal SPZ (Niantic gaussian splat) reader/writer on numpy arrays.

Handles SPZ v2 without spherical harmonics, which is what the captures in this
project are: positions (9 B) | alpha (1) | colour (3) | scale (3) | rotation (3),
each stored as one contiguous block of N records behind a 16-byte header.
"""
import gzip
import struct
import numpy as np

SH_C0 = 0.28209479177387814


def load(path):
    raw = gzip.open(path, "rb").read()
    magic, version, n, sh_deg, frac_bits, flags, _ = struct.unpack_from("<IIIBBBB", raw, 0)
    assert magic == 0x5053474E, hex(magic)
    off = 16
    buf = np.frombuffer(raw, dtype=np.uint8)

    p = buf[off:off + n * 9].reshape(n, 3, 3).astype(np.int32)
    off += n * 9
    fixed = p[:, :, 0] | (p[:, :, 1] << 8) | (p[:, :, 2] << 16)
    fixed = np.where(fixed & 0x800000, fixed - 0x1000000, fixed)
    pos = fixed.astype(np.float32) / (1 << frac_bits)

    alpha = buf[off:off + n].astype(np.float32) / 255.0
    off += n
    col = buf[off:off + n * 3].reshape(n, 3).astype(np.float32)
    off += n * 3
    # stored as (sh0 * 0.15 + 0.5) * 255
    sh0 = (col / 255.0 - 0.5) / 0.15
    rgb = np.clip(sh0 * SH_C0 + 0.5, 0, None)

    scale = buf[off:off + n * 3].reshape(n, 3).astype(np.float32) / 16.0 - 10.0
    off += n * 3
    rot_bytes = 4 if version >= 3 else 3
    rot = buf[off:off + n * rot_bytes].reshape(n, rot_bytes)
    off += n * rot_bytes
    sh_dim = {0: 0, 1: 3, 2: 8, 3: 15}[sh_deg]
    sh_off = off
    off += n * sh_dim * 3
    return dict(
        version=version, n=n, sh_deg=sh_deg, frac_bits=frac_bits, flags=flags,
        pos=pos, alpha=alpha, rgb=rgb, log_scale=scale, rot=rot,
        trailing=len(raw) - off, sh_off=sh_off, raw_len=len(raw),
    )


def raw_blocks(path):
    """-> (header16, [pos9, alpha1, rgb3, scale3, rot3]) byte blocks straight from the file."""
    raw = np.frombuffer(gzip.open(path, "rb").read(), np.uint8)
    n = struct.unpack_from("<I", raw, 8)[0]
    assert raw[12] == 0, "spherical harmonics present; not handled"
    blocks, off = [], 16
    for w in (9, 1, 3, 3, 3):
        blocks.append(raw[off:off + n * w].reshape(n, w))
        off += n * w
    assert off == len(raw), "unexpected trailing data"
    return raw[:16].copy(), blocks


def save(path, header16, blocks):
    """header16: a source file's 16-byte header; blocks: [pos9, alpha1, rgb3, scale3, rot3]."""
    n = len(blocks[0])
    h = np.frombuffer(bytes(header16), np.uint8).copy()
    h[8:12] = np.frombuffer(np.uint32(n).tobytes(), np.uint8)
    with gzip.open(path, "wb", compresslevel=6) as f:
        f.write(h.tobytes() + b"".join(np.ascontiguousarray(b).reshape(n, -1).tobytes() for b in blocks))


def colour_bytes(rgb, rng=None):
    """Display-space rgb in [0,1] -> SPZ colour bytes, dithered if an rng is given."""
    byte = ((np.clip(rgb, 0, 1) - 0.5) / SH_C0 * 0.15 + 0.5) * 255.0
    if rng is not None:
        byte = byte + (rng.random(byte.shape, dtype=np.float32) - 0.5)
    return np.clip(np.round(byte), 0, 255).astype(np.uint8)


def pos_bytes(pos, frac_bits=12):
    f = np.round(pos.astype(np.float64) * (1 << frac_bits)).astype(np.int64) & 0xFFFFFF
    out = np.empty((len(pos), 9), np.uint8)
    for a in range(3):
        for k in range(3):
            out[:, a * 3 + k] = (f[:, a] >> (8 * k)) & 0xFF
    return out


def scale_bytes(log_scale):
    return np.clip(np.round((log_scale + 10.0) * 16.0), 0, 255).astype(np.uint8)


def quat_to_mat(rot_bytes):
    """(N,3+) rotation bytes -> (N,3,3) rotation matrices (columns = splat axes)."""
    q = rot_bytes[:, :3].astype(np.float32) / 127.5 - 1.0
    w = np.sqrt(np.clip(1.0 - (q * q).sum(1), 0, 1))
    x, y, z = q[:, 0], q[:, 1], q[:, 2]
    m = np.empty((len(q), 3, 3), np.float32)
    m[:, 0, 0] = 1 - 2 * (y * y + z * z)
    m[:, 0, 1] = 2 * (x * y - z * w)
    m[:, 0, 2] = 2 * (x * z + y * w)
    m[:, 1, 0] = 2 * (x * y + z * w)
    m[:, 1, 1] = 1 - 2 * (x * x + z * z)
    m[:, 1, 2] = 2 * (y * z - x * w)
    m[:, 2, 0] = 2 * (x * z - y * w)
    m[:, 2, 1] = 2 * (y * z + x * w)
    m[:, 2, 2] = 1 - 2 * (x * x + y * y)
    return m


def mat_to_quat_bytes(m):
    """(N,3,3) proper rotations -> (N,3) uint8 rotation bytes (xyz of a unit quaternion, w >= 0)."""
    n = len(m)
    t = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    # choose the numerically largest of x, y, z, w per row to divide by
    cand = np.stack([m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], m[:, 1, 1] - m[:, 0, 0] - m[:, 2, 2],
                     m[:, 2, 2] - m[:, 0, 0] - m[:, 1, 1], t], 1)
    k = np.argmax(cand, 1)
    s = np.sqrt(np.maximum(1.0 + cand[np.arange(n), k], 1e-12)) * 2
    q = np.empty((n, 4), np.float64)  # x, y, z, w
    a = k == 3
    q[a] = np.stack([(m[a, 2, 1] - m[a, 1, 2]) / s[a], (m[a, 0, 2] - m[a, 2, 0]) / s[a],
                     (m[a, 1, 0] - m[a, 0, 1]) / s[a], s[a] / 4], 1)
    a = k == 0
    q[a] = np.stack([s[a] / 4, (m[a, 0, 1] + m[a, 1, 0]) / s[a],
                     (m[a, 0, 2] + m[a, 2, 0]) / s[a], (m[a, 2, 1] - m[a, 1, 2]) / s[a]], 1)
    a = k == 1
    q[a] = np.stack([(m[a, 0, 1] + m[a, 1, 0]) / s[a], s[a] / 4,
                     (m[a, 1, 2] + m[a, 2, 1]) / s[a], (m[a, 0, 2] - m[a, 2, 0]) / s[a]], 1)
    a = k == 2
    q[a] = np.stack([(m[a, 0, 2] + m[a, 2, 0]) / s[a], (m[a, 1, 2] + m[a, 2, 1]) / s[a],
                     s[a] / 4, (m[a, 1, 0] - m[a, 0, 1]) / s[a]], 1)
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    q[q[:, 3] < 0] *= -1
    return np.clip(np.round((q[:, :3] + 1.0) * 127.5), 0, 255).astype(np.uint8)
