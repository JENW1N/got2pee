"""Array-based orthographic splat renderer, for looking at a character (or any
point set) from the six axis directions without a browser.

    img = ortho.render(P, rgb, alpha, sigma, look="z-", box=None, S=300)

P is (N,3) in any right-handed frame with y up. look is the direction the eye
travels: "z-" looks from +z toward -z, and so on. Image x runs along the first
remaining axis (x for z/y looks, z for x looks), flipped where needed so the
picture is what a viewer standing there would see; image y is up (or z for y looks).
Uncovered pixels are magenta.
"""
import math
import numpy as np


def render(P, rgb, alpha, sigma, look="z-", box=None, S=300, bg=(1.0, 0.0, 1.0), slab=0.02, overlay=None):
    P = np.asarray(P, np.float32)
    if box is None:
        lo, hi = P.min(0) - 0.05, P.max(0) + 0.05
    else:
        lo, hi = np.array(box[0::2], np.float32), np.array(box[1::2], np.float32)
    m = np.all((P > lo) & (P < hi), 1)
    P, rgb, alpha, sigma = P[m], np.clip(rgb[m], 0, 1), np.clip(alpha[m], 0, 1), sigma[m]
    ax, sign = "xyz".index(look[0]), (1 if look[1] == "+" else -1)
    if ax == 2:      # looking along z: x across (mirrored when looking toward +z... see below), y up
        hx, hy = 0, 1
        flip = sign > 0          # looking toward +z from behind: +x is on the left
    elif ax == 0:
        hx, hy = 2, 1
        flip = sign < 0          # looking toward -x: +z is on the left
    else:
        hx, hy = 0, 2
        flip = False
    X = (hi[hx] - P[:, hx]) if flip else (P[:, hx] - lo[hx])
    Y = hi[hy] - P[:, hy]
    D = P[:, ax] * sign
    W, H = max(1, int((hi[hx] - lo[hx]) * S)), max(1, int((hi[hy] - lo[hy]) * S))
    img = np.zeros((H, W, 3))
    trans = np.ones((H, W))
    if len(P):
        xi, yi = (X * S).astype(int), (Y * S).astype(int)
        rad = np.clip(np.round(sigma * S * 1.6).astype(int), 0, 7)
        sl = np.floor((D - D.min()) / slab).astype(int)
        order = np.argsort(sl, kind="stable")
        bounds = np.searchsorted(sl[order], np.arange(sl.max() + 2))
        for s in range(sl.max() + 1):
            sel = order[bounds[s]:bounds[s + 1]]
            if not len(sel):
                continue
            col = np.zeros((H, W, 3)); wsum = np.zeros((H, W)); keep = np.ones((H, W))
            for r in np.unique(rad[sel]):
                g = sel[rad[sel] == r]
                for dx in range(-r, r + 1):
                    for dy in range(-r, r + 1):
                        f = math.exp(-(dx * dx + dy * dy) / (2 * max(r / 1.6, 0.5) ** 2))
                        if f < 0.1:
                            continue
                        xx, yy = xi[g] + dx, yi[g] + dy
                        ok = (xx >= 0) & (xx < W) & (yy >= 0) & (yy < H)
                        aa = alpha[g][ok] * f
                        np.add.at(wsum, (yy[ok], xx[ok]), aa)
                        np.add.at(col, (yy[ok], xx[ok]), rgb[g][ok] * aa[:, None])
                        np.multiply.at(keep, (yy[ok], xx[ok]), 1 - aa)
            img += (trans * (1 - keep))[..., None] * (col / np.maximum(wsum, 1e-6)[..., None])
            trans *= keep
    img += trans[..., None] * np.array(bg)
    img = (np.clip(img, 0, 1) * 255).astype(np.uint8)
    if overlay:      # [(point xyz, colour, radius px)] and [((a xyz),(b xyz), colour)] drawn on top
        from PIL import Image, ImageDraw
        im = Image.fromarray(img); dr = ImageDraw.Draw(im)
        def px(p):
            x = (hi[hx] - p[hx]) if flip else (p[hx] - lo[hx])
            return x * S, (hi[hy] - p[hy]) * S
        for it in overlay:
            if len(it) == 3 and np.ndim(it[0]) == 1 and np.ndim(it[1]) == 1 and len(it[1]) == 3 and not isinstance(it[2], (int, float)):
                (x0, y0), (x1, y1) = px(it[0]), px(it[1])
                dr.line([x0, y0, x1, y1], fill=tuple(it[2]), width=3)
            else:
                x, y = px(it[0]); r = it[2]
                dr.ellipse([x - r, y - r, x + r, y + r], fill=tuple(it[1]))
        img = np.asarray(im)
    return img


def save(path, img):
    from PIL import Image
    Image.fromarray(img).save(path)


def sheet(path, P, rgb, alpha, sigma, looks=("z-", "x-", "z+", "x+"), box=None, S=300, overlay=None, **kw):
    """several views side by side"""
    ims = [render(P, rgb, alpha, sigma, lk, box, S, overlay=overlay, **kw) for lk in looks]
    h = max(i.shape[0] for i in ims)
    ims = [np.pad(i, ((0, h - i.shape[0]), (0, 8), (0, 0)), constant_values=40) for i in ims]
    save(path, np.concatenate(ims, 1))
