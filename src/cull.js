// Only the part of the floor you could possibly see is in the scene.
//
// The floor is 4.5 million splats and Spark sorts every one of them, whatever is on screen: each sort
// round stalls the page 50 to 70 ms (see src/pace.js, which stops the rounds when nothing moves). When
// you WALK a round is due every 0.4 m, so the stall is still there two or three times a second. The
// cost is per splat, so the fix is fewer splats: the corridor is 50 m long and at night you can see
// about a third of it (LOOK.reach is 3 m; past that surfaces keep a tenth of the red and the film
// takes most of that), and from inside your room you can see only what the doorway shows.
//
//   const parts = splitBy(mesh, bins, (x, y, z) => bin)   // a loaded SplatMesh -> one SplatMesh per bin
//   -> [{ bin, count, mesh }]                                // (empty bins left out) each over its share of the same data
//
// The caller decides what a bin is (main.js: 4 m slabs of the corridor, and the lift lobby's inside as
// one more) and shows and hides them (main.js `cull()`); nothing here knows about the game. The
// lights-on capture (R) is separate files and is never culled: that is the view repairs are judged in.
import { PackedSplats, SplatMesh } from "@sparkjsdev/spark";

// half float -> float (the packed splat format keeps centres as float16: word1 = x | y << 16, word2 low = z)
const HALF = new Float32Array(65536);
for (let h = 0; h < 65536; h++) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  HALF[h] = s * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15));
}
const ROW = 2048;                                      // Spark keeps splats in rows this wide; a packed array must be whole rows

// One mesh per bin. binOf(x, y, z) -> 0..bins-1 for a splat centred there. Returns null if the mesh cannot be
// split safely (not loaded, or it carries data this does not know how to carry over), in which case the
// caller keeps the whole mesh.
export function splitBy(mesh, bins, binOf) {
  const src = mesh.packedSplats, a = src?.packedArray, n = src?.numSplats ?? 0;
  if (!a || !n || Object.keys(src.extra ?? {}).some((k) => src.extra[k])) return null;
  const bin = new Uint16Array(n), counts = new Uint32Array(bins);
  for (let i = 0; i < n; i++) {
    const w1 = a[i * 4 + 1], b = binOf(HALF[w1 & 0xffff], HALF[w1 >>> 16], HALF[a[i * 4 + 2] & 0xffff]);
    bin[i] = b >= 0 && b < bins ? b : 0; counts[bin[i]]++;
  }
  const arrays = Array.from(counts, (c) => (c ? new Uint32Array(Math.ceil(c / ROW) * ROW * 4) : null)), fill = new Uint32Array(bins);
  for (let i = 0; i < n; i++) {
    const b = bin[i], out = arrays[b], t = fill[b]++ * 4, s = i * 4;
    out[t] = a[s]; out[t + 1] = a[s + 1]; out[t + 2] = a[s + 2]; out[t + 3] = a[s + 3];
  }
  const parts = [];
  for (let b = 0; b < bins; b++) {
    if (!counts[b]) continue;
    const packed = new PackedSplats({ packedArray: arrays[b], numSplats: counts[b], splatEncoding: { ...src.splatEncoding } });
    parts.push({ bin: b, count: counts[b], mesh: new SplatMesh({ packedSplats: packed }) });
  }
  return parts;
}

// float -> half float (round to nearest)
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
function toHalf(v) {
  _f32[0] = v;
  const x = _u32[0], s = (x >>> 16) & 0x8000, m = x & 0x7fffff, e = ((x >>> 23) & 0xff) - 112;
  if (e <= 0) return e < -10 ? s : s + (((m | 0x800000) >> (1 - e)) + 0x1000 >> 13);
  if (e >= 31) return s | 0x7c00;
  return s + (e << 10) + ((m + 0x1000) >> 13);
}

// Make a piece movable: its splats are rewritten relative to `origin` (a THREE.Vector3, world) and the mesh is put
// there, so turning the mesh turns the piece about that point (a door about its hinge). Near zero a float16 is
// far finer than it is 30 m from the world's origin, so nothing is lost. Whatever shades it must then work in
// world space (mesh.worldModifier, not objectModifier).
export function recenter(part, origin) {
  const src = part.mesh.packedSplats, a = src.packedArray, n = src.numSplats;
  for (let i = 0; i < n; i++) {
    const w1 = a[i * 4 + 1], w2 = a[i * 4 + 2];
    const x = HALF[w1 & 0xffff] - origin.x, y = HALF[w1 >>> 16] - origin.y, z = HALF[w2 & 0xffff] - origin.z;
    a[i * 4 + 1] = (toHalf(x) | (toHalf(y) << 16)) >>> 0;
    a[i * 4 + 2] = ((w2 & 0xffff0000) | toHalf(z)) >>> 0;
  }
  src.needsUpdate = true;
  part.mesh.position.copy(origin);
  return part;
}
