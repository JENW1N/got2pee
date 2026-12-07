// A skeleton for a rigged splat creature, and the small bag of maths the
// animators need (limb IK, springs, noise). Pure three.js maths: no renderer,
// so the same code runs in the browser and in node (tools/pose_dump.mjs).
//
// Conventions (set by tools/creature_rig.py):
//   creature space = metres, y up, origin on the floor between the ankles,
//   facing +z, the creature's left is +x.
//   Every bone's rest orientation is the identity, so a bone's world rotation
//   is directly the rigid delta the skin needs: p' = q * p + t,
//   with t = worldPos - q * restPos.
import * as THREE from "three";

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
export const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class Rig {
  constructor(json) {
    this.json = json;
    this.bones = json.bones.map((b, i) => ({
      index: i, name: b.name, parent: b.parent,
      rest: new THREE.Vector3(...b.pos), tail: new THREE.Vector3(...b.tail),
      q: new THREE.Quaternion(),      // local rotation, in the parent's frame
      o: new THREE.Vector3(),         // local offset from the rest position, in the parent's frame
      wq: new THREE.Quaternion(),     // world (creature-space) rotation
      wp: new THREE.Vector3(),        // world position of the joint
    }));
    this.byName = Object.fromEntries(this.bones.map((b) => [b.name, b]));
    for (const b of this.bones) {
      b.up = b.parent >= 0 ? this.bones[b.parent] : null;
      b.len = b.tail.distanceTo(b.rest);
      b.dir = b.tail.clone().sub(b.rest).normalize();      // rest direction, joint -> tail
    }
    this.update();
  }
  bone(name) { return this.byName[name]; }
  reset() { for (const b of this.bones) { b.q.identity(); b.o.set(0, 0, 0); } }

  // forward kinematics; bones are stored parents-first
  update(from = 0) {
    for (let i = from; i < this.bones.length; i++) {
      const b = this.bones[i], p = b.up;
      if (!p) { b.wq.copy(b.q); b.wp.copy(b.rest).add(b.o); continue; }
      b.wq.multiplyQuaternions(p.wq, b.q);
      b.wp.copy(b.rest).sub(p.rest).add(b.o).applyQuaternion(p.wq).add(p.wp);
    }
  }
  // set a bone's local rotation so that its world rotation becomes `wq` (parents must be up to date)
  setWorldQuat(b, wq) {
    if (b.up) b.q.copy(b.up.wq).invert().multiply(wq); else b.q.copy(wq);
    b.wq.copy(wq);
  }
  // where a point given in a bone's rest space is now
  point(b, restPoint, out = new THREE.Vector3()) {
    return out.copy(restPoint).sub(b.rest).applyQuaternion(b.wq).add(b.wp);
  }
  // per-bone rigid deltas: flat arrays q (x,y,z,w) and t (x,y,z)
  deltas(q = [], t = []) {
    for (const b of this.bones) {
      _v.copy(b.rest).applyQuaternion(b.wq);
      const i = b.index;
      q[i * 4] = b.wq.x; q[i * 4 + 1] = b.wq.y; q[i * 4 + 2] = b.wq.z; q[i * 4 + 3] = b.wq.w;
      t[i * 3] = b.wp.x - _v.x; t[i * 3 + 1] = b.wp.y - _v.y; t[i * 3 + 2] = b.wp.z - _v.z;
    }
    return { q, t };
  }
}

// ---------------------------------------------------------------- rotations
export const quat = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
// yaw (about y), then pitch (about x), then roll (about z), in degrees: enough to say most of a pose
export function ypr(yaw = 0, pitch = 0, roll = 0, out = new THREE.Quaternion()) {
  return out.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(yaw), THREE.MathUtils.degToRad(roll), "YXZ"));
}
// rotation taking the frame (dir0, pole0) to (dir1, pole1); poles only need to be roughly sideways of their dir
function frame(dir, pole, out) {
  const e1 = _v.copy(dir).normalize();
  const e2 = _v2.copy(pole).addScaledVector(e1, -pole.dot(e1));
  if (e2.lengthSq() < 1e-8) e2.set(e1.y, e1.z, e1.x).addScaledVector(e1, -(e1.y * e1.x + e1.z * e1.y + e1.x * e1.z));
  e2.normalize();
  const e3 = _v3.crossVectors(e1, e2);
  return out.makeBasis(e1, e2, e3);
}
const _f0 = new THREE.Matrix4(), _f1 = new THREE.Matrix4();
export function aim(dir0, pole0, dir1, pole1, out = new THREE.Quaternion()) {
  frame(dir0, pole0, _f0); frame(dir1, pole1, _f1);
  return out.setFromRotationMatrix(_f1.multiply(_f0.transpose()));
}

// ---------------------------------------------------------------- limbs
// Two-bone IK. Puts `upper`'s tail joint (knee/elbow) so that `lower`'s tail (ankle/wrist)
// reaches `target`, bending toward `pole` (a direction). Sets both bones' rotations.
// Returns how far short of the target the limb fell (0 when reachable).
const _a = new THREE.Vector3(), _along = new THREE.Vector3(), _perp = new THREE.Vector3(), _mid = new THREE.Vector3(), _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3();
const _wq = new THREE.Quaternion();
export function limbIK(rig, upper, lower, target, pole, restPole, stretch = 0.998) {
  const a = _a.copy(upper.wp), l1 = upper.len, l2 = lower.len;
  _along.copy(target).sub(a);
  const want = _along.length();
  const d = THREE.MathUtils.clamp(want, Math.abs(l1 - l2) + 1e-4, (l1 + l2) * stretch);
  _along.normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  _perp.copy(pole).addScaledVector(_along, -pole.dot(_along));
  if (_perp.lengthSq() < 1e-8) _perp.set(0, 0, 1);
  _perp.normalize();
  _mid.copy(a).addScaledVector(_along, l1 * cosA).addScaledVector(_perp, l1 * Math.sqrt(1 - cosA * cosA));
  const end = _d2.copy(a).addScaledVector(_along, d);
  _d1.copy(_mid).sub(a);
  rig.setWorldQuat(upper, aim(upper.dir, restPole, _d1, _perp, _wq));
  lower.wp.copy(_mid);
  _d1.copy(end).sub(_mid);
  rig.setWorldQuat(lower, aim(lower.dir, restPole, _d1, _perp, _wq));
  return want - d;
}

// twist of q about `axis` (unit), in radians, and the remaining swing
export function twistAngle(q, axis) {
  const p = _v.set(q.x, q.y, q.z).dot(axis);
  let a = 2 * Math.atan2(p, q.w);
  if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// ---------------------------------------------------------------- springs and noise
export class Spring {            // scalar, semi-implicit; freq in Hz, damping ratio zeta
  constructor(freq = 2, zeta = 0.5, x = 0) { this.x = x; this.v = 0; this.set(freq, zeta); }
  set(freq, zeta) { this.k = (2 * Math.PI * freq) ** 2; this.c = 2 * zeta * 2 * Math.PI * freq; return this; }
  step(target, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * (this.x - target) - this.c * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
  kick(dv) { this.v += dv; }
}
export class Spring3 {
  constructor(freq = 2, zeta = 0.5) { this.x = new THREE.Vector3(); this.v = new THREE.Vector3(); this.k = (2 * Math.PI * freq) ** 2; this.c = 2 * zeta * 2 * Math.PI * freq; }
  step(target, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.x += (-this.k * (this.x.x - target.x) - this.c * this.v.x) * h;
      this.v.y += (-this.k * (this.x.y - target.y) - this.c * this.v.y) * h;
      this.v.z += (-this.k * (this.x.z - target.z) - this.c * this.v.z) * h;
      this.x.addScaledVector(this.v, h);
    }
    return this.x;
  }
}
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// smooth value noise in [-1, 1]; `seed` picks an independent channel
export function noise(t, seed = 0) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return (hash(i + seed * 57.3) * (1 - u) + hash(i + 1 + seed * 57.3) * u) * 2 - 1;
}
export const rand = (n, seed = 0) => hash(n * 1.37 + seed * 91.7);
export const smooth = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = THREE.MathUtils.lerp;
// frame-rate independent approach
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
