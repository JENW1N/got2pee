// Bill. A big man with a diamond sword.
//
// Nothing here is a canned clip: every frame is solved from a handful of rules,
// so he can walk at any speed, turn, stop on any foot, and never slides.
//
//   feet    planted in the world; a foot stays exactly where it landed until it
//           lifts again, and the legs are solved backwards from the feet (IK)
//   pelvis  carries the weight: it falls onto each foot as it lands, swings over
//           the standing leg, and the whole torso leans to pay for it
//   mass    belly and chest hang off springs; a spring absorbs each footfall
//   sword   carried low at his side, blade ahead of him and pointing at the
//           floor. Its tip is a weight on a spring: it lags the hand, dips at
//           every footfall and swings wide when he turns. The wrist only bends
//           as far as a wrist does, and the sword sits where the fist puts it.
//   ready   when the game asks (want.ready) he drops into a guard: sword cocked
//           back and up, free hand forward, feet staggered.
//   mocap   two captured clips ride on top as layers (src/creatures/mocap.js):
//           a heavy walk for the spine, shoulders and free arm, and a sword
//           guard for the ready stance. The rules above stay in charge.
//   swing   swing(target): a heavy diagonal cut, right shoulder to left hip. He winds up (blade back
//           over the shoulder, weight back, lead foot off the floor), steps into it and cuts, the
//           blade carries past, and he is slow to gather himself. He can only turn a little once
//           he has started, and not at all once the blade is coming down: it can miss.
//   head    looks where it wants, in world space: the body lumbers, the stare
//           does not move
//   breath  never stops
//
// Pure maths (three.js only): tools/pose_dump.mjs runs this file in node to
// render frames offline.
import * as THREE from "three";
import { Mocap } from "./mocap.js";
import { Rig, X, Y, Z, quat, ypr, aim, limbIK, twistAngle, Spring, Spring3, noise, rand, smooth, lerp, damp } from "./rig.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const _fc = V();
const TAU = Math.PI * 2, RAD = Math.PI / 180;

export const BILL = {
  scale: 1.07,            // he is rigged at 1.85 m; this makes him the biggest thing in the corridor
  // --- the walk
  // --- the walk. Numbers follow gait studies of heavy adults pushed toward what animators do for
  //     brutes (debug/research/animation_sources.md): ~78 steps a minute, both feet down a third of
  //     the time, wide track, a pelvis that drops fast onto each foot and climbs slowly off it.
  walkSpeed: 0.85,        // m/s in the world, his usual pace
  duty: 0.68,             // fraction of a stride each foot spends on the ground. High = heavy.
  stanceWidth: 0.145,     // half the distance between the feet (he stood at 0.105 for the capture)
  toeOut: 14,             // degrees
  strideBase: 0.95,       // metres travelled per full stride (two steps) at a crawl...
  strideGain: 0.30,       // ...plus this much per m/s
  stepHeight: 0.105,
  hipDrop: 0.045,         // how far he sits into his knees
  bob: 0.03, sway: 0.066, pelvisYaw: 9, pelvisRoll: 5, lean: 7,
  armSwing: 12, armOut: 20, elbow: 22,
  // --- the sword (creature units; reach is grip -> tip). About half his height, pommel to tip.
  swordReach: 0.66, tipRadius: 0.012,
  wristBend: 0.7,         // radians the wrist may bend off the forearm
  fistSlack: 0.4,         // radians the handle may rock inside the fist
  // --- how much of the captured clips shows (0 = rules only)
  mcHips: 0.35, mcSpine: 0.45, mcArm: 0.6, mcReady: 0.85,
  // --- the swing (seconds; metres in the world)
  swingWindup: 0.85,      // blade back and up, lead foot off the floor: the time you have to get out
  swingStrike: 0.17,      // the cut
  swingFollow: 0.26,      // it carries past him
  swingRecover: 1.9,      // bowed over the spent blade, then the long way back up: the opening. (1.05 until he had a body, 2026-11-22:
                          // getting past him then needed you moving within 0.3 s of the miss, which a script can do and a person cannot)
  swingSweet: 1.05,       // how far in front of him the middle of the blade passes
  swingLunge: 0.45,       // the most he steps into it to put you there
  swingTrack: 0.5,        // rad/s he can still turn while he winds up; none once the blade starts down
  // --- presence
  breathRate: 0.21,       // breaths per second at rest
};

// The cut's key poses. Hand positions are offsets from the right shoulder, blade directions are
// where the blade points; both in his own frame (+z ahead, +x his left, y up).
const SW = {
  h1: V(-0.10, 0.28, -0.20), h2: V(0.16, -0.10, 0.52), h3: V(0.36, -0.42, 0.22), coil: V(-0.25, 0.1, -0.6),
  d1: V(-0.35, 0.55, -0.76), d2: V(0.35, -0.15, 0.92), d3: V(0.80, -0.50, -0.25),
};

export class BillAnimator {
  constructor(rigJson, opts = {}) {
    const { mocap, ...params } = opts;
    this.P = { ...BILL, ...params };
    this.mocap = mocap ? new Mocap(mocap) : null;
    this.rig = new Rig(rigJson);
    const r = this.rig, b = (n) => r.bone(n);
    this.b = Object.fromEntries(r.bones.map((x) => [x.name, x]));
    this.root = { pos: V(), yaw: 0 };              // world placement of the creature's origin
    this.vel = V();                                // world velocity actually achieved
    this.want = { speed: 0, yaw: 0, look: null, ready: 0 };  // what the game asks for
    this.speed = 0; this.ready = 0;
    this.t = 0; this.phase = 0; this.walking = false; this.walkBlend = 0;
    this.events = []; this.pending = [];
    // the swing: phase (null when he is not swinging), its clock, and this frame's pose terms
    this.sw = { phase: null, t: 0, w: 0, hb: 0, tw: 0, wind: 0, p: 0, lunge: 0, done: 0, target: null, stepped: false, live: false, glow: 0,
      yaw: 0, pitch: 0, fwd: 0, drop: 0, hand: V(), dir: V(0, 0, 1), pole: V(-0.75, 0.1, -0.65), armL: [0, 0, 0] };
    this.gripRest = V(...rigJson.grip.pos);        // in the right hand's rest space
    this.eyesRest = V(...rigJson.eyes);

    // feet: where each is planted, in the world
    this.feet = [1, -1].map((side) => {
      const s = side > 0 ? "L" : "R";
      const ankle = b("foot" + s).rest, ball = b("toe" + s).rest;
      return {
        side, s, thigh: b("thigh" + s), shin: b("shin" + s), foot: b("foot" + s), toe: b("toe" + s),
        ankleH: ankle.y, ballOff: V(ball.x - ankle.x, ball.y - ankle.y, ball.z - ankle.z),
        plant: V(), plantYaw: 0, from: V(), fromYaw: 0, to: V(), toYaw: 0,
        swinging: false, s01: 0, dur: 0.5, lift: this.P.stepHeight,
        pos: V(), yaw: 0, pitch: 0, height: 0,     // this frame, creature space (pos = point on the floor under the ankle)
        // continuity (see the end of the feet's update): where it was worked out to be this frame and last, in the world,
        // and what it is still making up after a jump in that working-out
        rw: V(), raw: V(), rawH: 0, has: false, fix: V(), fixH: 0, hop: 0,
      };
    });
    this.placeFeet();

    // mass on springs
    this.impact = new Spring(2.1, 0.42);           // the whole body taking a footfall
    this.shoved = new Spring(1.5, 0.5);            // ...and taking a shoulder: > 0 = knocked toward his left (see shove())
    this.belly = new Spring3(2.5, 0.26); this.chestMass = new Spring3(3.6, 0.36);
    this.massInit = false;
    this.headLag = new Spring(1.6, 0.55);
    // gaze
    this.gazeYaw = new Spring(2.4, 0.95); this.gazePitch = new Spring(2.4, 0.95);
    this.glance = { until: 0, yaw: 0, pitch: 0 };
    // idle
    this.weight = new Spring(0.55, 1.0, 1);        // -1 = standing on his right leg, +1 on his left
    this.weightSide = 1; this.weightUntil = 9;
    this.breath = 0; this.exertion = 0;
    this.brk = { kind: null, t0: 0, next: 24 };        // the big habits: neck roll, lifting and dropping the sword
    this.fid = { kind: null, t0: 0, next: 6, k: 0 };   // the small ones: a shrug, a huff, a look down at the blade
    // sword
    this.sword = { pos: V(), quat: Q(), tip: V(), grip: V(), dir: V(0, -0.6, 0.8), scrape: 0 };
    this.handR = new Spring3(3.2, 0.7); this.handInit = false;
    this.tipMass = new Spring3(1.25, 0.42); this.tipInit = false;     // the blade's weight, out at the tip
    // the axis of the fist the blade leaves along: his rest "forward", squared up to the palm line
    const palm = V().subVectors(this.gripRest, b("handR").rest).normalize();
    // ...and leaning 25 degrees down the arm, the way a handle lies across a palm
    this.fistAxis = V(0, 0, 1).addScaledVector(palm, -palm.z).normalize().multiplyScalar(Math.cos(0.44)).addScaledVector(palm, Math.sin(0.44));
  }

  // ------------------------------------------------------------ frames of reference
  toWorld(c, out = V()) { return out.copy(c).multiplyScalar(this.P.scale).applyAxisAngle(Y, this.root.yaw).add(this.root.pos); }
  toCreature(w, out = V()) { return out.copy(w).sub(this.root.pos).applyAxisAngle(Y, -this.root.yaw).multiplyScalar(1 / this.P.scale); }

  // where a foot belongs when he stands: square, or staggered (left foot leading) when he is on guard
  neutralFoot(f, out = V()) {
    const g = this.want.ready && !this.walking ? 1 : 0;
    // cutting, he stands wide and long: lead foot well out in front, the other braced behind
    const k = this.sw.phase && this.sw.phase !== "recover" ? 1 : 0;
    if (k) return this.toWorld(V(f.side * (this.P.stanceWidth + 0.05), 0, f.side > 0 ? 0.30 : -0.22), out);
    return this.toWorld(V(f.side * (this.P.stanceWidth + 0.025 * g), 0, -0.02 + g * (f.side > 0 ? 0.13 : -0.17)), out);
  }
  placeFeet() { for (const f of this.feet) { this.neutralFoot(f, f.plant); f.plantYaw = this.root.yaw + f.side * this.P.toeOut * RAD; f.swinging = false; f.has = false; f.hasP = false; f.fix.set(0, 0, 0); f.fixH = 0; f.hop = 0; f.fall = null; } }
  teleport(pos, yaw) { this.events.length = 0; this.root.pos.copy(pos); this.root.yaw = yaw; this.want.yaw = yaw; this.placeFeet(); this.massInit = false; this.handInit = false; this.tipInit = false; this.sw.phase = null; this.sw.w = this.sw.hb = this.sw.tw = this.sw.glow = 0; this.sw.live = false; this.pending.length = 0; }

  // ------------------------------------------------------------ the swing
  // Someone forces past him and takes his shoulder with them. side: +1 = they are on his left, -1 = on his right.
  // He is knocked the other way, tips over that hip and is turned toward where they went; it rings down in about a second.
  shove(side = 1, k = 1) { this.shoved.kick(-side * 15 * k); this.impact.kick(-0.5 * k); }
  get swinging() { return this.sw.phase; }           // null | "windup" | "strike" | "follow" | "recover"
  get swingLive() { return this.sw.live; }           // the blade is moving fast enough to cut
  // Start a cut at `target` (a world position, read live: he keeps turning toward it, slowly, until the
  // blade starts down). Returns false if he is already swinging.
  swing(target = null) {
    const s = this.sw, P = this.P;
    if (s.phase) return false;
    const d = target ? Math.hypot(target.x - this.root.pos.x, target.z - this.root.pos.z) : P.swingSweet;
    s.phase = "windup"; s.t = 0; s.target = target; s.done = 0; s.stepped = false; s.dragged = false; s.live = false;
    s.lunge = THREE.MathUtils.clamp(d - P.swingSweet, 0, P.swingLunge);        // committed now: backing off later beats it
    this.brk.kind = null; this.fid.kind = null;
    this.pending.push({ type: "swingStart" });
    return true;
  }
  // the swing's clock -> this frame's pose terms (all zero when he is not swinging)
  advanceSwing(dt) {
    const s = this.sw, P = this.P;
    if (!s.phase) { s.w = s.hb = s.tw = s.glow = 0; s.yaw = s.pitch = s.fwd = s.drop = 0; s.armL[0] = s.armL[1] = s.armL[2] = 0; s.live = false; return; }
    s.t += dt;
    const Tw = P.swingWindup, Ts = P.swingStrike, Tf = P.swingFollow, Tr = P.swingRecover, t = s.t;
    let phase;
    if (t < Tw) {
      // up quickly, then it hangs there a moment, still coiling: that pause is the tell
      phase = "windup"; const k = t / Tw;
      s.wind = smooth(0, 0.68, k) + 0.1 * smooth(0.68, 1, k); s.p = 0; s.w = smooth(0, 0.3, k); s.hb = Math.min(1, s.wind); s.tw = 1; s.glow = 0.35 * k;
    } else if (t < Tw + Ts) {
      phase = "strike"; const k = (t - Tw) / Ts;
      s.wind = 1.1; s.p = 0.66 * Math.pow(k, 1.5); s.w = s.hb = s.tw = 1; s.glow = 1;
    } else if (t < Tw + Ts + Tf) {
      phase = "follow"; const k = (t - Tw - Ts) / Tf;
      s.p = 0.66 + 0.34 * (1 - Math.pow(1 - k, 3.4)); s.w = s.hb = s.tw = 1; s.glow = 1 - 0.7 * k;
    } else if (t < Tw + Ts + Tf + Tr) {
      // spent: he stays down over the blade, then hauls himself and it back
      phase = "recover"; const k = (t - Tw - Ts - Tf) / Tr;
      s.p = 1; s.w = s.hb = s.tw = 1 - smooth(0.28, 1, k); s.glow = 0.3 * (1 - k);
    } else {
      s.phase = null; s.w = s.hb = s.tw = s.glow = 0; s.yaw = s.pitch = s.fwd = s.drop = 0; s.armL[0] = s.armL[1] = s.armL[2] = 0; s.live = false;
      this.events.push({ type: "swingEnd" });
      return;
    }
    if (phase !== s.phase) {
      s.phase = phase;
      if (phase === "strike") this.events.push({ type: "swingStrike" });
      if (phase === "recover") { this.exertion = Math.min(1.6, this.exertion + 0.8); this.events.push({ type: "swingSpent" }); }
    }
    s.live = (phase === "strike" && s.p > 0.1) || (phase === "follow" && s.p < 0.9);

    // The cut, in his own frame, as offsets from the right shoulder: over the shoulder (1), through
    // the middle at arm's length (2), down outside the left hip (3). The blade leads the same way.
    const u = s.p, a = (1 - u) * (1 - u), c = 2 * u * (1 - u), b2 = u * u;
    const bez = (out, k1, k2, k3) => {         // quadratic through k2 at u = 0.6
      const cx = (k2.x - 0.16 * k1.x - 0.36 * k3.x) / 0.48, cy = (k2.y - 0.16 * k1.y - 0.36 * k3.y) / 0.48, cz = (k2.z - 0.16 * k1.z - 0.36 * k3.z) / 0.48;
      return out.set(a * k1.x + c * cx + b2 * k3.x, a * k1.y + c * cy + b2 * k3.y, a * k1.z + c * cz + b2 * k3.z);
    };
    const coil = Math.max(0, s.wind - 1);
    bez(s.hand, SW.h1, SW.h2, SW.h3); if (phase === "windup") s.hand.addScaledVector(SW.coil, coil);
    bez(s.dir, SW.d1, SW.d2, SW.d3).normalize();
    const seg = (x0, x1, x2) => (u < 0.6 ? lerp(x0, x1, u / 0.6) : lerp(x1, x2, (u - 0.6) / 0.4));
    const wd = phase === "windup" ? s.wind : 1.1;
    const on = phase === "windup" ? 0 : 1;      // 0: values scale with the wind-up; 1: they follow the cut
    s.yaw = (on ? seg(-40, 14, 44) : -36 * wd) * s.tw;            // degrees, whole torso: wound right, through, round to the left
    s.pitch = (on ? seg(-8, 15, 27) : -7 * wd) * s.tw;            // back, then down over the cut
    s.fwd = (on ? seg(-0.055, 0.07, 0.10) : -0.05 * wd) * s.tw;   // weight back, then onto the lead foot
    s.drop = (on ? seg(0.02, 0.06, 0.085) : 0.018 * wd) * s.tw;
    s.pole.set(seg(-0.9, -0.55, -0.3), seg(0.25, -0.7, -0.6), seg(-0.3, -0.25, 0.5));
    // the free arm: out in front to balance the wind-up, thrown back as the blade comes through
    s.armL[0] = (on ? seg(-36, 8, 30) : -33 * wd) * s.tw; s.armL[1] = (on ? seg(14, 20, 28) : 13 * wd) * s.tw; s.armL[2] = (on ? seg(-34, -18, -8) : -31 * wd) * s.tw;
  }

  // ------------------------------------------------------------ one frame
  update(dt) {
    const P = this.P;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    this.events.length = 0;
    if (this.pending.length) { this.events.push(...this.pending); this.pending.length = 0; }
    const sw = this.sw;
    this.advanceSwing(dt);

    if (sw.phase) {
      // --- cutting: he stops dead, turns only a little and only while he winds up, and steps into it
      this.speed = damp(this.speed, 0, 9, dt);
      if (this.speed < 0.02) this.speed = 0;
      if ((sw.phase === "windup" || (sw.phase === "strike" && this.want.hug)) && sw.target) {
        const ty = Math.atan2(sw.target.x - this.root.pos.x, sw.target.z - this.root.pos.z);
        const d = Math.atan2(Math.sin(ty - this.root.yaw), Math.cos(ty - this.root.yaw));
        // (In open floor the game asks for more (want.track), and at his elbow for it to go on as the blade falls
        // (want.hug): at the corridor's rate anyone going round him at arm's length was out of every cut before it fell.)
        const track = Math.max(P.swingTrack, this.want.track || 0);
        this.root.yaw += THREE.MathUtils.clamp(d, -track * dt, track * dt);
      }
      this.want.yaw = this.root.yaw;
      this.vel.set(Math.sin(this.root.yaw), 0, Math.cos(this.root.yaw));
      const step = smooth(P.swingWindup * 0.45, P.swingWindup + P.swingStrike * 0.7, sw.t) * sw.lunge;
      this.root.pos.addScaledVector(this.vel, this.speed * dt + step - sw.done); sw.done = step;
      this.vel.multiplyScalar(this.speed);
    } else {
      // --- drive: he accelerates like a loaded truck and turns like one
      this.speed = damp(this.speed, this.want.speed, this.want.speed > this.speed ? 1.6 : 2.6, dt);
      if (this.speed < 0.02 && this.want.speed === 0) this.speed = 0;
      let dyaw = Math.atan2(Math.sin(this.want.yaw - this.root.yaw), Math.cos(this.want.yaw - this.root.yaw));
      const maxTurn = Math.max(this.want.turn || 0, this.speed > 0.05 ? 1.15 : 0.9) * dt;      // (want.turn: the game asks for a quick pivot when you are at his elbow in open floor)
      this.root.yaw += THREE.MathUtils.clamp(dyaw, -maxTurn, maxTurn);
      this.vel.set(Math.sin(this.root.yaw), 0, Math.cos(this.root.yaw)).multiplyScalar(this.speed);
      this.root.pos.addScaledVector(this.vel, dt);
    }
    const v = this.speed / P.scale;                               // speed in his own units
    const wasWalking = this.walking;
    this.walking = v > 0.06 && !sw.phase;
    this.walkBlend = damp(this.walkBlend, this.walking ? 1 : 0, this.walking ? 5 : 3, dt);
    this.exertion = damp(this.exertion, this.walking ? 1 : 0, this.walking ? 0.25 : 0.12, dt);
    this.ready = damp(this.ready, this.want.ready ? 1 : 0, this.want.ready ? 3.2 : 1.6, dt);   // up fast, down slowly

    this.stepFeet(dt, v, wasWalking);
    this.poseBody(dt, v);
    this.poseLegs();
    this.poseArmsAndSword(dt);
    this.poseHead(dt);
    this.rig.update();
    this.poseMass(dt);
    this.rig.update();
    this.finishSword();
    return this;
  }

  // ------------------------------------------------------------ feet
  stepFeet(dt, v, wasWalking) {
    const P = this.P, [L, R] = this.feet;
    const cycle = P.strideBase + P.strideGain * v;                // metres per stride, his units
    if (this.walking) {
      if (!wasWalking) {
        // start with whichever foot is further back; put the phase at that foot's lift-off
        const air = this.feet.find((f) => f.swinging);
        const back = air ?? (this.toCreature(L.plant).z < this.toCreature(R.plant).z ? L : R);
        const at = P.duty + (air ? air.s01 * (1 - P.duty) * 0.999 : 0);
        this.phase = back === L ? at : (at + 0.5) % 1;
        if (air) air.walk = true;
      }
      this.phase = (this.phase + (v / cycle) * dt) % 1;
    }
    const stanceLen = P.duty * cycle;
    const sw = this.sw, cutting = sw.phase && sw.phase !== "recover";
    // (...and when the sword comes up or goes down: on guard he stands staggered, neutralFoot)
    const changed = this.walking !== this.walkedLast || !!cutting !== this.cutLast || !!sw.phase !== this.swungLast || !!this.want.ready !== this.readyLast;
    this.walkedLast = this.walking; this.cutLast = !!cutting; this.swungLast = !!sw.phase; this.readyLast = !!this.want.ready;
    if (sw.phase === "windup" && !sw.stepped && sw.t > P.swingWindup * 0.4 && (!R.swinging || sw.t > P.swingWindup * 0.7)) {
      // the lead foot comes up as the blade goes back, and comes down as it starts forward
      sw.stepped = true;
      if (!L.swinging) { this.liftFoot(L, 0.12); L.walk = false; }
      L.dur = Math.max(0.1, (P.swingWindup - sw.t + 0.015) / Math.max(1 - L.s01, 0.2)); L.stomp = 1;
    }
    if (sw.phase === "follow" && !sw.dragged) {
      // the back foot is hauled up behind the cut, or he would be left in the splits
      sw.dragged = true;
      if (!R.swinging && !L.swinging) { this.liftFoot(R, 0.025); R.walk = false; R.dur = P.swingFollow + 0.12; R.stomp = 0.35; }
    }
    if (this.walking) {
      // a foot left too far behind (the first step, or after a turn) is picked up now rather than dragged
      for (const f of this.feet) {
        const other = f === L ? R : L;
        if (!f.swinging && !other.swinging && this.toCreature(f.plant).z < -(stanceLen * 0.5 + 0.07))
          this.phase = f === L ? P.duty : (P.duty + 0.5) % 1;
      }
    }
    for (const f of this.feet) {
      const ph = f.side > 0 ? this.phase : (this.phase + 0.5) % 1;   // 0 = this foot lands
      if (this.walking) {
        const wantSwing = ph >= P.duty;
        if (wantSwing && !f.swinging) this.liftFoot(f, P.stepHeight * (0.75 + 0.25 * Math.min(1, v)));
        if (f.swinging) {
          f.s01 = wantSwing ? (ph - P.duty) / (1 - P.duty) : 1;
          // land ahead of the body by half the distance it will travel while this foot is down
          const tLeft = (1 - f.s01) * (1 - P.duty) * cycle / Math.max(v, 0.05);
          const ahead = stanceLen * 0.5 + v * tLeft;
          this.toWorld(V(f.side * P.stanceWidth, 0, ahead - 0.02), f.to);
          f.toYaw = this.root.yaw + f.side * P.toeOut * RAD;
          if (!wantSwing) this.landFoot(f, 0.55 + 0.45 * Math.min(1, v / 0.9));
        }
      } else {
        // standing: a foot that has ended up in the wrong place takes a step to fix it
        if (f.swinging) {
          f.s01 = Math.min(1, f.s01 + dt / f.dur);
          this.neutralFoot(f, f.to); f.toYaw = this.root.yaw + f.side * P.toeOut * RAD;
          if (f.s01 >= 1) { this.landFoot(f, f.stomp ?? 0.4); f.stomp = undefined; }
        } else {
          const other = f === L ? R : L;
          const err = this.neutralFoot(f).distanceTo(f.plant) / P.scale;
          const yawErr = Math.abs(Math.atan2(Math.sin(f.plantYaw - this.root.yaw - f.side * P.toeOut * RAD), Math.cos(f.plantYaw - this.root.yaw - f.side * P.toeOut * RAD)));
          const worst = err + yawErr * 0.25;
          const otherErr = this.neutralFoot(other).distanceTo(other.plant) / P.scale;
          // (mid-cut his feet stay put, unless one has been left so far behind that he would fold over it)
          if ((!cutting || (err > 0.4 && f.side < 0)) && !other.swinging && worst > 0.11 && worst >= otherErr - 0.02) { this.liftFoot(f, 0.05 + 0.3 * Math.min(err, 0.2)); f.dur = 0.42 + err * 0.5; f.walk = false; this.weightSide = -f.side; this.weightUntil = this.t + 2.5; }
        }
      }
      // where the foot is this frame
      if (f.swinging) {
        const s = f.s01, e = s * s * (3 - 2 * s);
        const w = V().lerpVectors(f.from, f.to, lerp(e, s, 0.35));
        // rise early, hang, then come down hard: the fall accelerates into the floor
        const up = s < 0.55 ? smooth(0, 0.55, s) : 1 - ((s - 0.55) / 0.45) ** 2.2;
        f.height = f.lift * up;
        f.rw.copy(w);
        let dy = Math.atan2(Math.sin(f.toYaw - f.fromYaw), Math.cos(f.toYaw - f.fromYaw));
        f.yaw = f.fromYaw + dy * e - this.root.yaw;
        f.pitch = 26 * (1 - smooth(0, 0.45, s)) - 5 * Math.sin(Math.PI * smooth(0.45, 1, s));   // toes trail, then a flat slam
      } else {
        f.rw.copy(f.plant);
        f.yaw = f.plantYaw - this.root.yaw;
        f.height = 0;
        // heel peels off the floor before the foot leaves
        // (cutting, the back heel comes off the floor as his weight goes forward over the lead foot)
        f.pitch = this.walking ? 26 * smooth(P.duty - 0.2, P.duty, ph) : cutting && f.side < 0 ? 42 * smooth(0.2, 0.55, -this.toCreature(f.plant, _fc).z) : 0;
      }
      // A foot does not jump. What a foot in the air is heading for changes under it (he stops mid-stride and the
      // target is suddenly under his hips; a cut begins and it is the wide stance; the cut ends and it is not), and it
      // can be put down on the spot when he sets off again: worked out fresh each frame, the foot was simply somewhere
      // else on the next one, by up to 63 cm. So whatever the working-out does in one frame that a foot cannot, the
      // foot keeps where it was and makes it up over the next frames, as a spring would but never faster than a quick
      // step, and a little off the floor while it does (a planted foot that glides reads as a slide).
      // What a foot can do goes with how fast he is going: the swinging foot peaks at about 4.2 times his speed (3.5
      // m/s at his walk; 5.6 hunting on a later night, 6.1 while he turns), and the limit is half as much again. A
      // limit set for his walk caught the hunt's own stride, stopped the foot for a frame and then hurried it.
      // (But on the frame the feet are given somewhere new to be, he stops, sets off, a cut begins or ends, it is the
      // tight one: that frame is where every jump comes from, and at hunt speed the loose limit let 15 cm of one by.)
      const lim = 0.012 + (changed ? 5.5 : Math.max(5.5, 3 + 4.6 * Math.max(this.speed, this.want.speed))) * dt;
      if (f.has) {
        const jx = f.rw.x - f.raw.x, jz = f.rw.z - f.raw.z, jh = f.height - f.rawH;
        if (Math.hypot(jx, jz) > lim) { f.fix.x -= jx; f.fix.z -= jz; }
        if (Math.abs(jh) > lim) f.fixH -= jh;
      }
      f.raw.copy(f.rw); f.rawH = f.height; f.has = true;
      const m = Math.hypot(f.fix.x, f.fix.z), mh = Math.abs(f.fixH);
      if (m > 1e-6) f.fix.multiplyScalar(Math.max(m * Math.exp(-dt / 0.08), m - 2.6 * dt, 0) / m);
      if (mh > 1e-6) f.fixH = Math.sign(f.fixH) * Math.max(mh * Math.exp(-dt / 0.08), mh - 1.6 * dt, 0);
      this.toCreature(_fc.copy(f.rw).add(f.fix), f.pos);
      // (the little lift comes and goes at its own pace, in the air and on the floor alike: switched on with the jump, or
      // off at the landing, it would be a jump of its own)
      const hopTo = Math.min(0.06, 0.4 * Math.hypot(f.fix.x, f.fix.z)); f.hop += Math.max(-0.7 * dt, Math.min(0.7 * dt, hopTo - f.hop));
      f.height = Math.max(0, f.height + f.fixH) + f.hop;
      // ...nor does its heel. The foot's pitch is set outright by what it is doing (flat when planted, toes trailing the
      // moment it lifts, the back heel up while he cuts), and a change of 26 degrees in a frame moved the ankle 7 cm.
      const pr = 420 * dt;
      f.pitchOut = f.hasP ? f.pitchOut + Math.max(-pr, Math.min(pr, f.pitch - f.pitchOut)) : f.pitch; f.hasP = true; f.pitch = f.pitchOut;
      // The footfall (its sound, the jolt through him) is when the foot you see is down. Put down by the working-out
      // while it was still making up a jump, it was heard up to 0.45 s before it got there, 60 cm away.
      if (f.fall && !f.swinging && f.height < 0.02 && Math.hypot(f.fix.x, f.fix.z) < 0.04) { this.impact.kick(-0.55 * f.fall.strength); this.events.push(f.fall); f.fall = null; }
    }
  }
  liftFoot(f, lift) { f.swinging = true; f.walk = true; f.s01 = 0; f.from.copy(f.plant); f.fromYaw = f.plantYaw; f.lift = lift; f.fall = null; }      // (a foot that leaves again before it was seen to land did not land)
  landFoot(f, strength) {
    f.swinging = false; f.plant.copy(f.to); f.plantYaw = f.toYaw; f.s01 = 0;
    f.fall = { type: "footfall", side: f.s, pos: f.plant.clone(), strength };      // (sent from the end of the feet's update, when the foot is there)
  }

  // ------------------------------------------------------------ pelvis and spine
  poseBody(dt, v) {
    const P = this.P, b = this.b, t = this.t, w = this.walkBlend;
    const ph = this.phase * TAU;
    const amp = w * smooth(0.0, 0.7, v + 0.25);                   // how much of the gait shows
    const hit = this.impact.step(0, dt);                          // < 0 just after a footfall
    const sh = this.shoved.step(0, dt), shA = Math.abs(sh);       // a shoulder taken: which way he was knocked, and how far

    // idle: which leg he stands on
    if (!this.walking && t > this.weightUntil && !this.feet[0].swinging && !this.feet[1].swinging) {
      this.weightSide = -this.weightSide; this.weightUntil = t + 12 + 13 * rand(Math.floor(t * 7), 3);
    }
    const wt = this.weight.step(this.walking ? 0 : this.weightSide * (0.78 + 0.22 * noise(t * 0.13, 11)), dt) * (1 - w);
    this.wt = wt;

    // breathing: in slowly, out a little faster; quicker and deeper after exertion
    this.breath += dt * P.breathRate * (1 + 0.9 * this.exertion);
    const bp = this.breath % 1;
    const br = (bp < 0.42 ? smooth(0, 0.42, bp) : 1 - smooth(0.42, 1, bp)) * (1 + 0.6 * this.exertion);
    // small habits, every ten seconds or so, never on a beat
    const fid = this.fid;
    if (!this.walking && !fid.kind && !this.brk.kind && t > fid.next && this.ready < 0.1 && !this.sw.phase) {
      const n = Math.floor(t * 4.7);
      fid.kind = ["shrug", "huff", "blade"][Math.floor(rand(n, 12) * 3)]; fid.t0 = t; fid.next = t + 8 + 7 * rand(n, 13);
    }
    let shrug = 0, huff = 0;
    fid.k = 0;
    if (fid.kind) {
      const dur = { shrug: 1.5, huff: 1.7, blade: 2.4 }[fid.kind], k = (t - fid.t0) / dur;
      if (k >= 1 || this.walking) fid.kind = null;
      else { fid.k = k; if (fid.kind === "shrug") shrug = Math.sin(Math.PI * k) ** 2; if (fid.kind === "huff") huff = Math.sin(Math.PI * Math.pow(k, 0.55)); }
    }
    const brv = br + huff * 0.9;                                   // what the chest shows
    this.br = brv;

    // walk: the pelvis falls onto the landing foot, rides up over it, and swings side to side
    const swayW = Math.sin(ph - 0.3), fall = -Math.cos(2 * ph - 0.75);
    const hips = b.hips;
    hips.o.set(
      amp * P.sway * swayW + wt * 0.06 + 0.004 * noise(t * 0.31, 1),
      -P.hipDrop * (0.55 + 0.45 * w) - 0.055 * this.ready + amp * P.bob * fall + hit * 0.075 - Math.abs(wt) * 0.012 - 0.004 * br,
      -0.015 * w + amp * 0.012 * -Math.cos(2 * ph - 1.2) + 0.005 * noise(t * 0.23, 2));
    // the cut: the whole trunk winds back and comes round with the blade, a quarter of it in each joint
    const S = this.sw, sy = S.yaw, sp = S.pitch;
    hips.o.z += S.fwd; hips.o.y -= S.drop;
    hips.o.x += sh * 0.06; hips.o.y -= shA * 0.015;
    const pYaw = -amp * P.pelvisYaw * Math.cos(ph), pRoll = amp * P.pelvisRoll * swayW + wt * 3.4;
    const pPitch = P.lean * (0.35 + 0.65 * w) * 0.45 - hit * 9 + 9 * this.ready;   // on guard he tips toward you
    ypr(pYaw + sy * 0.25 - sh * 3, pPitch + sp * 0.22 + shA * 2, pRoll - sh * 2, hips.q);

    // the torso leans over the standing leg and winds against the pelvis
    const lean = P.lean * (0.3 + 0.7 * w) + shA * 9, wind = amp * P.pelvisYaw * 1.75 * Math.cos(ph + 0.25) - sh * 12;
    const over = -amp * 3.4 * swayW - wt * 1.6 - sh * 14;         // roll toward the standing side (and away from a shoulder)
    const settle = -hit * 7 + 0.7 * noise(t * 0.27, 4);
    ypr(wind * 0.3 + sy * 0.25, lean * 0.2 + settle * 0.4 - brv * 0.5 + sp * 0.26, -pRoll * 0.45 + over * 0.4, b.spine.q);
    ypr(wind * 0.4 + sy * 0.25, lean * 0.2 + settle * 0.35 - brv * 0.9 + sp * 0.26, -pRoll * 0.35 + over * 0.35, b.chest.q);
    ypr(wind * 0.3 + sy * 0.25, lean * 0.15 + settle * 0.25 - brv * 1.2 - shrug * 2 + sp * 0.26, -pRoll * 0.2 + over * 0.25, b.upperChest.q);
    // shoulders: lifted by the breath, dropped by the footfall, and rolling with each step
    const roll = amp * 3.0 * Math.sin(ph + 0.5);
    ypr(0, 0, 2.2 * brv + 8 * shrug + hit * 6 + roll - wt * 1.2, b.clavicleL.q);
    ypr(0, 0, -2.2 * brv - 8 * shrug - hit * 6 + roll - wt * 1.2, b.clavicleR.q);
    // belly first, chest a quarter of a second behind it
    const bl = (this.breath + 0.055) % 1, brBelly = (bl < 0.42 ? smooth(0, 0.42, bl) : 1 - smooth(0.42, 1, bl)) * (1 + 0.6 * this.exertion);
    b.breath.o.set(0, 0.005 * brv, 0.012 * brv);
    b.belly.o.set(0, -0.003 * brBelly, 0.019 * brBelly);

    // captured motion on top: a heavy walk's hunch and counter-twist, in step with his own feet
    // (the clip's left foot lands at 0, like his), and the guard's crouch when he is ready
    const mc = this.mocap;
    if (mc) {
      const u = this.phase, ru = t / mc.duration("ready"), rd = this.ready * P.mcReady * (1 - S.w);
      mc.blend("walk", hips, u, amp * P.mcHips);
      for (const n of ["spine", "chest", "upperChest", "clavicleL", "clavicleR"]) mc.blend("walk", b[n], u, amp * P.mcSpine);
      mc.blend("ready", hips, ru, rd * 0.7);
      for (const n of ["spine", "chest", "upperChest"]) mc.blend("ready", b[n], ru, rd * 0.7);
    }
    this.rig.update();
  }

  // ------------------------------------------------------------ legs
  poseLegs() {
    const P = this.P, r = this.rig, hips = this.b.hips;
    // the hips may not sit higher than the shorter leg allows
    let room = Infinity;
    const ank = [];
    for (const f of this.feet) {
      // the foot turns about the ball when the heel lifts
      const fq = ypr(f.yaw / RAD, f.pitch, 0);
      const ballFloor = V(f.ballOff.x, 0, f.ballOff.z).applyAxisAngle(Y, f.yaw).add(f.pos); ballFloor.y = f.height + f.ankleH + f.ballOff.y;
      const a = V().copy(f.ballOff).negate().applyQuaternion(fq).add(ballFloor);
      if (f.pitch <= 0) { a.copy(f.pos); a.y = f.height + f.ankleH; }
      ank.push({ a, fq });
      const hip = f.thigh.wp, Lmax = (f.thigh.len + f.shin.len) * 0.992;
      const dxz2 = (a.x - hip.x) ** 2 + (a.z - hip.z) ** 2;
      room = Math.min(room, a.y + Math.sqrt(Math.max(Lmax * Lmax - dxz2, 0.01)) - hip.y);
    }
    if (room < 0) { hips.o.y += room; r.update(); }
    this.feet.forEach((f, i) => {
      const { a, fq } = ank[i];
      const pole = V(f.side * 0.22, 0, 1).applyAxisAngle(Y, f.yaw * 0.7);      // knees track the toes
      limbIK(r, f.thigh, f.shin, a, pole, Z);
      f.foot.wp.copy(a);
      r.setWorldQuat(f.foot, fq);
      // toes stay on the floor while the heel is up
      f.toe.q.copy(quat(X, -Math.max(f.pitch, 0) * (f.swinging ? 0.4 : 1)));
    });
  }

  // ------------------------------------------------------------ arms and sword
  poseArmsAndSword(dt) {
    const P = this.P, b = this.b, r = this.rig, t = this.t, w = this.walkBlend, s = this.sword, mc = this.mocap;
    const S = this.sw;
    const ph = this.phase * TAU, amp = w, br = this.br, rd = this.ready * (1 - S.w);
    const ru = mc ? t / mc.duration("ready") : 0;
    // a small habit: he lifts the blade in front of him and looks at it
    const look = this.fid.kind === "blade" ? Math.sin(Math.PI * smooth(0, 1, this.fid.k)) ** 0.7 : 0;
    // a bigger one: he bounces it in his hand, feeling the weight
    let heft = 0;
    if (this.brk.kind === "heft") {
      const k = (t - this.brk.t0) / 1.1;
      if (k < 1) heft = k < 0.45 ? smooth(0, 0.45, k) : 1 - ((k - 0.45) / 0.55) ** 2;
      else { this.brk.kind = null; this.impact.kick(-0.08); }
    }

    // left arm: free. Held away from the body, swinging a little, late.
    const sw = amp * P.armSwing * Math.cos(ph - Math.PI - 0.5);
    const idle = (1 - w);
    b.upperArmL.q.copy(ypr(-6 * idle, -sw - 2 * idle + 2 * noise(t * 0.4, 6) * idle + S.armL[0], P.armOut * (0.75 + 0.25 * w) + 1.5 * br + S.armL[1]));
    b.foreArmL.q.copy(ypr(0, -(P.elbow * (0.6 + 0.4 * w) + Math.max(sw, 0) * 0.5 + 3 * idle * noise(t * 0.33, 7)) + S.armL[2], 0));
    b.foreTwistL.q.identity();
    b.handL.q.copy(ypr(0, -8 - 6 * idle, -6));
    if (mc) {
      // the clip's free arm: a big man's elbow-out swing when he walks, a guard hand when he is ready
      for (const n of ["upperArmL", "foreArmL", "handL"]) { mc.blend("walk", b[n], this.phase, amp * P.mcArm * (1 - rd)); mc.blend("ready", b[n], ru, rd * P.mcReady); }
    }

    // right arm: it carries the sword. Where the hand wants to be:
    r.update();
    const sh = b.upperArmR.wp;
    const rest = V(sh.x - 0.15, sh.y - 0.585, sh.z + 0.07);                                  // standing: arm hanging, a little forward
    const hang = V(sh.x - 0.17, sh.y - 0.60, sh.z + 0.02);                                   // walking: lower, and wider of the thigh
    const want = V().lerpVectors(rest, hang, w);
    want.z += amp * 0.045 * Math.cos(ph - 0.4); want.y += 0.012 * br * idle + 0.07 * heft;
    if (mc && amp > 0) want.addScaledVector(mc.vec("walk", "handR", this.phase, V(), true), 0.25 * amp * (b.upperArmR.len + b.foreArmR.len));
    want.add(V(0.10, 0.20, 0.16).multiplyScalar(look));
    // cutting: the hand is where the cut puts it
    if (S.hb > 0) want.lerp(V(sh.x + S.hand.x, sh.y + S.hand.y, sh.z + S.hand.z), S.hb);
    // the hand lags the body: it is holding something heavy
    const wantW = this.toWorld(want);
    if (!this.handInit) { this.handR.x.copy(wantW); this.handR.v.set(0, 0, 0); this.handInit = true; }
    this.handR.step(wantW, dt);
    // ...except when he is throwing it: then the arm drives, and the lag is in the timing of the cut itself
    if (S.w > 0) { this.handR.x.lerp(wantW, S.w); this.handR.v.multiplyScalar(1 - S.w); }
    const hand = this.toCreature(this.handR.x);

    // The arm reaches for the grip. The hand hangs off the forearm the way a hand does, so the wrist
    // sits a palm's length short of the grip, on the line from the shoulder.
    const palmRest = V().subVectors(this.gripRest, b.handR.rest), palmLen = palmRest.length();
    const fromShoulder = V().subVectors(hand, sh).normalize();
    const wrist = V().copy(hand).addScaledVector(fromShoulder, -palmLen);
    limbIK(r, b.upperArmR, b.foreArmR, wrist, V(-0.75, 0.1, -0.65).lerp(S.pole, S.hb), V(0, 0, -1));
    // on guard, the captured arm takes over: elbow back, fist by the hip
    if (mc && rd > 0.001) { mc.blend("ready", b.upperArmR, ru, rd * P.mcReady); mc.blend("ready", b.foreArmR, ru, rd * P.mcReady); }
    r.update();
    const wristNow = V().copy(b.foreArmR.tail).sub(b.foreArmR.rest).applyQuaternion(b.foreArmR.wq).add(b.foreArmR.wp);
    const grip = V().subVectors(wristNow, b.upperArmR.wp).normalize().multiplyScalar(palmLen).add(wristNow);

    // Where the blade wants to point (his own frame). Low and ahead when he stands, lower and wider
    // when he walks; cocked up over the shoulder line when he is on guard.
    const dirWant = V(-0.12, -0.60, 0.79).lerp(V(-0.24, -0.52, 0.82), w)
      .lerp(V(0.30, 0.42, 0.86), look).lerp(V(-0.30, 0.74, 0.60), smooth(0, 1, rd));
    dirWant.y += 0.25 * heft; dirWant.normalize();
    if (S.hb > 0) dirWant.lerp(S.dir, S.hb).normalize();
    // the tip is heavy: it follows on a spring, in the world, so it lags his turns and dips with his steps
    const tipW = this.toWorld(V().copy(grip).addScaledVector(dirWant, P.swordReach));
    if (!this.tipInit) { this.tipMass.x.copy(tipW); this.tipMass.v.set(0, 0, 0); this.tipInit = true; }
    this.tipMass.step(tipW, dt);
    if (S.w > 0) { this.tipMass.x.lerp(tipW, S.w); this.tipMass.v.multiplyScalar(1 - S.w); }
    const tip = this.toCreature(this.tipMass.x);
    const blade = V().subVectors(tip, grip);
    if (blade.lengthSq() < 1e-6) blade.copy(dirWant);
    blade.normalize();
    // it cannot go through the floor; if it touches, it scrapes
    const minY = (P.tipRadius - grip.y) / P.swordReach;
    s.scrape = 0;
    if (blade.y < minY) { blade.y = minY; const h = Math.hypot(blade.x, blade.z) || 1, k = Math.sqrt(Math.max(1 - minY * minY, 0)) / h; blade.x *= k; blade.z *= k; s.scrape = Math.hypot(this.tipMass.v.x, this.tipMass.v.z); }
    s.dir.copy(blade); s.grip.copy(grip);

    // the fist: palm line toward the grip, knuckles turned as far toward the blade as a forearm can turn
    const handW = aim(palmRest.normalize(), Z, V().subVectors(grip, wristNow), blade, Q());
    const rel = b.foreArmR.wq.clone().invert().multiply(handW);
    const axis = b.foreArmR.dir;
    const full = twistAngle(rel, axis), tw = THREE.MathUtils.clamp(full, -2.3, 2.3);
    const swing = rel.clone().multiply(Q().setFromAxisAngle(axis, -full));
    const ang = 2 * Math.acos(Math.min(1, Math.abs(swing.w)));
    const bend = P.wristBend + 0.3 * S.w;                                        // (he lets it go further when he throws it)
    if (ang > bend) swing.slerp(Q(), 1 - bend / ang);                            // the wrist itself only bends so far
    b.foreTwistR.q.setFromAxisAngle(axis, tw * 0.6);
    b.handR.q.copy(swing).multiply(Q().setFromAxisAngle(axis, tw));
    // on guard the captured wrist holds it, and the blade goes where that fist points
    if (mc && rd > 0.001) {
      b.foreTwistR.q.slerp(Q(), rd); mc.blend("ready", b.handR, ru, rd);
      r.update();
      // ...lifted a little: a blade held level reads as resting, a blade held up reads as about to fall
      s.dir.lerp(V().copy(this.fistAxis).applyQuaternion(b.handR.wq).add(V(0, 0.5, 0)).normalize(), smooth(0, 1, rd)).normalize();
    }
  }
  finishSword() {
    // The sword sits in the fist. It points where the fist points, rocked toward where its weight
    // pulls it by no more than a handle can rock in a closed hand.
    const s = this.sword, b = this.b, P = this.P;
    this.rig.point(b.handR, this.gripRest, s.grip);
    const fist = V().copy(this.fistAxis).applyQuaternion(b.handR.wq);
    const ang = fist.angleTo(s.dir);
    const dir = ang < 1e-4 ? fist : V().copy(fist).applyAxisAngle(V().crossVectors(fist, s.dir).normalize(), Math.min(ang, P.fistSlack + 0.25 * this.sw.w));
    const minY = (P.tipRadius - s.grip.y) / P.swordReach;
    if (dir.y < minY) { dir.y = minY; dir.normalize(); }
    s.pos.copy(s.grip);
    // the flat of the blade stays in the plane of the forearm: its edge leads
    const edge = V().copy(b.foreArmR.dir).applyQuaternion(b.foreArmR.wq).negate();
    s.quat.copy(aim(Y, X, dir, edge, Q()));
    s.tip.copy(s.grip).addScaledVector(dir, P.swordReach);
  }

  // ------------------------------------------------------------ head
  poseHead(dt) {
    const b = this.b, r = this.rig, t = this.t;
    r.update();
    // where he wants to look, as yaw/pitch relative to his body
    let yaw = 0, pitch = 4;
    if (this.want.look) {
      const c = this.toCreature(this.want.look), e = this.rig.point(b.head, this.eyesRest);
      yaw = Math.atan2(c.x - e.x, c.z - e.z) / RAD; pitch = -Math.atan2(c.y - e.y, Math.hypot(c.x - e.x, c.z - e.z)) / RAD;
    } else {
      // nothing to look at: he looks around, in jumps, like something listening
      if (t > this.glance.until) {
        const n = Math.floor(t * 13.7);
        const far = rand(n, 1) > 0.7;
        this.glance.yaw = (rand(n, 2) * 2 - 1) * (far ? 62 : 22) * (this.walking ? 0.45 : 1);
        this.glance.pitch = 2 + (rand(n, 3) * 2 - 1) * 9;
        this.glance.until = t + (far ? 1.2 : 2.2) + 3.2 * rand(n, 4);
      }
      yaw = this.glance.yaw; pitch = this.glance.pitch;
      if (this.fid.kind === "blade") { const e = Math.sin(Math.PI * smooth(0, 1, this.fid.k)); yaw = lerp(yaw, -22, Math.min(1, e * 1.6)); pitch = lerp(pitch, 30, Math.min(1, e * 1.6)); }
    }
    yaw = THREE.MathUtils.clamp(yaw, -78, 78); pitch = THREE.MathUtils.clamp(pitch, -32, 38);
    const gy = this.gazeYaw.step(yaw, dt), gp = this.gazePitch.step(pitch, dt);
    // the head is aimed in the creature's frame, not the chest's: the torso can sway under it
    const nod = this.headLag.step(-this.impact.x * 16, dt);
    // idle habit: roll the neck
    let rollN = 0;
    if (this.brk.kind === "neck") { const k = (t - this.brk.t0) / 2.6; if (k < 1) rollN = 17 * Math.sin(k * TAU) * Math.sin(k * Math.PI); else this.brk.kind = null; }
    const bodyYaw = twistAngle(b.upperChest.wq, Y) / RAD;
    const neckW = ypr(bodyYaw * 0.5 + gy * 0.42, 5 + gp * 0.4 + nod * 0.5, rollN * 0.5);
    r.setWorldQuat(b.neck, neckW);
    const headW = ypr(gy + 0.12 * bodyYaw, gp + nod + 2.5 * this.br * 0.3, rollN + gy * 0.06);
    r.setWorldQuat(b.head, headW);
    // idle habits are scheduled here
    if (!this.walking && !this.brk.kind && t > this.brk.next && this.ready < 0.1 && !this.sw.phase) {
      this.brk.kind = rand(Math.floor(t * 3.1), 9) > 0.5 ? "heft" : "neck"; this.brk.t0 = t; this.brk.next = t + 14 + 16 * rand(Math.floor(t * 5.3), 8);
    }
    if (this.walking) this.brk.next = Math.max(this.brk.next, t + 4);
  }

  // ------------------------------------------------------------ belly and chest: masses on springs
  poseMass(dt) {
    const b = this.b, S = this.P.scale;
    const run = (bone, spring, max) => {
      // where the mass would be if it were bolted on, in the world
      const anchor = this.toWorld(V().copy(bone.rest).sub(bone.up.rest).add(bone.o).applyQuaternion(bone.up.wq).add(bone.up.wp));
      if (!this.massInit) { spring.x.copy(anchor); spring.v.set(0, 0, 0); }
      const p = spring.step(anchor, dt);
      const off = V().subVectors(p, anchor).multiplyScalar(1 / S).applyAxisAngle(Y, -this.root.yaw);
      if (off.length() > max) { off.setLength(max); }
      bone.o.add(off.applyQuaternion(bone.up.wq.clone().invert()));
    };
    run(b.belly, this.belly, 0.03);
    run(b.breath, this.chestMass, 0.014);
    this.massInit = true;
  }
}
