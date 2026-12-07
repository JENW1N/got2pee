// Ethan. He is on the floor.
//
// He was captured standing. Here he is laid belly-down and slung low between eight limbs, the
// way a spider hangs between its legs: his own two arms and two legs, and a second pair of each
// (his own again, hung off the ribs and the waist). Chest a hand's width off the floor, spine
// about level, every elbow and knee up above his back, hands on their fingertips and feet on
// their toes, planted wide. The pack rides on top like an abdomen. The head is the one thing
// that still stands upright: the neck is bent right back so that the face looks where he is
// looking, and it turns and tips further than a neck should.
//
//   the crawl    Hands and feet are planted in the world and the limbs solved back from them
//                (as Bill's feet are), so nothing slides. Two sets of four take turns: left 1,
//                right 2, left 3, right 4, then the other four, so four are always down. Each
//                pair lifts a moment after the pair in front of it. The gait's clock waits for a
//                set that is still up, a step is timed for the speed he is about to have, and a
//                limb the body has left behind steps early. He turns by walking the limbs round,
//                on the spot if need be; the faster he goes the less sharply he can turn
//                (P.limbSpeed), and facing the wrong way he turns first and then goes.
//   the bursts   Spiders do not walk; they are still, then somewhere else. Asked for a speed
//                he scuttles above it and freezes, over and over, averaging what was asked
//                (P.burstiness, or want.steady for a plain crawl).
//   still        Very still. One limb lifts and sets itself down again now and then, or a front
//                hand comes up slowly and feels the air; the weight shifts by a finger's width;
//                the head goes on looking, and tips over to one side. Standing, he turns to face
//                what he looks at (want.face).
//   the rear     want.rear (0..1): the front of him comes up off the floor, the two front pairs
//                of limbs with it, spread and shaking. What a spider does before it strikes. He
//                can walk like that, on the back four. Dropping out of it the hands step down.
//   the hiss     hiss(), or want.hiss going true: a shudder through the body, the knees and
//                elbows, the head pushed forward. Sends { type: "hiss" }; the sound is the game's.
//   the lunge    lunge(target): he draws back and down, then goes: about a body length, low and
//                fast, limbs thrown ahead, and gathers himself after. Out of a rear he stays up
//                through the leap and comes down on it. A target well off his nose he turns to
//                first. lungeStart, lungeLand; `lunging` is "coil", "spring", "recover" or null.
//
// Everything is continuous except teleport(): no hand, foot or head jumps between frames at any
// frame rate (debug/ethan/anim/battery.mjs and fuzz.mjs measure it).
//
// The skeleton it expects (tools/creature_rig.py builds it; every length and position is read
// from the rig json, none is written here). Rest pose is standing, arms at the sides:
//   hips > spine > chest > upperChest > neck > head
//   upperChest > clavicleL/R > upperArmL/R > foreArmL/R > (foreTwistL/R, handL/R)
//   hips > thighL/R > shinL/R > footL/R > toeL/R
//   chest > upperArm2L/R > foreArm2L/R > hand2L/R        the second arms
//   hips > thigh2L/R > shin2L/R > foot2L/R               the second legs
//   upperChest > pack
// A limb whose bones are missing is simply not there (it runs on Anderson's skeleton as a
// four-limbed thing).
//
// Events, for sound: { type: "step", pos (world), strength (0.1 to 0.5), limb } at every hand or
// foot coming down; "hiss"; "lungeStart"; "lungeLand" { pos }.
//
// Pure maths (three.js only): tools/pose_dump_ethan.mjs runs this file in node, and
// tools/stick_ethan.py draws what it did.
import * as THREE from "three";
import { Rig, X, Y, Z, aim, limbIK, Spring, Spring3, noise, rand, smooth, lerp, damp } from "./rig.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const TAU = Math.PI * 2, RAD = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;
const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
// a step's travel, 0..1: quickly up to speed, steady across, quickly down (its fastest is 1.28 times its average; a smoothstep's is 1.5)
const glide = (x) => { const r = 0.22, v = 1 / (1 - r); x = clamp(x, 0, 1); return x < r ? 0.5 * v * x * x / r : x > 1 - r ? 1 - 0.5 * v * (1 - x) * (1 - x) / r : v * (x - r / 2); };
const airOf = (pair, rear) => (pair === 0 ? smooth(0.02, 0.75, rear) : smooth(0.2, 1, rear));      // how far up a rear puts a front limb
const crossed = (a, b, x) => (a <= b ? x > a && x <= b : x > a || x <= b);      // did a clock going a -> b (wrapping at 1) pass x?

export const ETHAN = {
  scale: 1.0,             // he is rigged at his own height
  // --- how he holds himself (metres and degrees, his own units)
  bodyH: 0.29,            // his hips above the floor
  noseDown: 7,            // the spine slopes down toward the head: the chest hangs lower than the hips
  centre: 0.44,           // where along hips -> neck the middle of him (the root: what the game places and turns) is
  spread: [26, 74, 108, 146],      // degrees off straight ahead that each pair reaches: arms, second arms, second legs, legs
  reach: [0.66, 0.62, 0.62, 0.64], // how far out each plants, as a fraction of the limb's length (less = elbows and knees higher)
  poleOut: 0.35,          // elbows and knees point up, and this much outward
  tent: 38,               // degrees below level the hands point: fingertips down, wrists up
  tiptoe: 52,             // ...and the feet: on the balls of them, heels high
  tiptoeWhole: 30,        // ...a foot that is one bone from ankle to toe tip (the second legs) is held flatter, to stand as tall
  // --- the crawl
  stride: [0.24, 0.40],   // metres the body covers in one whole cycle of the gait (each limb steps once a cycle), slow and flat out
  strideAt: [0.2, 1.4],   // ...and the speeds (m/s) those belong to
  swing: 0.36,            // fraction of a cycle a limb is in the air (under a half, less the ripple: four are always down)
  ripple: 0.035,          // each pair lifts this fraction of a cycle after the pair in front of it
  stepH: [0.055, 0.08],   // how high the hands, and the feet, come off the floor
  accel: 16,              // 1/s: he is still, and then he is moving
  turnRate: 2.4,          // rad/s at most, turning on the spot
  turnSlow: 0.9,          // rad/s he can always steer at, however fast he is going
  limbSpeed: 2.0,         // m/s: the fastest the floor may pass under his outermost hand or foot. Going forward uses it up, so the
                          // faster he goes the less sharply he turns (a limb in the air has to cover about 3.5 times this)
  turnGain: 7,            // 1/s: how hard he comes round to where he wants to face
  turnFirst: [0.7, 1.5],  // radians off his heading at which he starts, and wholly gives up, going forward until he has turned
  burstOn: [0.5, 1.05], burstOff: [0.16, 0.36],   // seconds scuttling, seconds frozen
  burstiness: 1,          // 0 = a steady crawl at want.speed; 1 = bursts whose average is want.speed
  sway: 0.014,            // hips side to side with the gait
  bob: 0.006,             // and up and down: hardly at all (the legs do the walking, the body glides)
  yawWag: 3.2, rollWag: 2.2,       // degrees the body wags and rocks
  spineRipple: 3,         // degrees each joint of the spine bends side to side, a wave running hips to chest
  settle: 0.10,           // standing, a hand or foot this far (m) from where it belongs is picked up and put right
  // --- still
  breathRate: 0.21, breathDepth: 0.005,
  idleTap: [3.5, 9],      // seconds between one limb lifting and setting itself down again
  idleFeel: 0.45,         // how often that is a front hand raised slowly and held out, feeling the air, and not a tap
  // --- the head
  gazeDelay: 0.28,        // seconds the head runs behind what it looks at
  gazeFreq: 1.0,          // Hz of the follow (critically damped): lower = smoother
  headMax: 112,           // degrees it turns off the body: further than a neck should
  headUp: 62, headDown: 28,
  headTurn: 420,          // degrees a second it can come round at: it never jumps
  tiltEvery: [3, 9],      // seconds between tilts
  tiltAngle: [14, 38],    // degrees
  tiltSnap: 0.3,          // how often a tilt is a snap and not a slow tip
  squareAt: 55,           // standing, he turns to face what he looks at once it is this far off his nose...
  squareDelay: 0.35,      // ...for this long (want.face)
  // --- the threat
  rearAngle: 50,          // degrees the front of him comes up
  rearRate: [5.5, 3.2],   // 1/s up, 1/s down
  rearBack: 0.07,         // his weight goes back onto the four behind
  rearLift: 6,            // 1/s: the fastest a hand is taken up (all the way in a sixth of a second)
  rearLand: 0.17,         // seconds a raised hand takes to come down onto the floor when he drops out of it
  hissTime: 0.75,         // seconds the shudder takes to die
  hissFreq: 13,           // Hz (it has to survive 30 frames a second)
  // --- the lunge
  lungeLen: 1.1,          // metres at most (about his own length)
  lungeStop: 0.45,        // he lands this far short of what he went for: in its face, not through it
  lungeCoil: 0.2, lungeTime: 0.26, lungeRecover: 0.55,
  // --- the pack
  packFreq: 4.2, packZeta: 0.38, packMax: 0.035,
};

// the four pairs, front to back. reach direction and length come from P.spread / P.reach by `pair`.
const PAIRS = [
  { pair: 0, arm: true, upper: "upperArm", lower: "foreArm", end: "hand" },
  { pair: 1, arm: true, upper: "upperArm2", lower: "foreArm2", end: "hand2" },
  { pair: 2, arm: false, upper: "thigh2", lower: "shin2", end: "foot2" },
  { pair: 3, arm: false, upper: "thigh", lower: "shin", end: "foot", toe: "toe" },
];

const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _o = V(), _p = V(), _n = V(), _t = V();
const _q = Q(), _q2 = Q(), _q3 = Q();

export class EthanAnimator {
  constructor(rigJson, opts = {}) {
    const P = this.P = { ...ETHAN, ...opts };
    this.rig = new Rig(rigJson);
    const r = this.rig, b = this.b = Object.fromEntries(r.bones.map((x) => [x.name, x]));
    this.root = { pos: V(), yaw: 0 };              // world placement of the middle of him, on the floor
    this.vel = V(); this.speed = 0; this.yawRate = 0;
    // what the game asks for. speed: m/s along his heading (negative backs away). yaw: the heading. look: a world point,
    // or null. rear: 0..1. face: standing still he turns to face what he looks at (he then sets want.yaw himself).
    // hiss: going true hisses once. steady: no bursts.
    this.want = { speed: 0, yaw: 0, look: null, rear: 0, face: true, hiss: false, steady: false };
    this.t = 0; this.phase = 0; this.bodyPh = 0; this.walking = false; this.walkBlend = 0; this.cycle = 1; this.cadence = 0; this.vPlan = 0;
    this.events = []; this.pending = []; this.inUpdate = false;
    const hl = b.head.tail.distanceTo(b.head.rest);
    this.eyesRest = rigJson.eyes ? V(...rigJson.eyes) : V(b.head.rest.x, b.head.rest.y + 0.4 * hl, b.head.rest.z + 0.42 * hl);
    this.headMid = V().addVectors(b.head.rest, b.head.tail).multiplyScalar(0.5);
    this.torsoLen = b.neck.rest.y - b.hips.rest.y;
    this.hipsZ = -P.centre * this.torsoLen;

    // --- the body, as update() leaves it for pose(): where the hips are and how the trunk is turned
    this.body = { x: 0, y: P.bodyH, z: this.hipsZ, pitch: 90 + P.noseDown, yaw: 0, roll: 0, arch: 0, rip: [0, 0, 0] };
    this.rear = 0; this.rearWant = 0; this.hissK = 0; this.hissT = 9; this.hissPh = 0; this.hissWas = false;
    this.impact = new Spring(5, 0.5);
    this.breath = 0;
    this.burst = { on: true, t: 0, n: 1, was: false };
    this.sq = { t: 0, on: false };
    this.idle = { next: lerp(P.idleTap[0], P.idleTap[1], rand(3, 9)), n: 0 };
    this.L = { phase: null, turning: false, reared: false, t: 0, from: V(), to: V(), yaw0: 0, yaw1: 0, dist: 0, crouch: 0, x: 0 };
    this.gazeYaw = new Spring(P.gazeFreq, 1.0); this.gazePitch = new Spring(P.gazeFreq, 1.0);
    this.gazeLine = []; this.gazeInit = false; this.gSide = 0; this.headRel = 0; this.gp = 0; this.headInit = false;
    this.tilt = { from: 0, to: 0, t0: -100, dur: 1, next: 2 + 4 * rand(1, 5), hold: 2, phase: "rest" };
    this.tiltNow = 0;
    this.pack = b.pack ? { s: new Spring3(P.packFreq, P.packZeta), carry: V(), init: false } : null;

    // --- the limbs
    this.limbs = [];
    this.poseTrunk(); r.update();
    for (const d of PAIRS) for (const side of [1, -1]) {
      const s = side > 0 ? "L" : "R", upper = b[d.upper + s], lower = b[d.lower + s], end = b[d.end + s];
      if (!upper || !lower || !end) continue;
      const len = upper.len + lower.len, toe = d.toe ? b[d.toe + s] : null;
      // how high the wrist or ankle is carried when the fingers or toes are down
      const endA = (d.arm ? P.tent : toe ? P.tiptoe : P.tiptoeWhole) * RAD;
      const endH = end.len * Math.sin(endA) + (d.arm ? 0.014 : 0.022);
      const attach = upper.wp.clone(), a = P.spread[d.pair] * RAD, dy = attach.y - endH;
      const dist = Math.min(P.reach[d.pair] * len, Math.sqrt(Math.max(1e-4, (0.93 * len) ** 2 - dy * dy)));
      this.limbs.push({
        name: d.end + s, pair: d.pair, side, arm: d.arm, upper, lower, end, toe, len, endH, endA,
        group: (d.pair + (side > 0 ? 0 : 1)) % 2,              // the two sets of four
        home: V(attach.x + side * dist * Math.sin(a), 0, attach.z + dist * Math.cos(a)),      // where its wrist or ankle belongs, on the floor, his own frame
        restPole: d.arm ? V(0, 0, -1) : V(0, 0, 1),            // at rest an elbow points back and a knee forward: that side goes to the pole
        endPole: d.arm ? V(-side, 0, 0) : V(0, 1, 0),          // the palm (it faces the thigh at rest); the top of the foot
        plant: V(), from: V(), to: V(), pos: V(), height: 0, swinging: false, s01: 0, dur: 0.15, liftH: 0.06, fixed: false,
        queued: false, wait: -1, waitDur: 0, waitH: 0, idle: false, err: 0,
        inAir: false, air: 0, lift: 0, airBase: V(),             // off the floor for the threat: how far up the rear puts it (0..1), how far up it is shown
        drop: 0,                                                 // what is left of a step's height when something else took the limb over
        fall: 0, landNow: false,                                 // coming down out of the threat: the height to lose over the step down
        outYaw: 0, short: 0,
      });
    }
    this.turnRadius = this.limbs.reduce((m, l) => m + Math.hypot(l.home.x, l.home.z), 0) / Math.max(1, this.limbs.length);      // how far out his hands and feet are, on average...
    this.reachRadius = this.limbs.reduce((m, l) => Math.max(m, Math.hypot(l.home.x, l.home.z)), 0.3);                             // ...and the furthest
    this.placeLimbs();
    this.aimGaze(0);
    this.pose(0);
  }

  // ------------------------------------------------------------ frames of reference
  toWorld(c, out = V()) { return out.copy(c).multiplyScalar(this.P.scale).applyAxisAngle(Y, this.root.yaw).add(this.root.pos); }
  toCreature(w, out = V()) { return out.copy(w).sub(this.root.pos).applyAxisAngle(Y, -this.root.yaw).multiplyScalar(1 / this.P.scale); }
  // his eyes (midway between them) and the middle of his head, in the world; and the way his face points
  eyeWorld(out = V()) { return this.toWorld(this.rig.point(this.b.head, this.eyesRest, out), out); }
  headWorld(out = V()) { return this.toWorld(this.rig.point(this.b.head, this.headMid, out), out); }
  faceDir(out = V()) { return out.set(0, 0, 1).applyQuaternion(this.b.head.wq).applyAxisAngle(Y, this.root.yaw); }
  emit(e) { (this.inUpdate ? this.events : this.pending).push(e); }

  // where a limb's hand or foot belongs if the middle of him were at `pos`, heading `yaw` (world)
  homeAt(l, pos, yaw, out = V()) { return out.copy(l.home).multiplyScalar(this.P.scale).applyAxisAngle(Y, yaw).add(pos); }
  placeLimbs() {
    for (const l of this.limbs) {
      this.homeAt(l, this.root.pos, this.root.yaw, l.plant); l.pos.copy(l.plant); l.height = 0;
      l.swinging = false; l.queued = false; l.wait = -1; l.air = 0; l.lift = 0; l.inAir = false; l.drop = 0; l.fixed = false; l.idle = false;
      l.fall = 0; l.landNow = false;
      l.outYaw = this.root.yaw + Math.atan2(l.home.x - l.upper.wp.x, l.home.z - l.upper.wp.z);
    }
  }
  teleport(pos, yaw) {
    this.events.length = 0; this.pending.length = 0;       // (what he did where he was is not news where he is now)
    this.root.pos.copy(pos); this.root.yaw = yaw; this.want.yaw = yaw; this.speed = 0; this.yawRate = 0; this.vel.set(0, 0, 0);
    this.walking = false; this.walkBlend = 0; this.rear = 0; this.rearWant = 0; this.hissK = 0; this.hissT = 9; this.vPlan = 0;
    this.L.phase = null; this.L.crouch = 0; this.L.x = 0; this.burst.on = true; this.burst.t = 0; this.burst.was = false;
    this.sq.t = 0; this.sq.on = false; this.gazeInit = false; this.gazeLine.length = 0; this.headInit = false;
    this.impact.x = 0; this.impact.v = 0;
    if (this.pack) this.pack.init = false;
    this.poseTrunk(); this.rig.update();
    this.placeLimbs();
    this.aimGaze(0);
    this.pose(0);
    return this;
  }

  // ------------------------------------------------------------ what he can be told to do
  hiss() { this.hissT = 0; this.emit({ type: "hiss" }); if (this.pack) this.pack.s.v.y += 0.35 * this.P.scale; return this; }
  // target: a world point (height ignored). False if he is already at it.
  lunge(target) {
    const L = this.L, P = this.P;
    if (L.phase) return false;
    const dx = target.x - this.root.pos.x, dz = target.z - this.root.pos.z, d = Math.hypot(dx, dz);
    L.yaw0 = this.root.yaw; L.yaw1 = d > 1e-4 ? this.root.yaw + wrap(Math.atan2(dx, dz) - this.root.yaw) : this.root.yaw;
    L.dist = clamp(d - P.lungeStop * P.scale, 0.12 * P.scale, P.lungeLen * P.scale);
    L.phase = "coil"; L.t = 0; L.x = 0; L.turning = Math.abs(L.yaw1 - L.yaw0) > 0.45;
    this.emit({ type: "lungeStart" });
    return true;
  }
  get lunging() { return this.L.phase; }      // null | "coil" | "spring" | "recover"
  get rearing() { return this.rear; }         // 0..1: how far up the front of him is now
  get planted() { return this.limbs.filter((l) => !l.swinging && !l.inAir).length; }      // hands and feet on the floor
  // (also: speed, m/s along his heading; yawRate, rad/s; walking; cadence, hands and feet coming down per second while he walks)

  // ------------------------------------------------------------ one frame
  update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    this.events.length = 0;
    if (this.pending.length) { this.events.push(...this.pending); this.pending.length = 0; }
    this.inUpdate = true;
    // (the crawl is advanced in steps of a fiftieth of a second at most, so that what he does is the same at any
    // frame rate; he is posed once, at the end)
    const n = dt > 0 ? Math.ceil(dt / 0.0205) : 0, h = n ? dt / n : 0;
    for (let i = 0; i < n; i++) this.advance(h);
    this.pose(dt);
    this.inUpdate = false;
    return this;
  }

  advance(h) {
    const P = this.P, L = this.L, want = this.want, root = this.root;
    this.t += h;
    if (want.hiss && !this.hissWas) this.hiss();
    this.hissWas = !!want.hiss;

    // --- what he is trying to do
    let target = 0, wantYaw = want.yaw;
    const ws = L.phase ? 0 : (want.speed || 0);
    const lookYaw = want.look ? Math.atan2(want.look.x - root.pos.x, want.look.z - root.pos.z) : null;
    if (Math.abs(ws) > 0.03) {
      const B = this.burst;
      if (!B.was) { B.was = true; B.on = true; B.n++; B.t = lerp(P.burstOn[0], P.burstOn[1], rand(B.n, 3)); }
      if (want.steady || P.burstiness <= 0) target = ws;
      else {
        B.t -= h;
        if (B.t <= 0) { B.on = !B.on; B.n++; const r = B.on ? P.burstOn : P.burstOff; B.t = lerp(r[0], r[1], rand(B.n, 3)); }
        const on = (P.burstOn[0] + P.burstOn[1]) / 2, off = (P.burstOff[0] + P.burstOff[1]) / 2;
        target = B.on ? ws * (on + P.burstiness * off) / on : ws * (1 - P.burstiness);      // (over a scuttle and a freeze it comes to ws)
      }
      this.sq.t = 0; this.sq.on = false;
    } else {
      this.burst.was = false;
      // standing: the body squares up to what the head is looking at, once it is well off his nose
      if (!L.phase && lookYaw !== null && want.face !== false && this.rear < 0.5) {
        const rel = wrap(lookYaw - root.yaw);
        if (Math.abs(rel) > P.squareAt * RAD) this.sq.t += h; else if (!this.sq.on) this.sq.t = 0;
        if (this.sq.t > P.squareDelay) this.sq.on = true;
        if (this.sq.on) { want.yaw = wantYaw = root.yaw + rel; if (Math.abs(rel) < 5 * RAD) { this.sq.on = false; this.sq.t = 0; } }
      } else { this.sq.t = 0; this.sq.on = false; }
    }

    // --- the lunge takes him over
    let crouch = 0;
    if (L.phase === "coil" && L.turning) {
      // (what he went for is well off his nose: he comes round to it on his hands and feet first, as he turns anywhere)
      wantYaw = want.yaw = L.yaw1;
      if (Math.abs(wrap(L.yaw1 - root.yaw)) < 0.4) { L.turning = false; L.yaw0 = root.yaw; L.yaw1 = root.yaw + wrap(L.yaw1 - root.yaw); L.t = 0; }
    } else if (L.phase === "coil") {
      L.t += h; const k = clamp(L.t / P.lungeCoil, 0, 1), y = L.yaw0 + (L.yaw1 - L.yaw0) * ease(k);
      this.yawRate = (y - root.yaw) / h; root.yaw = y; want.yaw = L.yaw1;
      this.speed = damp(this.speed, 0, 30, h); crouch = ease(k);
      if (k >= 1) {
        L.phase = "spring"; L.t = 0; L.x = 0; L.from.copy(root.pos);
        L.to.copy(root.pos).addScaledVector(_a.set(Math.sin(L.yaw1), 0, Math.cos(L.yaw1)), L.dist);
        // every limb goes for where it will belong when he lands: the front ones first and furthest, the back ones pushing off
        const T = P.lungeTime, fwd = _a;
        for (const l of this.limbs) {
          if (l.swinging) { l.swinging = false; l.plant.copy(l.pos); l.drop += l.height; l.height = 0; }      // (caught mid step: it goes from where it is)
          if (l.inAir) continue;
          l.queued = false; l.fixed = true;
          this.homeAt(l, L.to, L.yaw1, l.to).addScaledVector(fwd, [0.14, 0.06, 0, 0][l.pair] * P.scale);
          l.wait = [0, 0.05, 0.12, 0.16][l.pair] * T; l.waitDur = [0.86, 0.88, 0.9, 0.92][l.pair] * T; l.waitH = [0.13, 0.09, 0.07, 0.07][l.pair] * P.scale;
        }
      }
    } else if (L.phase === "spring") {
      L.t += h; const x = clamp(L.t / P.lungeTime, 0, 1), a = 0.17, s = x < a ? x * x / a : 1 - (1 - x) * (1 - x) / (1 - a);
      _a.lerpVectors(L.from, L.to, s);
      this.vel.copy(_a).sub(root.pos).multiplyScalar(1 / h); root.pos.copy(_a);
      this.speed = this.vel.length(); this.yawRate = 0; L.x = x; crouch = 1 - x;
      if (x >= 1) {
        L.phase = "recover"; L.t = 0; this.speed = 0; this.vel.set(0, 0, 0); this.impact.kick(-0.9);
        this.emit({ type: "lungeLand", pos: root.pos.clone() });
      }
    } else if (L.phase === "recover") {
      L.t += h; this.speed = 0; this.yawRate = damp(this.yawRate, 0, 20, h); L.x = 0;
      if (L.t >= P.lungeRecover) L.phase = null;
    }
    L.crouch = L.phase === "spring" || (L.phase === "coil" && !L.turning) ? crouch : damp(L.crouch, 0, 9, h);

    // --- drive
    const turning = L.phase === "coil" && L.turning;
    if (!L.phase || L.phase === "recover" || turning) {
      if (!L.phase || turning) {
        const dyaw = wrap(wantYaw - root.yaw);
        target *= 1 - smooth(P.turnFirst[0], P.turnFirst[1], Math.abs(dyaw));      // facing the wrong way he turns first, on the spot, then goes
        this.speed = damp(this.speed, target, P.accel, h);
        if (Math.abs(this.speed) < 0.01 && target === 0) this.speed = 0;
        const sc = P.scale, most = (v) => Math.max(P.turnSlow, Math.min(P.turnRate, (P.limbSpeed - Math.abs(v) / sc) / this.reachRadius));
        const turn = clamp(dyaw * P.turnGain, -most(this.speed), most(this.speed));
        this.yawRate = damp(this.yawRate, turn, 20, h);
        this.vPlan = Math.abs(target) / sc + Math.min(Math.abs(dyaw * P.turnGain), most(target)) * this.turnRadius;
        if (Math.abs(dyaw) < 0.002 && Math.abs(this.yawRate) < 0.02) { this.yawRate = 0; root.yaw += dyaw; }
        root.yaw += this.yawRate * h;
      }
      this.vel.set(Math.sin(root.yaw), 0, Math.cos(root.yaw)).multiplyScalar(this.speed);
      root.pos.addScaledVector(this.vel, h);
    }
    if (L.phase && !turning) this.vPlan = 0;

    // --- rearing up, the shudder, breath
    // (lunging out of a rear, the front of him stays up through the leap and comes down on what he went for)
    if (!L.phase) L.reared = this.rear > 0.5;
    const wr = L.phase === "coil" || L.phase === "spring" ? (L.reared ? 1 : 0) : L.phase ? 0 : clamp(want.rear || 0, 0, 1);
    this.rearWant = wr;
    this.rear = damp(this.rear, wr, L.phase === "recover" ? 11 : wr > this.rear ? P.rearRate[0] : P.rearRate[1], h);
    if (this.rear < 1e-4 && wr === 0) this.rear = 0;
    this.hissT += h; this.hissPh = (this.hissPh + h * P.hissFreq) % 1;
    this.hissK = damp(this.hissK, this.hissT < P.hissTime * 3 ? Math.exp(-this.hissT / (P.hissTime * 0.4)) : 0, 45, h);      // (followed, so a second hiss on top of the first does not start from nothing)
    if (this.hissK < 1e-4) this.hissK = 0;
    this.breath += h * P.breathRate;
    this.impact.step(0, h);

    this.stepLimbs(h);
    this.aimGaze(h);
  }

  // ------------------------------------------------------------ hands and feet, in the world
  liftLimb(l, dur, height, fixed = false) {
    l.swinging = true; l.s01 = 0; l.dur = dur; l.liftH = height; l.fixed = fixed; l.queued = false; l.wait = -1; l.fall = 0;
    l.from.copy(l.plant);
  }
  stepLimbs(h) {
    const P = this.P, root = this.root, L = this.L, sc = P.scale;
    const v = Math.abs(this.speed) / sc, vEff = v + Math.abs(this.yawRate) * this.turnRadius;
    const lunging = (L.phase === "coil" && !L.turning) || L.phase === "spring";
    const up = (g) => this.limbs.some((l) => l.group === g && (l.swinging || l.wait >= 0));
    if (!this.walking && vEff > 0.06 && !lunging) {
      // the first four lift at once (the other four, if one of them is already off the floor); a limb that was only fidgeting is put down
      this.walking = true; this.phase = (up(1) && !up(0) ? 0.5 : 1) - 1e-4;
      for (const l of this.limbs) if (l.idle) { l.idle = false; l.dur = Math.min(l.dur, 0.12); }
    } else if (this.walking && (vEff < 0.025 || lunging)) { this.walking = false; for (const l of this.limbs) l.queued = false; }
    this.walkBlend = damp(this.walkBlend, this.walking ? 1 : 0, 10, h);
    const stride = (x) => lerp(P.stride[0], P.stride[1], smooth(P.strideAt[0], P.strideAt[1], x));
    const T = this.cycle = stride(vEff) / Math.max(vEff, 0.05);
    // (a step is timed for what he is about to be doing, not for the first instant of doing it)
    const vP = Math.max(vEff, lunging ? 0 : this.vPlan), Tp = stride(vP) / Math.max(vP, 0.05);
    this.cadence = this.walking ? this.limbs.length / T : 0;
    const was = this.phase;
    if (this.walking) {
      // (the clock does not go on to the other four while any of these four is still up, or still waiting to go: when he speeds
      // up under a step already begun the clock waits for it, and the two sets can never fall into blocking each other)
      const g = this.phase < 0.5 ? 0 : 1, edge = g ? 1 : 0.5;
      let p = this.phase + h / T;
      if (p >= edge && this.limbs.some((l) => l.group === g && (l.swinging || l.wait >= 0 || l.queued))) p = edge - 1e-6;
      this.phase = p % 1;
    }
    // (the body's own sway keeps time with the gait, and catches up with it when the gait starts afresh: it never jumps)
    const off = ((this.phase - this.bodyPh) % 1 + 1.5) % 1 - 0.5;
    this.bodyPh = ((this.bodyPh + (this.walking ? h / T : 0) + off * (1 - Math.exp(-5 * h))) % 1 + 1) % 1;
    const stepH = (l) => (l.arm ? P.stepH[0] : P.stepH[1]) * sc;
    // pulled out nearly straight: the body has left it behind
    const stretched = (l) => this.toCreature(_c.copy(l.plant)).setY(l.endH).distanceTo(l.upper.wp) > 0.975 * l.len;

    for (const l of this.limbs) {
      const front = l.pair < 2;
      l.drop *= Math.exp(-h / 0.06); if (l.drop < 1e-5) l.drop = 0;
      // --- off the floor for the threat: the two front pairs, the second pair later and less. A limb is up while the rear he is
      // asked for puts it well up, and down and walking otherwise: it is never left hovering a finger off the floor.
      const goal = front ? airOf(l.pair, this.rearWant) : 0;
      if (!l.inAir && goal >= 0.25) {
        l.inAir = true; l.lift = 0; l.airBase.set(l.pos.x, root.pos.y, l.pos.z); l.drop += l.height; l.height = 0; l.fall = 0;
        l.swinging = false; l.queued = false; l.wait = -1; l.landNow = false;
      }
      if (l.inAir) {
        // how far up it is shown: after the rear itself, from nothing, and no faster than a limb goes
        l.air = airOf(l.pair, this.rear); l.lift += clamp(l.air - l.lift, -P.rearLift * h, P.rearLift * h);
        // he is dropping out of it, and the chest has come down far enough for the hand to reach the floor: pose() starts the
        // step down, from exactly where the hand is
        if (goal < 0.2 && l.air < 0.6) l.landNow = true;
        // (where it would come down: under where it belongs now. Left where it was lifted from for the first of the way up.)
        this.homeAt(l, root.pos, root.yaw, _a);
        l.airBase.lerp(_a, 1 - Math.exp(-30 * smooth(0.08, 0.4, l.lift) * h));
        continue;
      }

      // --- the gait's own clock
      if (this.walking && !l.swinging && l.wait < 0) {
        const at = (l.group * 0.5 + l.pair * P.ripple) % 1;
        if (crossed(was, this.phase, at)) l.queued = true;
      }
      // (a limb left behind does not wait for its turn, only for the other four to be down)
      if (this.walking && !l.swinging && l.wait < 0 && !l.queued && stretched(l)) l.queued = true;
      // (never while any of the other four is up, unless it is being dragged and five are down)
      if (l.queued && !l.swinging && (!up(1 - l.group) || (l.short > 0.02 && this.planted > 4))) {
        this.liftLimb(l, clamp(P.swing * Tp, 0.06, 0.4), stepH(l) * lerp(0.8, 1.15, smooth(0.2, 1.2, vP)));
      }
      // --- a lift that was told to wait (the lunge; putting a set of four right): its time comes, or the body pulls it off the floor
      if (l.wait >= 0 && !l.swinging) { l.wait -= h; if (l.wait < 0 || stretched(l)) this.liftLimb(l, l.waitDur, l.waitH, l.fixed); }

      if (l.swinging) {
        // (a step begun slowly is hurried along if he speeds up under it)
        if (this.walking && !l.fixed && !l.fall) l.dur = Math.min(l.dur, clamp(P.swing * Tp, 0.06, 0.4));
        l.s01 += h / l.dur;
        if (!l.fixed) {
          // where it belongs when it lands, and half of what the body will do while it is down after that
          const left = Math.max(0, 1 - l.s01) * l.dur, lead = this.walking ? left + (1 - P.swing) * Tp * 0.5 : left;
          _b.copy(root.pos).addScaledVector(this.vel, lead);
          this.homeAt(l, _b, root.yaw + this.yawRate * lead, _a);
          if (l.idle) _a.copy(l.to);
          // (it is steered there, not put there: what he is doing can change under a limb that is in the air)
          const lim = (Math.abs(this.speed) + (Math.abs(this.yawRate) * this.reachRadius + 2.5) * sc) * h, d = _c.copy(_a).sub(l.to), n = d.length();
          if (l.s01 <= h / l.dur + 1e-9) l.to.copy(_a); else if (n > lim) l.to.addScaledVector(d, lim / n); else l.to.copy(_a);
        }
        const s = clamp(l.s01, 0, 1);
        l.pos.lerpVectors(l.from, l.to, glide(s)); l.height = l.liftH * 4 * s * (1 - s) + l.fall * (1 - ease(s));
        if (l.s01 >= 1) {
          l.swinging = false; l.plant.copy(l.to); l.pos.copy(l.to); l.height = 0; l.fixed = false; l.fall = 0;
          const loud = l.idle ? 0.12 : lerp(0.16, 0.42, smooth(0.15, 1.3, vEff)) * (l.arm ? 0.85 : 1.1) * lerp(0.8, 1.2, rand(Math.floor(this.t * 91.7), l.pair * 2 + l.side));
          l.idle = false;
          this.emit({ type: "step", pos: l.plant.clone(), strength: lunging || L.phase === "recover" ? Math.max(loud, 0.45) : loud, limb: l.name });
        }
      } else { l.pos.copy(l.plant); l.height = 0; }
    }

    // --- standing: the set of four that is furthest out of place is picked up and put right, then the other
    if (!this.walking && !lunging) {
      const err = [0, 0];
      for (const l of this.limbs) {
        if (l.inAir) continue;
        const e = this.homeAt(l, root.pos, root.yaw, _a).distanceTo(l.swinging ? l.to : l.plant) / sc;
        l.err = e;
        // (and a limb the body has left behind altogether, pulled out straight, does not wait its turn)
        if (!l.swinging && l.wait < 0 && stretched(l)) this.liftLimb(l, 0.14, stepH(l));
        if (!l.swinging && l.wait < 0) err[l.group] = Math.max(err[l.group], e);
      }
      const g = err[0] >= err[1] ? 0 : 1;
      if (err[g] > P.settle && !up(0) && !up(1) && L.phase !== "recover") {
        for (const l of this.limbs) if (l.group === g && !l.inAir && l.err > P.settle * 0.45) {
          l.wait = l.pair * 0.03; l.waitDur = 0.17 + 0.25 * Math.min(l.err, 0.3); l.waitH = stepH(l); l.fixed = false;
        }
      } else if (L.phase === "recover" && err[g] > 0.04 && !up(0) && !up(1)) {
        for (const l of this.limbs) if (l.group === g && !l.inAir && l.err > 0.03) { l.wait = l.pair * 0.02; l.waitDur = 0.13; l.waitH = 0.05 * sc; l.fixed = false; }
      }
      // --- and now and then one limb lifts by itself, and is set down again
      const I = this.idle;
      if (!L.phase && this.rear < 0.02 && this.yawRate === 0 && !up(0) && !up(1)) {
        I.next -= h;
        if (I.next <= 0) {
          I.n++; I.next = lerp(P.idleTap[0], P.idleTap[1], rand(I.n, 9));
          const hands = this.limbs.filter((x) => x.pair === 0), feel = hands.length > 0 && rand(I.n, 16) < P.idleFeel;
          const l = feel ? hands[Math.floor(rand(I.n, 11) * hands.length) % hands.length] : this.limbs[Math.floor(rand(I.n, 11) * this.limbs.length) % this.limbs.length];
          if (feel) this.liftLimb(l, lerp(1.1, 1.9, rand(I.n, 12)), lerp(0.11, 0.2, rand(I.n, 13)) * sc);
          else this.liftLimb(l, lerp(0.42, 0.75, rand(I.n, 12)), lerp(0.04, 0.085, rand(I.n, 13)) * sc);
          l.idle = true;
          this.homeAt(l, root.pos, root.yaw, l.to).add(_a.set(rand(I.n, 14) - 0.5, 0, rand(I.n, 15) - 0.5).multiplyScalar(0.05 * sc));
        }
      }
    }
  }

  // ------------------------------------------------------------ where the head points: in the world, late, smooth
  aimGaze(h) {
    const P = this.P, root = this.root;
    let wy, pitch;
    if (this.want.look) {
      const e = this.eyeWorld(_e), c = this.want.look;
      wy = Math.atan2(c.x - e.x, c.z - e.z); pitch = -Math.atan2(c.y - e.y, Math.hypot(c.x - e.x, c.z - e.z)) / RAD;
    } else {      // nothing to look at: it hangs, and hunts slowly from side to side
      wy = root.yaw + 0.7 * noise(this.t * 0.11, 31); pitch = 12 + 9 * noise(this.t * 0.07, 33);
    }
    if (!this.gazeInit) { this.gazeYaw.x = wy; this.gazeYaw.v = 0; this.gazePitch.x = pitch; this.gazePitch.v = 0; this.gazeLine.length = 0; this.gazeInit = true; this.headInit = false; this.gSide = 0; }
    const line = this.gazeLine, last = line.length ? line[line.length - 1].wy : this.gazeYaw.x;
    line.push({ t: this.t, wy: last + wrap(wy - last), pitch });                 // unwrapped, so it never spins the long way
    while (line.length > 2 && line[1].t <= this.t - P.gazeDelay) line.shift();
    const then = line[0];
    const gy = this.gazeYaw.step(then.wy, h), gp = this.gazePitch.step(then.pitch, h);
    // Off the body, within what his neck will do (more than a neck should), keeping to the shoulder it is over when
    // what it looks at passes behind him, and coming round through the front, at a turn, never in a jump.
    let rel = wrap(gy - root.yaw) / RAD;
    if (Math.abs(rel) > 158) { this.gSide ||= Math.sign(rel) || 1; rel = this.gSide * Math.abs(rel); } else if (rel) this.gSide = Math.sign(rel);
    const to = clamp(rel, -P.headMax, P.headMax);
    if (!this.headInit) { this.headRel = to; this.headWorldYaw = root.yaw + to * RAD; this.headInit = true; }
    const wasRel = clamp(wrap(this.headWorldYaw - root.yaw) / RAD, -P.headMax, P.headMax), turn = P.headTurn * h;
    this.headRel = wasRel + clamp(to - wasRel, -turn, turn);
    this.headWorldYaw = root.yaw + this.headRel * RAD;
    this.gp = clamp(gp, -P.headUp, P.headDown);
    // the tilt: slow and held, or a snap
    const tl = this.tilt, t = this.t;
    if (tl.phase === "rest" && t > tl.next) {
      const n = Math.floor(t * 3.3) + 7;
      tl.phase = "over"; tl.from = this.tiltNow; tl.t0 = t; tl.hold = lerp(1.2, 4.5, rand(n, 2));
      tl.to = (rand(n, 3) > 0.5 ? 1 : -1) * lerp(P.tiltAngle[0], P.tiltAngle[1], rand(n, 4));
      tl.dur = rand(n, 5) < P.tiltSnap ? 0.14 : lerp(0.8, 1.8, rand(n, 6));
    } else if (tl.phase === "over" && t > tl.t0 + tl.dur + tl.hold) {
      const n = Math.floor(t * 5.1) + 3;
      tl.phase = "rest"; tl.from = this.tiltNow; tl.to = 0; tl.t0 = t; tl.dur = rand(n, 5) < P.tiltSnap ? 0.16 : 1.3;
      tl.next = t + tl.dur + lerp(P.tiltEvery[0], P.tiltEvery[1], rand(n, 6));
    }
    this.tiltNow = lerp(tl.from, tl.to, smooth(0, tl.dur, t - tl.t0));
  }

  // ------------------------------------------------------------ the pose
  // the trunk from this.body: hips placed and turned, the spine's three joints bent
  poseTrunk() {
    const b = this.b, B = this.body;
    // level is a quarter turn forward from standing; then his own wag (about the vertical) and rock (about his length)
    _q.setFromAxisAngle(Y, B.yaw * RAD).multiply(_q2.setFromAxisAngle(X, B.pitch * RAD)).multiply(_q2.setFromAxisAngle(Y, B.roll * RAD));
    b.hips.q.copy(_q); b.hips.o.set(B.x, B.y, B.z).sub(b.hips.rest);
    // (prone, a joint's own z is the vertical: a turn about it is a bend to the side; about its x, an arch of the back)
    const arch = -B.arch / 3 * RAD;
    for (const [i, name] of ["spine", "chest", "upperChest"].entries()) b[name].q.setFromAxisAngle(Z, B.rip[i] * RAD).multiply(_q2.setFromAxisAngle(X, arch));
  }

  pose(dt) {
    const P = this.P, r = this.rig, b = this.b, B = this.body, L = this.L, t = this.t, sc = P.scale;
    const w = this.walkBlend, ph = this.bodyPh * TAU, rear = this.rear, hk = this.hissK, hp = TAU * this.hissPh, sh = Math.sin(hp);
    const br = Math.sin(this.breath * TAU), still = 1 - w;
    const spring = L.phase === "spring" ? Math.sin(Math.PI * L.x) : 0;
    B.x = w * P.sway * Math.sin(ph) + still * 0.006 * noise(t * 0.19, 3) + 0.004 * hk * sh;
    B.y = P.bodyH + w * P.bob * Math.cos(2 * ph) + P.breathDepth * br * still + this.impact.x * 0.05 - 0.05 * L.crouch + 0.05 * spring - 0.012 * hk - 0.02 * rear;
    B.z = this.hipsZ - P.rearBack * rear - 0.07 * L.crouch * (L.phase === "coil" ? 1 : 0.4) + still * 0.005 * noise(t * 0.13, 5);
    B.pitch = 90 + P.noseDown - 0.42 * P.rearAngle * rear - 11 * spring + 5 * L.crouch + 1.2 * hk * sh;
    B.yaw = w * P.yawWag * Math.sin(ph + 0.6) + still * 1.2 * noise(t * 0.16, 7);
    B.roll = w * P.rollWag * Math.sin(ph + 1.9) + 1.6 * hk * Math.sin(hp + 1.1);
    B.arch = 0.58 * P.rearAngle * rear + 6 * spring;
    for (let i = 0; i < 3; i++) B.rip[i] = w * P.spineRipple * Math.sin(ph - 0.5 - 0.6 * i) + 1.5 * hk * Math.sin(hp - 0.9 * i);
    this.poseTrunk();
    for (const s of ["L", "R"]) if (b["clavicle" + s]) b["clavicle" + s].q.setFromAxisAngle(Z, (s === "L" ? 1 : -1) * (5 + 9 * rear) * RAD);      // shoulders hunched up toward the ears
    r.update();

    // --- the head: aimed in his own frame, upright, whatever the body under it is doing. The neck splits the difference.
    const neckOut = 0.03 * hk + 0.015 * rear;      // pushed forward as he hisses
    b.neck.o.copy(_a.set(0, 0, neckOut)).applyQuaternion(_q.copy(b.upperChest.wq).invert());
    _q3.setFromEuler(_eul.set((this.gp + 7 * hk) * RAD, this.headRel * RAD, (this.tiltNow + 4 * hk * sh) * RAD, "YXZ"));
    r.setWorldQuat(b.neck, _q.copy(b.upperChest.wq).slerp(_q3, 0.5));
    r.update(b.neck.index);
    r.setWorldQuat(b.head, _q3);

    // --- the limbs, solved back from where their hands and feet are
    for (const l of this.limbs) {
      const sh0 = l.upper.wp;
      // where the wrist or ankle is: on its plant, in its step, or up for the threat
      const tC = this.toCreature(l.pos, _t); tC.y = l.endH + (l.height + l.drop) / sc;
      let air = 0;
      if (l.inAir) {
        air = l.lift;
        const k = l.len / 0.565, up = l.pair === 0;
        _d.set(sh0.x + l.side * (up ? 0.27 : 0.47) * k, sh0.y + (up ? 0.34 : 0.05) * k, sh0.z + (up ? 0.30 : 0.15) * k);
        _d.x += 0.014 * rear * noise(t * 9.1, 40 + l.pair * 2 + l.side); _d.y += 0.016 * rear * noise(t * 8.3, 50 + l.pair * 2 + l.side);
        this.toCreature(l.airBase, tC); tC.y = l.endH + l.drop / sc;
        tC.lerp(_d, air);
        if (l.landNow) {
          l.landNow = false; l.inAir = false; l.air = 0; l.lift = 0; l.drop = 0;
          this.toWorld(tC, l.plant).setY(this.root.pos.y);
          this.liftLimb(l, P.rearLand, 0); l.fall = (tC.y - l.endH) * sc; l.pos.copy(l.plant); l.height = l.fall; l.to.copy(l.plant);
        }
      }
      // (never asked to reach further than it can: a limb pulled out dead straight has no elbow to point anywhere)
      _o.copy(tC).sub(sh0); const far = _o.length(); l.short = Math.max(0, far - 0.99 * l.len);
      if (far > 0.99 * l.len) tC.copy(sh0).addScaledVector(_o, 0.99 * l.len / far);
      // elbows and knees up, and out; shaking when he hisses
      _o.set(tC.x - sh0.x, 0, tC.z - sh0.z); if (_o.lengthSq() < 1e-6) _o.set(l.side, 0, 0); _o.normalize();
      _p.set(0, 1, 0).addScaledVector(_o, P.poleOut).addScaledVector(_n.set(-_o.z, 0, _o.x), 0.22 * hk * Math.sin(hp + l.pair * 1.3 + l.side));
      if (air > 0) _p.lerp(_n.set(l.side * 0.8, 0.35, -0.5), air);
      limbIK(r, l.upper, l.lower, tC, _p, l.restPole);

      // the hand or foot itself. It keeps the way it was pointing while it is down; in the air it comes round to pointing away from him.
      const wantOut = this.root.yaw + Math.atan2(_o.x, _o.z);
      if (l.swinging || l.inAir) l.outYaw += wrap(wantOut - l.outYaw) * (dt > 0 ? 1 - Math.exp(-14 * dt) : 1);
      const oy = l.outYaw - this.root.yaw; _o.set(Math.sin(oy), 0, Math.cos(oy));
      if (l.arm) {
        const a = l.endA;
        _d.copy(_o).multiplyScalar(Math.cos(a)).addScaledVector(Y, -Math.sin(a));                       // fingers down and away
        _n.copy(_o).multiplyScalar(-Math.sin(a)).addScaledVector(Y, -Math.cos(a));                      // the palm under them
        if (air > 0) {      // up for the threat: a claw, fingers forward and down
          _c.copy(tC).sub(l.lower.wp).normalize();
          _d.lerp(_a.copy(_c).multiplyScalar(0.55).addScaledVector(Z, 0.6).addScaledVector(Y, -0.4).normalize(), air).normalize();
          _n.lerp(_a.set(0, -0.75, 0.5), air).normalize();
        }
        r.setWorldQuat(l.end, aim(l.end.dir, l.endPole, _d, _n, _q));
      } else {
        const a = l.endA;
        _d.copy(_o).multiplyScalar(Math.cos(a)).addScaledVector(Y, -Math.sin(a));                       // on the ball of the foot, heel high
        _n.copy(_o).multiplyScalar(Math.sin(a)).addScaledVector(Y, Math.cos(a));                        // the top of it up and away
        r.setWorldQuat(l.end, aim(l.end.dir, l.endPole, _d, _n, _q));
        if (l.toe) r.setWorldQuat(l.toe, aim(l.toe.dir, Y, _o, Y, _q2));                                // the toes flat
      }
    }

    // --- the pack: it follows a moment late, and settles
    if (this.pack) {
      const pk = this.pack, p0 = this.toWorld(r.point(b.upperChest, b.pack.rest, _a), _a);
      if (!pk.init || pk.s.x.distanceTo(p0) > 0.5 * sc) { pk.s.x.copy(p0); pk.s.v.set(0, 0, 0); pk.carry.copy(this.vel); pk.init = true; }
      if (dt > 0) {
        pk.carry.lerp(this.vel, 1 - Math.exp(-7 * dt)); pk.s.x.addScaledVector(pk.carry, dt);
        pk.s.step(p0, dt);
      }
      _b.copy(pk.s.x).sub(p0); const n = _b.length(), max = P.packMax * sc;
      if (n > max) _b.multiplyScalar(max / n);
      _b.applyAxisAngle(Y, -this.root.yaw).multiplyScalar(1 / sc);                                      // into his frame...
      _c.copy(_b).applyQuaternion(_q.copy(b.upperChest.wq).invert());                                   // ...and the upper chest's
      b.pack.o.copy(_c);
      b.pack.q.setFromAxisAngle(X, _c.y * 5).multiply(_q2.setFromAxisAngle(Z, -_c.x * 5));            // and it rocks as it goes
    }
    r.update();
    return this;
  }
}
const _eul = new THREE.Euler();
