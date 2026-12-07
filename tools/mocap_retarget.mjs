// Retarget baked clips (tools/mocap_bake.mjs) onto a creature's bones and write the layer file the
// animator blends in:  public/creatures/<name>.mocap.json
//   node tools/mocap_retarget.mjs bill walk=debug/mocap/walk.json ready=debug/mocap/idle.json
//
// Both skeletons face +z with y up. A source joint's motion is its world rotation since the bind pose,
// D = W * R^-1. The creature's bones all rest at identity, so its bone simply takes D, after an arc
// that lines its rest direction up with the source's (his arms hang; the clip's are a T).
// What is stored is local to the creature's own parent bone, looped, N samples per clip.
import fs from "node:fs";
import * as THREE from "three";

const [name, ...clipArgs] = process.argv.slice(2);
const rig = JSON.parse(fs.readFileSync(`public/creatures/${name}.rig.json`, "utf8"));
const MAP = {            // creature bone: [source joint, source child (for direction) or null = take the rotation as is]
  // the spine goes by direction too: the clip's bind pose has a curved back, his rig a straight one
  hips: ["pelvis", "spine_01"], spine: ["spine_01", "spine_02"], chest: ["spine_02", "spine_03"], upperChest: ["spine_03", "neck_01"],
  neck: ["neck_01", "head"], head: ["head", "head_leaf"],
  clavicleL: ["clavicle_l", null], upperArmL: ["upperarm_l", "lowerarm_l"], foreArmL: ["lowerarm_l", "hand_l"], handL: ["hand_l", "middle_01_l"],
  clavicleR: ["clavicle_r", null], upperArmR: ["upperarm_r", "lowerarm_r"], foreArmR: ["lowerarm_r", "hand_r"], handR: ["hand_r", "middle_01_r"],
};
const bones = Object.fromEntries(rig.bones.map((b) => [b.name, b]));
const V = (a, o = 0) => new THREE.Vector3(a[o], a[o + 1], a[o + 2]), Qf = (a) => new THREE.Quaternion(a[3], a[4], a[5], a[6]);
const out = { clips: {} };

for (const arg of clipArgs) {
  const [clipName, file] = arg.split("=");
  const C = JSON.parse(fs.readFileSync(file, "utf8")), ix = (n) => C.joints.indexOf(n);
  // the bake's last frame repeats the first when fps * duration is whole; drop it
  const n = Math.round(C.duration * C.fps);
  const arcs = {}, restInv = {};
  for (const [b, [s, child]] of Object.entries(MAP)) {
    restInv[b] = Qf(C.rest[ix(s)]).invert();
    arcs[b] = new THREE.Quaternion();
    if (child) {
      const ds = V(C.rest[ix(child)]).sub(V(C.rest[ix(s)])).normalize();
      const db = new THREE.Vector3(...bones[b].tail).sub(new THREE.Vector3(...bones[b].pos)).normalize();
      arcs[b].setFromUnitVectors(db, ds);
    }
  }
  const tracks = Object.fromEntries(Object.keys(MAP).map((b) => [b, []]));
  const legS = V(C.rest[ix("thigh_l")]).y - V(C.rest[ix("foot_l")]).y, armS = V(C.rest[ix("upperarm_r")]).distanceTo(V(C.rest[ix("hand_r")]));
  const pelvis0 = V(C.rest[ix("pelvis")]);
  const hipsOff = [], handR = [], handL = [], foot = [];
  for (let f = 0; f < n; f++) {
    const F = C.frames[f], W = {};
    for (const [b, [s]] of Object.entries(MAP)) W[b] = Qf(F[ix(s)]).multiply(restInv[b]).multiply(arcs[b]);
    for (const b of Object.keys(MAP)) {
      const p = rig.bones[bones[b].parent];
      const q = p && W[p.name] ? W[p.name].clone().invert().multiply(W[b]) : W[b].clone();
      const prev = tracks[b].length ? tracks[b].slice(-4) : null;
      if (prev && prev[0] * q.x + prev[1] * q.y + prev[2] * q.z + prev[3] * q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      tracks[b].push(...q.toArray().map((x) => +x.toFixed(5)));
    }
    hipsOff.push(...V(F[ix("pelvis")]).sub(pelvis0).multiplyScalar(1 / legS).toArray().map((x) => +x.toFixed(4)));
    handR.push(...V(F[ix("hand_r")]).sub(V(F[ix("upperarm_r")])).multiplyScalar(1 / armS).toArray().map((x) => +x.toFixed(4)));
    handL.push(...V(F[ix("hand_l")]).sub(V(F[ix("upperarm_l")])).multiplyScalar(1 / armS).toArray().map((x) => +x.toFixed(4)));
    foot.push([F[ix("foot_l")][1], F[ix("foot_r")][1], F[ix("foot_l")][2], F[ix("foot_r")][2]]);
  }
  out.clips[clipName] = { n, duration: C.duration, source: C.name, bones: tracks, hipsOff, handR, handL };
  // report: where the feet land (loop position), and how far each bone strays
  const land = (k) => { let best = []; for (let f = 0; f < n; f++) { const a = foot[(f + n - 1) % n][k], b = foot[f][k]; if (a > 0.108 && b <= 0.108) best.push((f / n).toFixed(3)); } return best.join(","); };
  console.log(`${clipName}: ${C.name} n=${n} dur=${C.duration.toFixed(3)}  left foot lands at u=${land(0)}  right at u=${land(1)}`);
  const e = new THREE.Euler();
  for (const b of Object.keys(MAP)) {
    let lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let f = 0; f < n; f++) { e.setFromQuaternion(new THREE.Quaternion(...tracks[b].slice(f * 4, f * 4 + 4)), "YXZ"); [e.y, e.x, e.z].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }); }
    console.log("  " + b.padEnd(11), "yaw/pitch/roll deg", [0, 1, 2].map((i) => `${(lo[i] * 57.3).toFixed(0)}..${(hi[i] * 57.3).toFixed(0)}`).join("  "));
  }
}
fs.writeFileSync(`public/creatures/${name}.mocap.json`, JSON.stringify(out));
console.log("wrote", `public/creatures/${name}.mocap.json`, fs.statSync(`public/creatures/${name}.mocap.json`).size, "bytes");
