// Read a skeleton-only .glb animation clip (meshopt-compressed) and write every joint's
// world transform at every key, plus the bind pose, as plain JSON.
//   node tools/mocap_bake.mjs <clip.glb> <out.json> [fps=30]
// The clip is untrusted data: it is only parsed, never executed.
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const [src, out, fpsArg] = process.argv.slice(2);
const fps = +(fpsArg || 30);
const glb = fs.readFileSync(src);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error("not a glb");
const jl = glb.readUInt32LE(12);
const J = JSON.parse(glb.subarray(20, 20 + jl).toString("utf8"));
const bin = glb.subarray(20 + jl + 8, 20 + jl + 8 + glb.readUInt32LE(20 + jl));
await MeshoptDecoder.ready;

const views = J.bufferViews.map((v) => {
  const e = v.extensions?.EXT_meshopt_compression;
  if (!e) return new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength);
  const dst = new Uint8Array(e.count * e.byteStride);
  const s = new Uint8Array(bin.buffer, bin.byteOffset + (e.byteOffset || 0), e.byteLength);
  MeshoptDecoder.decodeGltfBuffer(dst, e.count, e.byteStride, s, e.mode, e.filter);
  return dst;
});
const COMP = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function accessor(i) {
  const a = J.accessors[i], v = J.bufferViews[a.bufferView], [T, norm] = COMP[a.componentType], w = WIDTH[a.type];
  const stride = v.byteStride || v.extensions?.EXT_meshopt_compression?.byteStride || T.BYTES_PER_ELEMENT * w;
  const bytes = views[a.bufferView], o = new Float32Array(a.count * w);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const get = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) {
    let x = dv[get]((a.byteOffset || 0) + k * stride + c * T.BYTES_PER_ELEMENT, true);
    if (a.normalized) x = Math.max(x / norm, -1);
    o[k * w + c] = x;
  }
  return { data: o, count: a.count, w };
}

const N = J.nodes.length, parent = new Array(N).fill(-1);
J.nodes.forEach((n, i) => (n.children || []).forEach((c) => (parent[c] = i)));
const order = []; const visit = (i) => { order.push(i); (J.nodes[i].children || []).forEach(visit); };
J.nodes.forEach((_, i) => parent[i] < 0 && visit(i));

const anim = J.animations[0];
const tracks = anim.channels.map((c) => {
  const s = anim.samplers[c.sampler];
  return { node: c.target.node, path: c.target.path, t: accessor(s.input).data, v: accessor(s.output), interp: s.interpolation || "LINEAR" };
});
const dur = Math.max(...tracks.map((k) => k.t[k.t.length - 1]));
const frames = Math.round(dur * fps) + 1;

const local = J.nodes.map((n) => ({ p: new THREE.Vector3(...(n.translation || [0, 0, 0])), q: new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])), s: new THREE.Vector3(...(n.scale || [1, 1, 1])) }));
const world = J.nodes.map(() => new THREE.Matrix4());
const m = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3();
function solve() { for (const i of order) { m.compose(local[i].p, local[i].q, local[i].s); parent[i] < 0 ? world[i].copy(m) : world[i].multiplyMatrices(world[parent[i]], m); } }
function sample(time) {
  for (const k of tracks) {
    const t = k.t, n = t.length; let i = 0;
    while (i < n - 2 && t[i + 1] <= time) i++;
    const f = n > 1 ? Math.min(1, Math.max(0, (time - t[i]) / Math.max(t[i + 1] - t[i], 1e-9))) : 0, j = Math.min(i + 1, n - 1), d = k.v.data;
    const L = local[k.node];
    if (k.path === "rotation") { qa.fromArray(d, i * 4); qb.fromArray(d, j * 4); k.interp === "STEP" ? L.q.copy(qa) : L.q.slerpQuaternions(qa, qb, f); L.q.normalize(); }
    else { va.fromArray(d, i * 3); vb.fromArray(d, j * 3); (k.path === "translation" ? L.p : L.s).lerpVectors(va, vb, k.interp === "STEP" ? 0 : f); }
  }
}
const skin = J.skins[0], joints = skin.joints;
const dump = () => joints.map((j) => { world[j].decompose(va, qa, vb); return [...va.toArray(), ...qa.toArray()].map((x) => +x.toFixed(5)); });

// bind pose: what the skin calls rest (inverse bind matrices), else the nodes as authored
solve();
const authored = dump();
let rest = authored;
if (skin.inverseBindMatrices !== undefined) {
  const ibm = accessor(skin.inverseBindMatrices).data;
  rest = joints.map((_, k) => { m.fromArray(ibm, k * 16).invert(); m.decompose(va, qa, vb); return [...va.toArray(), ...qa.toArray()].map((x) => +x.toFixed(5)); });
}
const F = [];
for (let f = 0; f < frames; f++) { sample(Math.min(dur, f / fps)); solve(); F.push(dump()); }
const jp = joints.map((j) => joints.indexOf(parent[j]));
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ name: anim.name, fps, duration: dur, joints: joints.map((j) => J.nodes[j].name), parent: jp, rest, authored, frames: F }));
console.log(anim.name, "duration", dur.toFixed(4), "frames", frames, "joints", joints.length, "tracks", tracks.length, "ibm", skin.inverseBindMatrices !== undefined);
