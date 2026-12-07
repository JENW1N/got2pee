# Stick-figure strips of a baked clip (tools/mocap_bake.mjs): side view on top, front view below.
#   python -I tools/mocap_view.py debug/mocap/walk.json out.png [frames=10]
import sys, json
from PIL import Image, ImageDraw
j = json.load(open(sys.argv[1])); out = sys.argv[2]; n = int(sys.argv[3]) if len(sys.argv) > 3 else 10
names = j["joints"]; par = j["parent"]; F = j["frames"]
body = [i for i, nm in enumerate(names) if not any(k in nm for k in ("index", "middle", "pinky", "ring", "thumb"))]
S = 150; W = 190; H = 300
img = Image.new("RGB", (W * (n + 1), H * 2), (16, 16, 20)); d = ImageDraw.Draw(img)
def draw(fr, col, row, label):
    for view in (0, 1):
        ox = col * W + W // 2; oy = (view + 1) * H - 14
        d.line([col * W, oy, col * W + W, oy], fill=(60, 60, 60))
        for i in body:
            p = par[i]
            if p < 0: continue
            a, b = fr[i], fr[p]
            ax = (a[2] if view == 0 else a[0]); bx = (b[2] if view == 0 else b[0])
            c = (255, 120, 90) if names[i].endswith("_l") else (90, 170, 255) if names[i].endswith("_r") else (230, 230, 230)
            d.line([ox + ax * S, oy - a[1] * S, ox + bx * S, oy - b[1] * S], fill=c, width=2)
    d.text((col * W + 4, 4), label, fill=(200, 200, 200))
draw(j["rest"], 0, 0, "rest")
for k in range(n):
    f = round(k * (len(F) - 1) / n)
    draw(F[f], k + 1, 0, "f%d t=%.2f" % (f, f / j["fps"]))
img.save(out); print(out, img.size)
