// Run Ethan's animator in node and print frames for offline drawing (tools/stick_ethan.py for sticks,
// tools/creature_pose.py for the splats once his rig exists):
//   node tools/pose_dump_ethan.mjs "<commands>" [--rig=path --every=0.1 --skip=0 --at=t0,t1,... --total=6 --dt=0.016667
//        --hitch=0.05@1.2,0.05@2.4 --stats=1 --P=bodyH:0.3,burstiness:0 --out=frames.json]
// Commands are  time:what[=args]  separated by spaces, applied in order:
//   speed=v (m/s, negative backs away)   stop   yaw=deg   steady[=0|1]   look=x,y,z   nolook   orbit=radius,height,degPerSec
//   rear=0..1   hiss   lunge=x,z   teleport=x,z,yawDeg   face=0|1
// The rig is public/creatures/ethan.rig.json if it exists, or the stand-in (debug/ethan/standin.rig.json).
// Frames go to stdout (or --out) as JSON; --stats=1 prints the checks to stderr: NaNs, the furthest any wrist, ankle or the
// head went in one frame (cm, and as m/s), how far a planted hand or foot moved (mm), how far short a limb fell (mm).
import fs from "node:fs";
import * as THREE from "three";
import { EthanAnimator } from "../src/creatures/ethan.js";

const [script = "", ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.join("=")]; }));
const rigPath = opt.rig ?? (fs.existsSync("public/creatures/ethan.rig.json") ? "public/creatures/ethan.rig.json" : "debug/ethan/standin.rig.json");
const rig = JSON.parse(fs.readFileSync(rigPath, "utf8"));
const params = opt.P ? Object.fromEntries(opt.P.split(",").map((kv) => { const [k, v] = kv.split(":"); return [k, Number(v)]; })) : {};
const anim = new EthanAnimator(rig, params);
const cmds = script.split(/\s+/).filter(Boolean).map((c) => { const i = c.indexOf(":"); const [what, args] = c.slice(i + 1).split("="); return { t: Number(c.slice(0, i)), what, args: args ? args.split(",") : [] }; }).sort((a, b) => a.t - b.t);
const total = Number(opt.total ?? (cmds.length ? cmds[cmds.length - 1].t + 3 : 5));
const at = opt.at ? opt.at.split(",").map(Number) : null;
const every = Number(opt.every ?? 0.1), skip = Number(opt.skip ?? 0), dt0 = Number(opt.dt ?? 1 / 60);
const hitches = opt.hitch ? opt.hitch.split(",").map((x) => { const [d, t] = x.split("@").map(Number); return { d, t, done: false }; }) : [];
const frames = [], log = [];
let t = 0, next = at ? 0 : skip, k = 0, ci = 0, orbit = null, tele = false, n = 0;
const r3 = (v) => v.toArray().map((x) => +x.toFixed(4));
const W = (v) => anim.toWorld(v.clone());
// what is watched for jumps: every wrist and ankle, and the head
const watch = () => { const o = {}; for (const l of anim.limbs) o[l.name] = W(l.end.wp); o.head = anim.headWorld(new THREE.Vector3()); return o; };
const st = { nan: 0, slide: 0, slideAt: null, short: 0, shortAt: null, steps: 0, most: {}, plantedMin: 99, hipY: [9, -9], headY: [9, -9], phaseOf: {} };
let was = watch(), wasPlant = {};
const phaseName = () => anim.lunging ? "lunge:" + anim.lunging : anim.rearing > 0.02 ? "rear" : Math.abs(anim.speed) > 0.03 || anim.yawRate !== 0 ? "move" : "still";
while (t <= total + 1e-6) {
  tele = false;
  while (ci < cmds.length && cmds[ci].t <= t + 1e-9) {
    const { what, args } = cmds[ci++], a = args.map(Number);
    if (what === "look") { orbit = null; anim.want.look = new THREE.Vector3(a[0], a[1], a[2]); }
    else if (what === "nolook") { orbit = null; anim.want.look = null; }
    else if (what === "orbit") { orbit = { r: a[0], h: a[1], w: a[2] * Math.PI / 180, t0: t }; anim.want.look = new THREE.Vector3(); }
    else if (what === "speed") anim.want.speed = a[0];
    else if (what === "stop") anim.want.speed = 0;
    else if (what === "yaw") anim.want.yaw = a[0] * Math.PI / 180;
    else if (what === "steady") anim.want.steady = args.length ? !!a[0] : true;
    else if (what === "face") anim.want.face = !!a[0];
    else if (what === "rear") anim.want.rear = a[0];
    else if (what === "hiss") anim.hiss();
    else if (what === "lunge") anim.lunge(new THREE.Vector3(a[0], 0, a[1]));
    else if (what === "teleport") { anim.teleport(new THREE.Vector3(a[0], 0, a[1]), a[2] * Math.PI / 180); tele = true; }
    else console.error("unknown command", what);
  }
  if (orbit) { const a = orbit.w * (t - orbit.t0); anim.want.look.set(anim.root.pos.x + orbit.r * Math.sin(a), orbit.h, anim.root.pos.z + orbit.r * Math.cos(a)); }
  let dt = dt0;
  for (const h of hitches) if (!h.done && t >= h.t) { h.done = true; dt = h.d; }
  anim.update(dt);
  t += dt; n++;
  for (const e of anim.events) { log.push({ t: +t.toFixed(3), ...e, pos: e.pos ? r3(e.pos) : undefined }); if (e.type === "step") st.steps++; }

  // --- checks
  const { q, t: tr } = anim.rig.deltas();
  if (q.some((x) => !Number.isFinite(x)) || tr.some((x) => !Number.isFinite(x))) st.nan++;
  const now = watch(), ph = phaseName();
  if (!tele) for (const key in now) {
    const d = now[key].distanceTo(was[key]), m = st.most[key] ??= { cm: 0, mps: 0, t: 0, during: "" };
    if (d * 100 > m.cm) { m.cm = d * 100; m.mps = d / dt; m.t = +t.toFixed(3); m.during = ph; }
    const g = st.phaseOf[ph] ??= { limb: 0, head: 0 };
    if (key === "head") g.head = Math.max(g.head, d * 100); else g.limb = Math.max(g.limb, d * 100);
  }
  was = now;
  for (const l of anim.limbs) {
    // a hand or foot that is down must stay exactly where it was put (unless the limb could not reach: that is `short`)
    const down = !l.swinging && !l.inAir && l.drop === 0;
    if (down && l.short === 0 && !tele) {
      const p = wasPlant[l.name];
      if (p && p.plant.equals(l.plant)) { const d = Math.hypot(now[l.name].x - p.w.x, now[l.name].z - p.w.z) * 1000; if (d > st.slide) { st.slide = d; st.slideAt = [l.name, +t.toFixed(3)]; } }
      else wasPlant[l.name] = { plant: l.plant.clone(), w: now[l.name].clone() };
    } else delete wasPlant[l.name];
    if (l.short * 1000 > st.short) { st.short = l.short * 1000; st.shortAt = [l.name, +t.toFixed(3), ph]; }
  }
  st.plantedMin = Math.min(st.plantedMin, anim.planted);
  const hy = anim.b.hips.wp.y, hd = now.head.y;
  st.hipY = [Math.min(st.hipY[0], hy), Math.max(st.hipY[1], hy)]; st.headY = [Math.min(st.headY[0], hd), Math.max(st.headY[1], hd)];

  const due = at ? (k < at.length && t >= at[k] - 1e-9) : t >= next - 1e-9;
  if (due) {
    k++; next += every;
    const props = [];
    if (anim.want.look) { const e = anim.rig.point(anim.b.head, anim.eyesRest), c = anim.toCreature(anim.want.look.clone()); const d = c.sub(e).setLength(0.3).add(e); props.push({ a: r3(e), b: r3(d) }); }
    frames.push({
      time: +t.toFixed(3), q: q.map((x) => +x.toFixed(5)), t: tr.map((x) => +x.toFixed(5)), root: [...anim.root.pos.toArray(), anim.root.yaw], props,
      phase: +anim.phase.toFixed(3), speed: +anim.speed.toFixed(3), rear: +anim.rearing.toFixed(3), lunging: anim.lunging, look: anim.want.look ? r3(anim.want.look) : null,
      // every bone's joint and tail in the world, for drawing sticks without doing the skinning again
      bones: anim.rig.bones.map((b) => [r3(W(b.wp)), r3(W(anim.rig.point(b, b.tail)))]),
      limbs: anim.limbs.map((l) => ({ name: l.name, down: !l.swinging && !l.inAir, air: +l.air.toFixed(2), plant: r3(l.plant) })),
      face: r3(anim.faceDir(new THREE.Vector3())), eye: r3(anim.eyeWorld(new THREE.Vector3())),
    });
  }
}
if (opt.stats) {
  const most = Object.fromEntries(Object.entries(st.most).map(([key, m]) => [key, `${m.cm.toFixed(2)} cm (${m.mps.toFixed(2)} m/s) at ${m.t} ${m.during}`]));
  const by = Object.fromEntries(Object.entries(st.phaseOf).map(([key, g]) => [key, { limb_cm: +g.limb.toFixed(2), head_cm: +g.head.toFixed(2) }]));
  console.error(JSON.stringify({
    rig: rigPath, bones: rig.bones.length, limbs: anim.limbs.length, frames: n, dt: +dt0.toFixed(5), nan: st.nan,
    mostInOneFrame: most, mostByPhase: by,
    plantedSlide_mm: +st.slide.toFixed(3), slideAt: st.slideAt, shortfall_mm: +st.short.toFixed(1), shortAt: st.shortAt,
    steps: st.steps, fewestDown: st.plantedMin, hips_y: st.hipY.map((x) => +x.toFixed(3)), head_y: st.headY.map((x) => +x.toFixed(3)),
    root: r3(anim.root.pos), yaw_deg: +(anim.root.yaw * 180 / Math.PI).toFixed(1),
    events: log.filter((e) => e.type !== "step"),
  }, null, 1));
}
const out = JSON.stringify({ name: "ethan", rig: rigPath, script, names: rig.bones.map((b) => b.name), parents: rig.bones.map((b) => b.parent), frames, events: log, box: opt.box ? opt.box.split(",").map(Number) : [-1.0, 1.0, -0.05, 1.0, -1.1, 1.1] });
if (opt.out) fs.writeFileSync(opt.out, out); else process.stdout.write(out);
