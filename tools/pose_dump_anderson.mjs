// Run Anderson's animator in node and print frames for offline rendering (tools/creature_pose.py):
//   node tools/pose_dump_anderson.mjs "<commands>" [--every=0.25 --skip=0 --at=t0,t1,... --total=10 --stats=1 --P=cadence:220,stepLength:0.3]
// Commands are  time:what[=args]  separated by spaces, applied in order:
//   look=x,y,z   nolook   speed=v (m/s; "walk" = his usual, "leave" = flat out)   yaw=deg   stop
//   peek=jambX,jambZ,intoYawDeg,side[,tp]   leave[=yawDeg]   teleport=x,z,yawDeg   orbit=radius,height,degPerSec (look target circles him)
// Frames go to stdout as JSON; --stats=1 prints checks (NaNs, foot slide, cadence, eye path) to stderr.
import fs from "node:fs";
import * as THREE from "three";
import { AndersonAnimator } from "../src/creatures/anderson.js";

const [script, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.join("=")]; }));
const rig = JSON.parse(fs.readFileSync("public/creatures/anderson.rig.json", "utf8"));
const params = opt.P ? Object.fromEntries(opt.P.split(",").map((kv) => { const [k, v] = kv.split(":"); return [k, Number(v)]; })) : {};
const anim = new AndersonAnimator(rig, params);
const P = anim.P;
const cmds = script.split(/\s+/).filter(Boolean).map((c) => { const i = c.indexOf(":"); const [what, args] = c.slice(i + 1).split("="); return { t: Number(c.slice(0, i)), what, args: args ? args.split(",") : [] }; }).sort((a, b) => a.t - b.t);
const total = Number(opt.total ?? (cmds.length ? cmds[cmds.length - 1].t + 3 : 5));
const at = opt.at ? opt.at.split(",").map(Number) : null;
const every = Number(opt.every ?? 0.25), skip = Number(opt.skip ?? 0);
const frames = [], log = [], dt = 1 / 60;
let t = 0, next = at ? 0 : skip, k = 0, ci = 0, orbit = null, door = null;
const st = { nan: 0, slide: 0, steps: [], hipMin: 9, hipMax: -9, eye: [], cad: [], peek: [], kneeMin: 180 };
const lastPlant = [null, null];
while (t <= total + 1e-6) {
  while (ci < cmds.length && cmds[ci].t <= t + 1e-9) {
    const { what, args } = cmds[ci++], n = args.map(Number);
    if (what === "look") { orbit = null; anim.want.look = new THREE.Vector3(n[0], n[1], n[2]); }
    else if (what === "nolook") { orbit = null; anim.want.look = null; }
    else if (what === "orbit") { orbit = { r: n[0], h: n[1], w: n[2] * Math.PI / 180, a0: Math.atan2(0, 1), t0: t }; anim.want.look = new THREE.Vector3(); }
    else if (what === "speed") anim.want.speed = args[0] === "walk" ? P.walkSpeed : args[0] === "leave" ? P.leaveSpeed : n[0];
    else if (what === "stop") anim.want.speed = 0;
    else if (what === "yaw") anim.want.yaw = n[0] * Math.PI / 180;
    else if (what === "teleport") anim.teleport(new THREE.Vector3(n[0], 0, n[1]), n[2] * Math.PI / 180);
    else if (what === "peek") {
      const yaw = n[2] * Math.PI / 180;
      door = { jamb: new THREE.Vector3(n[0], 0, n[1]), into: new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), side: n[3] || 1 };
      anim.peek({ ...door, teleport: args[4] === "tp" });
      door.open = anim.pk.open.clone();
    } else if (what === "leave") anim.leave(args.length ? { yaw: n[0] * Math.PI / 180 } : {});
  }
  if (orbit) { const a = orbit.a0 + orbit.w * (t - orbit.t0); anim.want.look.set(anim.root.pos.x + orbit.r * Math.sin(a), orbit.h, anim.root.pos.z + orbit.r * Math.cos(a)); }
  anim.update(dt);
  for (const e of anim.events) { log.push({ t: +t.toFixed(3), ...e, pos: e.pos ? e.pos.toArray().map((x) => +x.toFixed(3)) : undefined }); if (e.type === "footfall") st.steps.push(t); }
  t += dt;
  // --- checks
  const { q, t: tr } = anim.rig.deltas();
  if (q.some((x) => !Number.isFinite(x)) || tr.some((x) => !Number.isFinite(x))) st.nan++;
  anim.feet.forEach((f, i) => {
    // where the ankle really is in the world while the foot is flat on the floor: it must not move
    if (!f.swinging && f.pitch === 0) {
      const w = anim.toWorld(f.foot.wp.clone());
      if (lastPlant[i] && lastPlant[i].plant.equals(f.plant)) st.slide = Math.max(st.slide, Math.hypot(w.x - lastPlant[i].w.x, w.z - lastPlant[i].w.z) * 1000);
      else lastPlant[i] = { plant: f.plant.clone(), w };
    } else lastPlant[i] = null;
    const a = f.thigh.wp, b = f.shin.wp, c = f.foot.wp;
    const u = new THREE.Vector3().subVectors(a, b), v = new THREE.Vector3().subVectors(c, b);
    st.kneeMin = Math.min(st.kneeMin, u.angleTo(v) * 180 / Math.PI);
  });
  const hy = anim.b.hips.wp.y; st.hipMin = Math.min(st.hipMin, hy); st.hipMax = Math.max(st.hipMax, hy);
  if (anim.walking) st.cad.push(anim.stepsPerMinute);
  if (anim.peeking !== "none") { const e = anim.eyeWorld(); st.peek.push({ t: +t.toFixed(2), state: anim.peeking, amount: +anim.peekAmount.toFixed(3), eye: e.toArray().map((x) => +x.toFixed(3)), s: +anim.pk.s.toFixed(3) }); }
  const due = at ? (k < at.length && t >= at[k]) : t >= next;
  if (due) {
    k++; next += every;
    const props = [];
    if (door) {   // the jamb, and the wall running away from the opening, drawn in his frame
      const j0 = anim.toCreature(door.jamb.clone()), j1 = j0.clone().setY(2.05);
      const wEnd = anim.toCreature(door.jamb.clone().addScaledVector(door.open, -0.9)).setY(2.05);
      props.push({ a: j0.toArray(), b: j1.toArray() }, { a: j1.toArray(), b: wEnd.toArray() });
    }
    if (anim.want.look) { const e = anim.rig.point(anim.b.head, anim.eyesRest), c = anim.toCreature(anim.want.look.clone()); const d = c.sub(e).setLength(0.35).add(e); props.push({ a: e.toArray(), b: d.toArray() }); }
    frames.push({ time: +t.toFixed(3), q: q.map((x) => +x.toFixed(5)), t: tr.map((x) => +x.toFixed(5)), root: [...anim.root.pos.toArray(), anim.root.yaw], phase: +anim.phase.toFixed(3), props,
      feet: anim.feet.map((f) => ({ pos: f.pos.toArray().map((x) => +x.toFixed(3)), h: +f.height.toFixed(3), swing: f.swinging })), hips: anim.b.hips.wp.toArray().map((x) => +x.toFixed(3)) });
  }
}
if (opt.stats) {
  const gaps = st.steps.slice(1).map((x, i) => x - st.steps[i]).filter((g) => g < 1.5);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
  const hold = st.peek.filter((p) => p.state === "hold");
  console.error(JSON.stringify({
    frames: Math.round(total / dt), nan: st.nan, footSlide_mm: +st.slide.toFixed(3), footfalls: st.steps.length,
    stepsPerMinute_fromFootfalls: gaps.length ? +(60 / mean(gaps)).toFixed(1) : 0, stepsPerMinute_reported: st.cad.length ? +mean(st.cad).toFixed(1) : 0,
    walkSpeed: +P.walkSpeed.toFixed(3), hips_y: [+st.hipMin.toFixed(3), +st.hipMax.toFixed(3)], kneeMin_deg: +st.kneeMin.toFixed(1),
    root: anim.root.pos.toArray().map((x) => +x.toFixed(3)), yaw_deg: +(anim.root.yaw * 180 / Math.PI).toFixed(1),
    peek: st.peek.length ? { first: st.peek[0], full: hold[0], lastHold: hold[hold.length - 1], last: st.peek[st.peek.length - 1] } : null,
    events: log.filter((e) => e.type !== "footfall"),
  }, null, 1));
}
process.stdout.write(JSON.stringify({ name: "anderson", script, frames, events: log, box: opt.box ? opt.box.split(",").map(Number) : [-0.9, 0.9, -0.05, 1.85, -0.9, 0.9] }));
