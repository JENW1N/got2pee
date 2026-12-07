// Anderson. He watches.
//
// Two states, and the whole character is the difference between them:
//
//   the watch   He stands exactly as he was captured, hands in his pockets, and
//               does not sway, shift or fidget. People never stand that still.
//               Only the head moves: it follows you a beat late and far too
//               smoothly, in the world, so nothing his body does disturbs it.
//               Every so often it tips slowly to one side and stays there. The
//               body only squares up to you after the head has already arrived.
//               The longer he watches, the further he leans toward you.
//   the scurry  When he moves he drops into a crouch and patters: a goblin's
//               cadence, short quick steps, knees bent, hunched, elbows tucked
//               and pumping, hips scuttling side to side. The head stays locked
//               on you the whole way.
//   the lean    peek(): he stands hidden beside a doorway, then bends sideways
//               from the hips until his head and one shoulder come round the
//               jamb, head tilted, eyes on you; the tilt deepens while he holds.
//               leave(): he snaps upright and scurries off, faster.
//
// Feet are planted in the world and the legs solved back from them (as Bill's
// are), so he never slides. Pure maths (three.js only): tools/pose_dump_anderson.mjs
// runs this file in node to render frames offline.
import * as THREE from "three";
import { Rig, X, Y, Z, quat, ypr, limbIK, twistAngle, Spring, noise, rand, smooth, lerp, damp } from "./rig.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const TAU = Math.PI * 2, RAD = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;

export const ANDERSON = {
  scale: 1.0,             // he is rigged at his measured height, 1.71 m (the capture is at world scale)
  // --- the scurry. walkSpeed is derived: cadence x stepLength x scale / 60.
  cadence: 200,           // steps per minute at his usual pace (Bill takes about 80)
  stepLength: 0.36,       // metres per step at his usual pace, his own units
  cadenceGain: 0.6,       // going faster is paid this much in cadence, the rest in step length
  leaveSpeed: 2.2,        // m/s: how he goes when he is done with you
  duty: 0.56,             // fraction of a stride each foot is down at his usual pace...
  dutyFast: 0.44,         // ...and flat out (under 0.5 = both feet off the floor: a run)
  stanceWidth: 0.125,     // half the distance between the feet when scurrying
  footYaw: [-12, 0],      // degrees added to [left, right] foot: he was captured with the left turned far out
  stepHeight: 0.06,
  crouch: 0.10,           // how far the hips drop
  bob: 0.016,             // the low bounce, twice a stride
  scuttle: 0.032,         // hips side to side, metres
  pelvisYaw: 11, pelvisRoll: 5,
  hunch: 26,              // degrees the spine curls forward, hips to shoulders
  elbowPump: 0.02,        // metres the tucked elbows work back and forth
  shoulderJitter: 4,      // degrees
  turnRate: 4.0,          // rad/s while moving
  // --- the watch
  breathRate: 0.14, breathDepth: 0.35,   // slow and shallow: you have to look for it
  gazeDelay: 0.32,        // seconds his head runs behind you
  gazeFreq: 0.9,          // Hz of the (critically damped) follow: lower = smoother
  headMax: 88,            // degrees the head will turn off the chest
  squareAt: 40,           // the body turns to face you once the head is this far round...
  squareDelay: 0.8,       // ...and has been resting there this long
  squareRate: 170,        // degrees a second, in a quick shuffle
  tiltEvery: [8, 18],     // seconds between head tilts
  tiltAngle: [9, 16],     // degrees
  leanIn: 3.5,            // degrees he has leaned toward you after a long stare
  loomLean: 11,           // degrees more, when the game says he is close (want.loom 0..1): he bends toward you from the hips
  // --- the doorway
  peekSide: 0.33,         // where he stands: this far along the wall from the jamb, out of sight...
  peekBack: 0.36,         // ...and this far back from it, on his side of the wall
  peekOut: 0.13,          // how far past the jamb his eyes come
  peekShift: 0.11,        // how far the hips slide toward the doorway at full lean (the rest is bend)
  peekIn: 1.5,            // seconds to lean in
  peekSnap: 0.2,          // seconds to snap back
  peekTilt: 12,           // extra head tilt at full lean, degrees
  peekDeepen: 7,          // more tilt, creeping in while he holds
};

export class AndersonAnimator {
  constructor(rigJson, opts = {}) {
    this.P = { ...ANDERSON, ...opts };
    Object.defineProperty(this.P, "walkSpeed", { enumerable: true, get() { return this.cadence * this.stepLength * this.scale / 60; }, set() {} });
    this.rig = new Rig(rigJson);
    const r = this.rig, b = (n) => r.bone(n);
    this.b = Object.fromEntries(r.bones.map((x) => [x.name, x]));
    this.root = { pos: V(), yaw: 0 };              // world placement of the creature's origin
    this.vel = V();
    this.want = { speed: 0, yaw: 0, look: null, face: true, loom: 0 };   // what the game asks for
    this.loom = 0;
    this.speed = 0;
    this.t = 0; this.phase = 0; this.walking = false; this.walkBlend = 0;
    this.stepsPerMinute = 0;
    this.events = [];
    this.eyesRest = V(...rigJson.eyes);

    this.feet = [1, -1].map((side) => {
      const s = side > 0 ? "L" : "R";
      const ankle = b("foot" + s).rest, ball = b("toe" + s).rest, hip = b("thigh" + s).rest, knee = b("shin" + s).rest;
      // the way this knee bends at rest: IK that bends it the same way reproduces the capture exactly when he stands
      const line = V().subVectors(ankle, hip).normalize();
      const pole = V().subVectors(knee, hip); pole.addScaledVector(line, -pole.dot(line));
      if (pole.length() < 0.004) pole.set(side * 0.2, 0, 1);
      pole.y = 0; pole.normalize();
      return {
        side, s, thigh: b("thigh" + s), shin: b("shin" + s), foot: b("foot" + s), toe: b("toe" + s),
        ankleH: ankle.y, home: V(ankle.x, 0, ankle.z), restPole: pole,
        ballOff: V(ball.x - ankle.x, ball.y - ankle.y, ball.z - ankle.z),
        plant: V(), plantYaw: 0, from: V(), fromYaw: 0, to: V(), toYaw: 0,
        swinging: false, s01: 0, dur: 0.16, lift: this.P.stepHeight,
        pos: V(), yaw: 0, pitch: 0, height: 0,
      };
    });
    this.placeFeet();

    this.impact = new Spring(4.5, 0.6);
    this.gazeYaw = new Spring(this.P.gazeFreq, 1.0); this.gazePitch = new Spring(this.P.gazeFreq, 1.0);
    this.gazeLine = []; this.gazeInit = false;
    this.gy = 0; this.gp = 0; this.gyHeld = 0; this.gySide = 0; this.headWas = null; this.headTurn = 0; this.headNow = 0; this.headWorld = 0; this.headInit = false;
    this.tilt = { from: 0, to: 0, t0: -100, next: 6 + 6 * rand(1, 5), hold: 3, phase: "rest" };
    this.tiltNow = 0;
    this.breath = 0; this.br = 0;
    this.stare = 0;                                 // 0..1, grows while he stands watching
    this.sq = { t: 0, on: false };                  // squaring up to you
    this.torso = { o: V(), hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], upperChest: [0, 0, 0] };
    // the doorway
    this.pk = { state: "none", jamb: V(), into: V(0, 0, 1), open: V(1, 0, 0), spot: V(), yaw: 0, t0: 0, a: 0, a0: 0, s: 0, sgn: 1, held: 0, leaveYaw: 0, leaveSpeed: 0, x0: 0 };
    this.peekAmount = 0;
  }

  // ------------------------------------------------------------ frames of reference
  toWorld(c, out = V()) { return out.copy(c).multiplyScalar(this.P.scale).applyAxisAngle(Y, this.root.yaw).add(this.root.pos); }
  toCreature(w, out = V()) { return out.copy(w).sub(this.root.pos).applyAxisAngle(Y, -this.root.yaw).multiplyScalar(1 / this.P.scale); }
  // his eyes (midway between them), in the world; and the way his face points
  eyeWorld(out = V()) { return this.toWorld(this.rig.point(this.b.head, this.eyesRest, out), out); }
  faceDir(out = V()) { return out.set(0, 0, 1).applyQuaternion(this.b.head.wq).applyAxisAngle(Y, this.root.yaw); }

  footYawOf(f) { return this.root.yaw + this.P.footYaw[f.side > 0 ? 0 : 1] * RAD; }
  neutralFoot(f, out = V()) { return this.toWorld(f.home, out); }
  placeFeet() { for (const f of this.feet) { this.neutralFoot(f, f.plant); f.plantYaw = this.footYawOf(f); f.swinging = false; } }
  teleport(pos, yaw) {
    this.events.length = 0;                          // (what he did on his last tick in the world is not news where he is now)
    this.root.pos.copy(pos); this.root.yaw = yaw; this.want.yaw = yaw; this.speed = 0; this.walkBlend = 0;
    this.placeFeet(); this.gazeInit = false; this.gazeLine.length = 0; this.sq.t = 0; this.sq.on = false; this.stare = 0;
    if (this.pk.state !== "none") { this.pk.state = "none"; this.pk.a = 0; this.pk.s = 0; this.peekAmount = 0; }
  }

  // ------------------------------------------------------------ the doorway
  // jamb: a point on the edge of the opening (world; height ignored). into: direction through the doorway into the
  // room he will look into. Which way the opening lies from the jamb, one of: open (direction along the wall, jamb ->
  // opening), center (any point in the opening), or side (+1 = the jamb is the left edge as you walk into the room).
  peekSpot(o, out = { pos: V(), yaw: 0 }) {
    const P = this.P, into = V(o.into.x, 0, o.into.z).normalize();
    const open = o.open ? V(o.open.x, 0, o.open.z) : o.center ? V(o.center.x - o.jamb.x, 0, o.center.z - o.jamb.z) : V().crossVectors(into, Y).multiplyScalar(o.side ?? 1);
    open.addScaledVector(into, -open.dot(into)).normalize();
    out.pos.set(o.jamb.x, this.root.pos.y, o.jamb.z).addScaledVector(open, -P.peekSide * P.scale).addScaledVector(into, -P.peekBack * P.scale);
    out.yaw = Math.atan2(into.x, into.z);
    out.into = into; out.open = open;
    return out;
  }
  // Go to the doorway and lean round it. teleport: true puts him behind the wall at once (he is out of sight there).
  peek(o) {
    const pk = this.pk, s = this.peekSpot(o);
    pk.jamb.set(o.jamb.x, 0, o.jamb.z); pk.into.copy(s.into); pk.open.copy(s.open); pk.spot.copy(s.pos); pk.yaw = s.yaw;
    pk.a = 0; pk.s = 0; pk.held = 0; this.peekAmount = 0;
    if (o.teleport) { this.teleport(s.pos, s.yaw); pk.state = "in"; pk.t0 = this.t; this.events.push({ type: "peekStart" }); }
    else pk.state = "go";
    this.want.speed = 0;
    return this;
  }
  // Snap back and go. yaw: the way to run (default: along the wall, away from the opening); speed: m/s.
  leave(o = {}) {
    const pk = this.pk, P = this.P;
    pk.leaveYaw = o.yaw ?? (pk.state === "none" ? this.root.yaw + Math.PI : Math.atan2(-pk.open.x, -pk.open.z));
    pk.leaveSpeed = o.speed ?? P.leaveSpeed;
    if (pk.state === "in" || pk.state === "hold") { pk.state = "out"; pk.t0 = this.t; pk.a0 = pk.a; }
    else { pk.state = "none"; pk.a = 0; this.want.speed = pk.leaveSpeed; this.want.yaw = pk.leaveYaw; }
    return this;
  }
  // Give up on the doorway before he has leaned (he was only on his way there). No effect once he is leaning.
  cancelPeek() { const pk = this.pk; if (pk.state === "go" || pk.state === "turn") { pk.state = "none"; pk.a = 0; this.want.speed = 0; } return this; }
  get peeking() { return this.pk.state; }

  // ------------------------------------------------------------ one frame
  update(dt) {
    const P = this.P, pk = this.pk;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    this.events.length = 0;

    // --- what he is trying to do
    let wantSpeed = this.want.speed, wantYaw = this.want.yaw, turn = P.turnRate;
    const lookYaw = this.want.look ? Math.atan2(this.want.look.x - this.root.pos.x, this.want.look.z - this.root.pos.z) : null;
    if (pk.state === "go") {
      const dx = pk.spot.x - this.root.pos.x, dz = pk.spot.z - this.root.pos.z, dist = Math.hypot(dx, dz);
      if (dist > 0.09) { wantYaw = Math.atan2(dx, dz); wantSpeed = Math.min(P.walkSpeed, Math.max(0.3, dist * 3)); if (Math.abs(wrap(wantYaw - this.root.yaw)) > 1.0) wantSpeed = Math.min(wantSpeed, 0.01); }
      else pk.state = "turn";
    }
    if (pk.state === "turn") {
      wantSpeed = 0; wantYaw = pk.yaw;
      const dx = pk.spot.x - this.root.pos.x, dz = pk.spot.z - this.root.pos.z, dist = Math.hypot(dx, dz), stepd = Math.min(dist, 0.5 * dt);
      if (dist > 1e-5) { this.root.pos.x += dx / dist * stepd; this.root.pos.z += dz / dist * stepd; }
      const settled = this.feet.every((f) => !f.swinging && this.neutralFoot(f).distanceTo(f.plant) < 0.08 * P.scale);
      if (dist < 0.01 && Math.abs(wrap(pk.yaw - this.root.yaw)) < 0.03 && this.speed === 0 && settled) { pk.state = "in"; pk.t0 = this.t; this.events.push({ type: "peekStart" }); }
    }
    if (pk.state === "in" || pk.state === "hold" || pk.state === "out") { wantSpeed = 0; wantYaw = this.root.yaw; }
    // the watch: the body squares up only after the head has got there and rested
    if (pk.state === "none" && wantSpeed === 0 && this.speed === 0 && lookYaw !== null && this.want.face !== false) {
      const rel = wrap(lookYaw - this.root.yaw), headThere = Math.abs(wrap(this.gazeYaw.x - lookYaw)) < 7 * RAD || Math.abs(this.gy) > P.headMax - 3;
      if (Math.abs(rel) > P.squareAt * RAD && headThere) this.sq.t += dt; else if (!this.sq.on) this.sq.t = 0;
      if (this.sq.t > P.squareDelay) this.sq.on = true;
      if (this.sq.on) { this.want.yaw = wantYaw = lookYaw; if (Math.abs(rel) < 4 * RAD) { this.sq.on = false; this.sq.t = 0; } }
    } else { this.sq.t = 0; this.sq.on = false; }

    // --- drive: no wind-up. He is still, and then he is moving.
    const dyaw = wrap(wantYaw - this.root.yaw);
    wantSpeed *= 1 - smooth(0.45, 1.2, Math.abs(dyaw));          // facing the wrong way: he turns on the spot first, then goes
    this.speed = damp(this.speed, wantSpeed, wantSpeed > this.speed ? 9 : 12, dt);
    if (this.speed < 0.03 && wantSpeed < 0.03) this.speed = 0;
    const maxTurn = (this.speed > 0.05 ? turn : P.squareRate * RAD) * dt;
    this.root.yaw += clamp(dyaw, -maxTurn, maxTurn);
    this.vel.set(Math.sin(this.root.yaw), 0, Math.cos(this.root.yaw)).multiplyScalar(this.speed);
    this.root.pos.addScaledVector(this.vel, dt);
    const v = this.speed / P.scale;
    const wasWalking = this.walking;
    this.walking = v > 0.06;
    this.walkBlend = damp(this.walkBlend, this.walking ? 1 : 0, this.walking ? 14 : 9, dt);   // he drops into the crouch, and pops out of it
    this.stare = this.walking || !this.want.look ? 0 : Math.min(1, this.stare + dt / 25);

    // --- the lean's progress
    if (pk.state === "in") { const k = (this.t - pk.t0) / P.peekIn; pk.a = k >= 1 ? 1 : k * k * k * (k * (k * 6 - 15) + 10); if (k >= 1) { pk.state = "hold"; pk.held = 0; this.events.push({ type: "peekFull" }); } }
    else if (pk.state === "hold") { pk.a = 1; pk.held += dt; }
    else if (pk.state === "out") {
      const k = (this.t - pk.t0) / P.peekSnap; pk.a = pk.a0 * (k >= 1 ? 0 : (1 - k) ** 3);
      if (k >= 1) { pk.state = "none"; pk.a = 0; pk.s = 0; this.want.speed = pk.leaveSpeed; this.want.yaw = pk.leaveYaw; this.events.push({ type: "peekGone" }); }
    }

    this.stepFeet(dt, v, wasWalking);
    this.aimGaze(dt);
    this.poseBody(dt, v);
    this.solveLean();
    this.headWorld = this.root.yaw + this.headNow * RAD; this.headInit = true;
    this.poseLegs();
    this.rig.update();
    return this;
  }

  // steps a minute and metres a step at speed v (his units)
  gait(v) {
    const P = this.P, v0 = P.cadence * P.stepLength / 60, r = Math.max(v, 1e-3) / v0;
    const cad = P.cadence * Math.max(0.8, Math.pow(r, P.cadenceGain));
    const fast = smooth(1.05, Math.max(1.2, P.leaveSpeed / P.scale / v0), r);
    return { cad, step: v * 60 / cad, duty: lerp(P.duty, P.dutyFast, fast), fast };
  }

  // ------------------------------------------------------------ feet
  stepFeet(dt, v, wasWalking) {
    const P = this.P, [L, R] = this.feet, g = this.gait(v);
    const cycle = Math.max(2 * g.step, 0.05), duty = g.duty;
    this.fast = g.fast;
    this.stepsPerMinute = this.walking ? g.cad : 0;
    if (this.walking) {
      if (!wasWalking) {
        const air = this.feet.find((f) => f.swinging);
        const back = air ?? (this.toCreature(L.plant).z - L.home.z < this.toCreature(R.plant).z - R.home.z ? L : R);
        const at = duty + (air ? air.s01 * (1 - duty) * 0.999 : 0);
        this.phase = back === L ? at : (at + 0.5) % 1;
      }
      this.phase = (this.phase + (g.cad / 120) * dt) % 1;
    }
    const stanceLen = duty * cycle;
    if (this.walking) {
      for (const f of this.feet) {
        const other = f === L ? R : L;
        if (!f.swinging && !other.swinging && this.toCreature(f.plant).z < -(stanceLen * 0.5 + 0.09))
          this.phase = f === L ? duty : (duty + 0.5) % 1;
      }
    }
    const leaning = this.pk.state === "in" || this.pk.state === "hold" || this.pk.state === "out";
    for (const f of this.feet) {
      const ph = f.side > 0 ? this.phase : (this.phase + 0.5) % 1;   // 0 = this foot lands
      if (this.walking) {
        const wantSwing = ph >= duty;
        if (wantSwing && !f.swinging) this.liftFoot(f, P.stepHeight * (0.8 + 0.5 * g.fast));
        if (f.swinging) {
          f.s01 = wantSwing ? (ph - duty) / (1 - duty) : 1;
          const tLeft = (1 - f.s01) * (1 - duty) * cycle / Math.max(v, 0.05);
          const ahead = stanceLen * 0.5 + v * tLeft;
          this.toWorld(V(f.side * P.stanceWidth, 0, ahead + f.home.z), f.to);
          f.toYaw = this.footYawOf(f);
          if (!wantSwing) this.landFoot(f, 0.35 + 0.4 * g.fast);
        }
      } else {
        if (f.swinging) {
          f.s01 = Math.min(1, f.s01 + dt / f.dur);
          this.neutralFoot(f, f.to); f.toYaw = this.footYawOf(f);
          if (f.s01 >= 1) this.landFoot(f, 0.25);
        } else if (!leaning) {
          const other = f === L ? R : L;
          const yawErr = Math.abs(wrap(f.plantYaw - this.footYawOf(f)));
          const err = this.neutralFoot(f).distanceTo(f.plant) / P.scale, worst = err + yawErr * 0.2;
          const oErr = this.neutralFoot(other).distanceTo(other.plant) / P.scale + Math.abs(wrap(other.plantYaw - this.footYawOf(other))) * 0.2;
          if (!other.swinging && worst > 0.06 && worst >= oErr - 0.01) { this.liftFoot(f, 0.03 + 0.12 * Math.min(err, 0.25)); f.dur = 0.11 + err * 0.22; }
        }
      }
      if (f.swinging) {
        const s = f.s01, e = s * s * (3 - 2 * s);
        const w = V().lerpVectors(f.from, f.to, lerp(e, s, 0.5));
        f.height = f.lift * Math.sin(Math.PI * Math.pow(s, 0.8));        // a quick flick, up early
        this.toCreature(w, f.pos);
        f.yaw = f.fromYaw + wrap(f.toYaw - f.fromYaw) * e - this.root.yaw;
        f.pitch = this.walking ? 24 * (1 - smooth(0, 0.5, s)) - 8 * Math.sin(Math.PI * smooth(0.5, 1, s)) : 0;
      } else {
        this.toCreature(f.plant, f.pos);
        f.yaw = f.plantYaw - this.root.yaw;
        f.height = 0;
        f.pitch = this.walking ? 24 * smooth(duty - 0.22, duty, ph) : 0;
      }
    }
  }
  liftFoot(f, lift) { f.swinging = true; f.s01 = 0; f.from.copy(f.plant); f.fromYaw = f.plantYaw; f.lift = lift; }
  landFoot(f, strength) {
    f.swinging = false; f.plant.copy(f.to); f.plantYaw = f.toYaw; f.s01 = 0;
    this.impact.kick(-0.25 * strength);
    this.events.push({ type: "footfall", side: f.s, pos: f.plant.clone(), strength });
  }

  // ------------------------------------------------------------ where the head points: in the world, late, smooth
  aimGaze(dt) {
    const P = this.P, pk = this.pk;
    let wy, pitch;
    if (this.want.look) {
      const e = this.eyeWorld(), c = this.want.look;
      wy = Math.atan2(c.x - e.x, c.z - e.z); pitch = -Math.atan2(c.y - e.y, Math.hypot(c.x - e.x, c.z - e.z)) / RAD;
    } else { wy = pk.state === "none" || pk.state === "go" ? this.root.yaw : pk.yaw; pitch = 2; }
    if (!this.gazeInit) { this.headInit = false; this.gySide = 0; this.gazeYaw.x = wy; this.gazeYaw.v = 0; this.gazePitch.x = pitch; this.gazePitch.v = 0; this.gazeLine.length = 0; this.gazeInit = true; }
    const line = this.gazeLine, last = line.length ? line[line.length - 1].wy : this.gazeYaw.x;
    line.push({ t: this.t, wy: last + wrap(wy - last), pitch });                 // unwrapped, so it never spins the long way
    while (line.length > 2 && line[1].t <= this.t - P.gazeDelay) line.shift();
    const then = line[0];
    this.gazeYaw.set(P.gazeFreq, 1); this.gazePitch.set(P.gazeFreq, 1);
    const gy = this.gazeYaw.step(then.wy, dt), gp = this.gazePitch.step(then.pitch, dt);
    this.gy = wrap(gy - this.root.yaw) / RAD; this.gp = clamp(gp, -40, 45);
    // which shoulder, when what he is looking at is behind him (see setTorso), and how far the head may come round this
    // frame: its turn in the world, so that his body turning under a held stare costs it nothing
    let rel = this.gy;
    // (25 degrees past straight behind, not more: held for longer, his head stayed over the far shoulder for half a
    // second after you had plainly come round to the other one. 25 covers weaving across the line of his back from
    // 1.5 m and further, which is what made it flip.)
    if (Math.abs(rel) > 155) { this.gySide ||= Math.sign(rel) || 1; rel = this.gySide * Math.abs(rel); } else if (rel) this.gySide = Math.sign(rel);
    this.gyHeld = rel; this.headTurn = 540 * dt;
    this.headWas = this.headInit ? wrap(this.headWorld - this.root.yaw) / RAD : null;
    // the slow tilt
    const tl = this.tilt, t = this.t;
    if (this.walking || pk.state !== "none") { if (tl.phase !== "rest") { tl.phase = "rest"; tl.from = this.tiltNow; tl.to = 0; tl.t0 = t; } tl.next = Math.max(tl.next, t + 4); }
    else if (tl.phase === "rest" && t > tl.next) {
      const n = Math.floor(t * 3.3);
      tl.phase = "over"; tl.from = this.tiltNow; tl.t0 = t; tl.hold = 2.5 + 3 * rand(n, 2);
      tl.to = (rand(n, 3) > 0.5 ? 1 : -1) * lerp(P.tiltAngle[0], P.tiltAngle[1], rand(n, 4));
    } else if (tl.phase === "over" && t > tl.t0 + 2.4 + tl.hold) {
      tl.phase = "rest"; tl.from = this.tiltNow; tl.to = 0; tl.t0 = t; tl.next = t + lerp(P.tiltEvery[0], P.tiltEvery[1], rand(Math.floor(t * 5.1), 6));
    }
    this.tiltNow = lerp(tl.from, tl.to, smooth(0, tl.phase === "over" ? 2.4 : this.walking ? 0.25 : 1.9, t - tl.t0));
  }

  // ------------------------------------------------------------ pelvis and spine (everything but the lean)
  poseBody(dt, v) {
    const P = this.P, b = this.b, t = this.t, w = this.walkBlend, T = this.torso;
    const ph = this.phase * TAU, fast = this.fast ?? 0;
    const hit = this.impact.step(0, dt);
    this.breath += dt * P.breathRate;
    const bp = this.breath % 1;
    const br = this.br = (bp < 0.45 ? smooth(0, 0.45, bp) : 1 - smooth(0.45, 1, bp)) * P.breathDepth;
    const swayW = Math.sin(ph - 0.2), fall = -Math.cos(2 * ph - 0.9);
    this.loom = damp(this.loom, clamp(this.want.loom ?? 0, 0, 1), 2.5, dt);
    const lean = (P.leanIn * smooth(0, 1, this.stare) + P.loomLean * this.loom) * (1 - w);
    const hunch = w * P.hunch * (1 + 0.25 * fast);
    T.o.set(w * P.scuttle * swayW, -w * (P.crouch + 0.02 * fast) + w * P.bob * fall + hit * 0.05 - 0.0015 * br, -0.055 * w - 0.01 * lean / Math.max(P.leanIn, 1e-3));
    const pRoll = w * P.pelvisRoll * swayW;
    T.hips[0] = -w * P.pelvisYaw * Math.cos(ph); T.hips[1] = hunch * 0.30 + lean * 0.2; T.hips[2] = pRoll;
    const wind = w * P.pelvisYaw * 1.5 * Math.cos(ph + 0.2), over = -w * 4 * swayW;
    T.spine[0] = wind * 0.35; T.spine[1] = hunch * 0.27 + lean * 0.3 - br * 0.5; T.spine[2] = -pRoll * 0.5 + over * 0.4;
    T.chest[0] = wind * 0.40; T.chest[1] = hunch * 0.24 + lean * 0.3 - br * 0.8; T.chest[2] = -pRoll * 0.3 + over * 0.35;
    T.upperChest[0] = wind * 0.25; T.upperChest[1] = hunch * 0.19 + lean * 0.2 - br * 0.9; T.upperChest[2] = -pRoll * 0.2 + over * 0.25;
    // shoulders: a breath you can only just see; working fast and small when he runs
    const jit = w * P.shoulderJitter * Math.sin(ph + 0.6);
    ypr(0, 0, 1.2 * br + jit, b.clavicleL.q);
    ypr(0, 0, -1.2 * br + jit, b.clavicleR.q);
    b.breath.o.set(0, 0.002 * br, 0.006 * br);
    // elbows: tucked in and back in the crouch, pumping against the legs
    const pump = w * P.elbowPump * Math.cos(ph);
    if (b.elbowL) b.elbowL.o.set(-0.006 * w, 0.004 * w, -0.012 * w - pump);
    if (b.elbowR) b.elbowR.o.set(0.006 * w, 0.004 * w, -0.012 * w + pump);
  }

  // write the torso with lean `s` toward the doorway on top, then the head; leaves the rig up to date
  setTorso(s) {
    const b = this.b, T = this.torso, g = this.pk.sgn;
    b.hips.o.set(T.o.x + g * this.P.peekShift * s, T.o.y - 0.035 * s, T.o.z);
    ypr(T.hips[0], T.hips[1] + 1.5 * s, T.hips[2] - g * 6 * s, b.hips.q);
    ypr(T.spine[0], T.spine[1] + 2 * s, T.spine[2] - g * 7 * s, b.spine.q);
    ypr(T.chest[0], T.chest[1] + 2 * s, T.chest[2] - g * 7 * s, b.chest.q);
    ypr(T.upperChest[0] - g * 4 * s, T.upperChest[1] + 1.5 * s, T.upperChest[2] - g * 6 * s, b.upperChest.q);   // the near shoulder comes round first
    this.rig.update();
    // head: aimed in his own frame, so nothing the torso does moves the stare. The neck splits the difference.
    const P = this.P, pk = this.pk, r = this.rig;
    const chestYaw = twistAngle(b.upperChest.wq, Y) / RAD;
    // Behind him, the angle from his body to where he is looking goes from +180 to -180 in one step, and clamped to
    // what a neck can do that was his head (and his eyes) going from one shoulder to the other in a single frame, each
    // time you crossed the line of his back: running from your door with you 17 cm off his line, twice in a second.
    // So he keeps to the shoulder he is already looking over until you are round the other side (25 degrees past
    // straight behind), and when he does change it is a turn of the head, through the front, not a jump.
    // (This is tried a dozen times a frame by the lean's solver, so it keeps nothing: the side and where the head was
    // are settled once a frame, in aimGaze and at the end of update.)
    const gyLo = chestYaw - P.headMax, gyHi = chestYaw + P.headMax, gyTo = clamp(this.gyHeld, gyLo, gyHi);
    const gy = this.headWas === null ? gyTo : clamp(this.headWas + clamp(gyTo - this.headWas, -this.headTurn, this.headTurn), gyLo, gyHi);
    this.headNow = gy;
    const roll = this.tiltNow - g * (26 * s + P.peekTilt * s + P.peekDeepen * smooth(0.3, 4, pk.held) * (pk.state === "hold" ? 1 : pk.a));
    const headW = ypr(gy, this.gp, roll);
    r.setWorldQuat(b.neck, Q().copy(b.upperChest.wq).slerp(headW, 0.45));
    r.update(b.neck.index);
    r.setWorldQuat(b.head, headW);
    r.update(b.head.index);
  }

  // the lean is solved, not posed: how far must he bend for his eyes to be where the doorway needs them?
  solveLean() {
    const pk = this.pk, P = this.P, b = this.b;
    if (pk.a <= 0 || pk.state === "none" || pk.state === "go" || pk.state === "turn") { pk.s = 0; this.setTorso(0); this.peekAmount = 0; return; }
    const eyeX = (s) => { this.setTorso(s); return this.rig.point(b.head, this.eyesRest).x; };
    const target = this.toCreature(V().copy(pk.jamb).addScaledVector(pk.open, P.peekOut * P.scale));
    pk.sgn = target.x >= 0 ? 1 : -1;
    const x0 = eyeX(0), want = lerp(x0, target.x, pk.a);
    let lo = 0, hi = 1.7;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if ((eyeX(m) - want) * pk.sgn < 0) lo = m; else hi = m; }
    pk.s = (lo + hi) / 2;
    const got = eyeX(pk.s);
    this.peekAmount = clamp((got - x0) / (target.x - x0 || 1e-6), 0, 1);
  }

  // ------------------------------------------------------------ legs
  poseLegs() {
    const r = this.rig, hips = this.b.hips;
    let room = Infinity;
    const ank = [];
    for (const f of this.feet) {
      const fq = ypr(f.yaw / RAD, f.pitch, 0);
      const ballFloor = V(f.ballOff.x, 0, f.ballOff.z).applyAxisAngle(Y, f.yaw).add(f.pos); ballFloor.y = f.height + f.ankleH + f.ballOff.y;
      const a = V().copy(f.ballOff).negate().applyQuaternion(fq).add(ballFloor);
      if (f.pitch <= 0) { a.copy(f.pos); a.y = f.height + f.ankleH; }
      ank.push({ a, fq });
      const hip = f.thigh.wp, Lmax = (f.thigh.len + f.shin.len) * 0.9975;
      const dxz2 = (a.x - hip.x) ** 2 + (a.z - hip.z) ** 2;
      room = Math.min(room, a.y + Math.sqrt(Math.max(Lmax * Lmax - dxz2, 0.01)) - hip.y);
    }
    if (room < 0) { hips.o.y += room; r.update(); }
    const w = this.walkBlend;
    this.feet.forEach((f, i) => {
      const { a, fq } = ank[i];
      // standing, the knee bends the way it was captured; crouched, the knees go out over the toes
      const pole = V().copy(f.restPole).lerp(V(f.side * 0.42, 0, 0.9), 0.6 * w).applyAxisAngle(Y, f.yaw * 0.7);
      limbIK(r, f.thigh, f.shin, a, pole, f.restPole, 0.9985);
      f.foot.wp.copy(a);
      r.setWorldQuat(f.foot, fq);
      f.toe.q.copy(quat(X, -Math.max(f.pitch, 0) * (f.swinging ? 0.4 : 1)));
    });
  }
}
