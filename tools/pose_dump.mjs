// Run a creature's animator in node and print the frames, for offline rendering:
//   node tools/pose_dump.mjs bill "<script>" > debug/bill/frames.json
// The script is a list of segments  speed:seconds[:turnDeg]  (e.g. "0:2 0.75:4 0:3"), sampled
// at the times given by --at t0,t1,... or every --every seconds (default 0.25) after --skip seconds.
import fs from "node:fs";
import { BillAnimator } from "../src/creatures/bill.js";
import * as THREE from "three";

const [name, script, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, "").split("=")));
const rig = JSON.parse(fs.readFileSync(`public/creatures/${name}.rig.json`, "utf8"));
// --mocap=0 runs the rules alone; --ready=t0[,t1] puts him on guard between those times
const mocapFile = `public/creatures/${name}.mocap.json`;
const mocap = opt.mocap !== "0" && fs.existsSync(mocapFile) ? JSON.parse(fs.readFileSync(mocapFile, "utf8")) : null;
const anim = new BillAnimator(rig, { ...(opt.scale ? { scale: Number(opt.scale) } : {}), ...(mocap ? { mocap } : {}) });
const readyAt = opt.ready ? opt.ready.split(",").map(Number) : null;
// --swing=t0[,t1...] starts a cut at those times, at --target=x,y,z (world; default 1.45 m straight ahead of where he is then)
const swingAt = opt.swing ? opt.swing.split(",").map(Number) : [];
const swingTarget = opt.target ? new THREE.Vector3(...opt.target.split(",").map(Number)) : null;
const segs = script.split(/\s+/).map((s) => s.split(":").map(Number));
const total = segs.reduce((a, s) => a + s[1], 0);
const at = opt.at ? opt.at.split(",").map(Number) : null;
const every = Number(opt.every ?? 0.25), skip = Number(opt.skip ?? 0);
const follow = opt.follow !== "0";                 // keep the camera box on him
const frames = [], dt = 1 / 60;
let t = 0, next = at ? 0 : skip, k = 0, log = [];
while (t <= total + 1e-6) {
  let acc = 0, seg = segs[segs.length - 1];
  for (const s of segs) { if (t < acc + s[1]) { seg = s; break; } acc += s[1]; }
  anim.want.speed = seg[0];
  if (seg[2] !== undefined) anim.want.yaw = seg[2] * Math.PI / 180;
  if (opt.look) anim.want.look = new THREE.Vector3(...opt.look.split(",").map(Number));
  if (readyAt) anim.want.ready = t >= readyAt[0] && t < (readyAt[1] ?? 1e9) ? 1 : 0;
  if (swingAt.length && t >= swingAt[0]) {
    swingAt.shift();
    anim.swing(swingTarget ?? anim.root.pos.clone().add(new THREE.Vector3(Math.sin(anim.root.yaw), 0, Math.cos(anim.root.yaw)).multiplyScalar(1.45)).setY(1.5));
  }
  anim.update(dt);
  for (const e of anim.events) log.push({ t: +t.toFixed(3), ...e, ...(e.pos ? { pos: e.pos.toArray().map((x) => +x.toFixed(3)) } : {}) });
  t += dt;
  const due = at ? (k < at.length && t >= at[k]) : t >= next;
  if (due) {
    k++; next += every;
    const { q, t: tr } = anim.rig.deltas();
    // props and joints in creature space; the root transform is reported separately
    const s = anim.sword;
    frames.push({
      time: +t.toFixed(3), q: q.map((x) => +x.toFixed(5)), t: tr.map((x) => +x.toFixed(5)),
      root: [...anim.root.pos.toArray(), anim.root.yaw], phase: +anim.phase.toFixed(3),
      props: [{ a: s.grip.toArray(), b: s.tip.toArray() }],
      feet: anim.feet.map((f) => ({ pos: f.pos.toArray().map((x) => +x.toFixed(3)), h: +f.height.toFixed(3), swing: f.swinging })),
      hips: anim.b.hips.wp.toArray().map((x) => +x.toFixed(3)), swing: anim.swinging,
    });
  }
}
process.stdout.write(JSON.stringify({ name, script, frames, events: log, box: [-1.0, 1.0, -0.05, 2.05, -1.0, 1.0] }));
