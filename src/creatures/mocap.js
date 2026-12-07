// Captured motion, as a layer.
//
// tools/mocap_retarget.mjs turns a clip into rotations that are local to the creature's own
// bones, looped, n samples a cycle. Nothing here plays a clip: an animator asks for one bone at
// one point in the loop and blends it into whatever it has already solved, so the rules stay in
// charge (feet planted, sword in the hand, eyes on you) and the clip adds what rules are bad at:
// the way a real spine and shoulders overlap.
import * as THREE from "three";

const _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _c = new THREE.Quaternion();

export class Mocap {
  constructor(json) {
    this.clips = json.clips;
    for (const c of Object.values(this.clips)) {
      // mean of each position track, so a caller can ask for just the movement about it
      c.mean = {};
      for (const k of ["handR", "handL", "hipsOff"]) {
        const m = [0, 0, 0];
        for (let i = 0; i < c.n; i++) for (let j = 0; j < 3; j++) m[j] += c[k][i * 3 + j] / c.n;
        c.mean[k] = m;
      }
    }
  }
  has(clip) { return !!this.clips[clip]; }
  duration(clip) { return this.clips[clip].duration; }
  // local rotation of `bone` at loop position u (any real number; the clip wraps)
  quat(clip, bone, u, out = new THREE.Quaternion()) {
    const c = this.clips[clip], tr = c.bones[bone];
    const x = (((u % 1) + 1) % 1) * c.n, i = Math.floor(x) % c.n, j = (i + 1) % c.n;
    _a.fromArray(tr, i * 4); _b.fromArray(tr, j * 4);
    return out.slerpQuaternions(_a, _b, x - Math.floor(x));
  }
  // pull a rig bone's local rotation toward the clip by weight w
  blend(clip, bone, u, w) {
    if (w <= 0 || !this.clips[clip]?.bones[bone.name]) return;
    bone.q.slerp(this.quat(clip, bone.name, u, _c), Math.min(1, w));
  }
  // a position track ("handR", "handL", "hipsOff"), optionally as movement about its mean
  vec(clip, track, u, out = new THREE.Vector3(), aboutMean = false) {
    const c = this.clips[clip], tr = c[track];
    const x = (((u % 1) + 1) % 1) * c.n, i = Math.floor(x) % c.n, j = (i + 1) % c.n, f = x - Math.floor(x);
    out.set(tr[i * 3] + (tr[j * 3] - tr[i * 3]) * f, tr[i * 3 + 1] + (tr[j * 3 + 1] - tr[i * 3 + 1]) * f, tr[i * 3 + 2] + (tr[j * 3 + 2] - tr[i * 3 + 2]) * f);
    if (aboutMean) { out.x -= c.mean[track][0]; out.y -= c.mean[track][1]; out.z -= c.mean[track][2]; }
    return out;
  }
}
