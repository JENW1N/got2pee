// Your body, as the camera feels it: the bob and roll of walking, breath when you stand, a lean into
// a turn, the weight of stopping, the floor shaking under a big man's feet; and what your body does
// when you do something (bend for the bag, shove a locked door, knock, flinch, stare).
//
// None of this is the game's camera. The rules (who is looking at whom, where the blade is) read the
// plain camera; update() only works out the offsets, and main.js puts them on with apply() just
// before drawing and takes them off again with restore() straight after. So a test that never draws
// gets the same night as a player who does. Whatever you carry is hung on the drawn camera here too
// (B.after: src/game/hands.js).
import * as THREE from "three";

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const _e = new THREE.Euler(0, 0, 0, "YXZ"), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const bump = (k) => Math.sin(Math.PI * clamp(k, 0, 1));                      // out and back
const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const hit = (t, at, len) => (t < at || t > at + len ? 0 : Math.sin(Math.PI * (t - at) / len) ** 2);   // one short shove at a time

// Things your body does once, and how long each takes. Each gives offsets at time t (seconds in):
// push (metres forward), drop (metres down), side (metres to your right), pitch / yaw / roll (radians), fov (degrees).
// o.side: +1 / -1 picks a hand or a direction where it matters.
const GESTURES = {
  reach: { t: 0.55, f: (t, d) => { const b = bump(t / d); return { pitch: -0.13 * b, drop: 0.085 * b, push: 0.05 * b }; } },          // down to the floor for something
  take: { t: 0.45, f: (t, d) => { const b = bump(t / d); return { push: 0.07 * b, pitch: 0.025 * b, roll: -0.012 * b }; } },          // a hand out for something at chest height
  shove: { t: 0.62, f: (t) => { const a = hit(t, 0, 0.2), b = hit(t, 0.26, 0.26); return { push: 0.06 * a + 0.085 * b, pitch: -0.012 * b, roll: 0.008 * (a - b) }; } },   // a locked handle: tried, then tried harder
  knock: { t: 0.66, f: (t) => { const k = hit(t, 0, 0.14) + hit(t, 0.19, 0.14) + hit(t, 0.38, 0.14); return { push: 0.022 * k, roll: -0.006 * k, drop: 0.004 * k }; } },   // three raps
  toss: { t: 0.7, f: (t, d, o) => { const w = hit(t, 0, 0.3), s = hit(t, 0.22, 0.42); return { yaw: o.side * (0.05 * w - 0.07 * s), roll: o.side * (-0.03 * w + 0.035 * s), push: 0.05 * s, drop: 0.02 * w }; } },   // wind up, and let go
  fall: { t: 0.5, f: (t, d) => ({ drop: 0.02 * bump(t / d), pitch: -0.03 * bump(t / d) }) },                                          // it left your hand: you look after it
  startle: { t: 1.9, f: (t, d) => { const k = t < 0.14 ? ease(t / 0.14) : 1 - ease((t - 0.14) / (d - 0.14)); return { fov: -5.5 * k, push: -0.035 * k, pitch: 0.012 * k }; } },   // the first sight of him: you stop
  release: { t: 1.3, f: (t, d) => { const k = Math.exp(-t * 4.2) * Math.cos(t * 9); return { fov: 4.5 * k, push: -0.03 * Math.exp(-t * 3), pitch: -0.02 * Math.exp(-t * 3.5) * Math.sin(t * 7) }; } },   // the three seconds are over: you breathe out
  jolt: { t: 0.7, f: (t, d) => { const k = 1 - ease(t / d); return { fov: 6 * k, push: -0.02 * k }; } },                              // it missed: everything is very wide for a moment
  enter: { t: 0.85, f: (t, d) => { const k = ease(t / d); return { push: 0.34 * k, fov: -6 * k, pitch: -0.02 * bump(t / d) }; } },    // through a door (the picture is going dark as you do)
  leave: { t: 0.7, f: (t, d) => { const k = 1 - ease(t / d); return { push: -0.2 * k, fov: -4 * k }; } },                             // and back out of it
  stopped: { t: 0.32, f: (t, d) => { const k = 1 - ease(t / d); return { push: -0.035 * k, pitch: 0.014 * k }; } },                    // you walked into someone who does not move
  shoulder: { t: 0.6, f: (t, d, o) => { const a = hit(t, 0, 0.3), b = hit(t, 0.2, 0.4); return { roll: -o.side * (0.085 * a - 0.03 * b), yaw: o.side * 0.05 * a, side: -o.side * 0.03 * b, drop: 0.035 * a, push: 0.04 * b, fov: 3 * a }; } },   // a shoulder into him (side: +1 = he is on your right), and off him
  lie: { t: 0.5, f: (t, d) => ({ drop: 0.03 * bump(t / d) }) },
  down: { t: 2.6, f: (t, d) => { const k = Math.min(ease(t / 0.45), 1 - ease((t - (d - 0.7)) / 0.7)); return { pitch: -0.6 * k, push: 0.03 * k }; } },       // something is at your feet: you look
};

export function createBody(T) {
  const B = {
    phase: 0, move: 0, run: 0, breath: 0, yaw: null, turn: 0, strafe: 0, crouch: 0,
    dip: 0, dipV: 0, shake: 0, kick: 0, kickSide: 1, t: 0, weight: 0, lastSpeed: 0,
    focus: 0, lean: 0, gestures: [], after: null,
    // what apply() adds
    off: new THREE.Vector3(), pitch: 0, roll: 0, fov: 0, yawOff: 0, push: 0,
    saved: { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 0, on: false },
  };

  // Bill's foot lands dist metres away (strength ~1), or his blade goes past your head
  B.thump = (dist, strength = 1) => { B.shake = Math.min(0.03, B.shake + T.shakeStep * strength / (1 + (dist / 3.5) ** 2)); };
  B.wind = (near, side = 1) => { const k = 1 / (1 + (near / 0.5) ** 2); B.kick += T.bladeKick * k; B.kickSide = side; B.shake = Math.min(0.03, B.shake + T.shakeBlade * k); };
  B.jar = (k) => { B.shake = Math.min(0.035, B.shake + k); };                 // anything else that goes through you
  // something your body does once (see GESTURES). The same gesture twice restarts it.
  B.gesture = (name, o = {}) => {
    const g = GESTURES[name]; if (!g) return false;
    B.gestures = B.gestures.filter((x) => x.name !== name);
    B.gestures.push({ name, t: 0, dur: o.seconds ?? g.t, f: g.f, o: { side: 1, ...o } });
    return true;
  };
  B.reset = () => { B.crouch = 0; B.going = false; B.phase = 0; B.move = 0; B.run = 0; B.dip = 0; B.dipV = 0; B.shake = 0; B.kick = 0; B.turn = 0; B.strafe = 0; B.yaw = null; B.lastSpeed = 0; B.focus = 0; B.lean = 0; B.gestures.length = 0; };

  // once a tick. s: { camera, velocity, active (you are walking the world), runSpeed, walkSpeed, wind 0..1, fear 0..1,
  //                   sneak, focus 0..1 (the door: the world narrows onto his face), lean 0..1 (reading: you lean in) }
  // returns how many of your feet came down this tick (0 or 1), and whether you were running
  B.update = (dt, s) => {
    B.t += dt;
    const speed = s.active ? s.velocity.length() : 0;
    B.weight += ((s.active && T.bob ? 1 : 0) - B.weight) * Math.min(1, dt * 6);
    B.move += (clamp(speed / s.walkSpeed, 0, 1) - B.move) * Math.min(1, dt * 8);
    B.run += (clamp((speed - s.walkSpeed) / (s.runSpeed - s.walkSpeed), 0, 1) - B.run) * Math.min(1, dt * 5);
    // a step every stepWalk..stepRun metres
    const before = Math.floor(B.phase);
    B.crouch += ((s.active && s.sneak ? 1 : 0) - B.crouch) * Math.min(1, dt * 7);
    if (speed > 0.15) B.phase += speed * dt / lerp(lerp(T.stepWalk, T.stepSneak, B.crouch), T.stepRun, B.run);
    else B.phase += (Math.round(B.phase) - B.phase) * Math.min(1, dt * 6);          // feet come together when you stop
    const steps = Math.floor(B.phase) - before;
    // stopping has weight: the faster you were going, the more you sink into it
    if (speed > 0.7) { B.going = true; B.lastSpeed = Math.max(speed, B.lastSpeed * (1 - dt)); }
    else if (B.going && speed < 0.3) { B.going = false; B.dipV -= T.landDip * clamp(B.lastSpeed / s.runSpeed, 0.3, 1) * 22; B.lastSpeed = 0; }
    B.dipV += (-140 * B.dip - 16 * B.dipV) * dt; B.dip += B.dipV * dt;
    // how fast you are turning, and how much of your motion is sideways
    _e.setFromQuaternion(s.camera.quaternion);
    const yawRate = B.yaw === null ? 0 : Math.atan2(Math.sin(_e.y - B.yaw), Math.cos(_e.y - B.yaw)) / Math.max(dt, 1e-4);
    B.yaw = _e.y;
    B.turn += (clamp(yawRate, -4, 4) - B.turn) * Math.min(1, dt * 5);
    s.camera.getWorldDirection(_f); _f.y = 0; _f.normalize(); _r.crossVectors(_f, UP);
    B.strafe += ((s.active ? s.velocity.dot(_r) / s.runSpeed : 0) - B.strafe) * Math.min(1, dt * 6);
    // breath: slow at rest, quick when winded or afraid
    const need = clamp(Math.max(s.wind ?? 0, 0.6 * (s.fear ?? 0)), 0, 1);
    B.breath += dt * (13 + 34 * need) / 60;
    B.shake *= Math.exp(-dt * 7); B.kick *= Math.exp(-dt * 5);
    // the door: three seconds of not looking away. It comes on with the ring and lets go at once.
    const focus = clamp(s.focus ?? 0, 0, 1);
    B.focus += (focus - B.focus) * Math.min(1, dt * (focus > B.focus ? 5 : 9));
    B.lean += (clamp(s.lean ?? 0, 0, 1) - B.lean) * Math.min(1, dt * 4.5);
    // whatever you are in the middle of doing
    let gPush = 0, gDrop = 0, gSide = 0, gPitch = 0, gYaw = 0, gRoll = 0, gFov = 0;
    for (const g of B.gestures) {
      g.t += dt;
      const o = g.f(Math.min(g.t, g.dur), g.dur, g.o);
      gPush += o.push ?? 0; gDrop += o.drop ?? 0; gSide += o.side ?? 0; gPitch += o.pitch ?? 0; gYaw += o.yaw ?? 0; gRoll += o.roll ?? 0; gFov += o.fov ?? 0;
    }
    if (B.gestures.length) B.gestures = B.gestures.filter((g) => g.t < g.dur);

    // ---- the offsets
    const w = B.weight, sw = Math.sin(Math.PI * B.phase), amp = lerp(T.bobWalk, T.bobRun, B.run) * B.move;
    const still = 1 - B.move, br = Math.sin(B.breath * Math.PI * 2), fz = ease(B.focus);
    B.off.set(
      w * (T.swayWalk * (1 + B.run) * B.move * sw) + gSide,                                         // side to side, one foot then the other
      w * (-amp * (0.5 - 0.5 * Math.cos(2 * Math.PI * B.phase)) + B.dip + T.breathLift * (0.4 + 1.2 * need) * still * br * (1 - 0.7 * fz)) + Math.sin(B.t * 43) * B.shake - T.sneakDrop * B.crouch - gDrop,
      0);
    B.push = gPush + 0.07 * ease(B.lean) + 0.05 * fz;                                               // you lean toward what has your attention
    B.roll = w * (T.rollWalk * (1 + 1.2 * B.run) * B.move * sw - T.leanStrafe * B.strafe - T.leanTurn * B.turn * (0.4 + 0.6 * B.move)) + B.kick * B.kickSide + gRoll;
    B.pitch = w * (T.breathPitch * (0.5 + need) * still * br * (1 - 0.7 * fz) - 0.6 * B.dip) + Math.cos(B.t * 37) * B.shake * 0.4 + gPitch;
    B.yawOff = gYaw;
    B.fov = w * T.fovRun * B.run + (T.calm ? 0.3 : 1) * gFov - (T.ritualFov ?? 0) * fz - 3.5 * ease(B.lean);      // (reduce motion: the jolts of a gesture are a third of themselves)
    return { steps: s.active ? steps : 0, running: B.run > 0.5 };
  };

  // The night takes your head from you (he has you; the blade lands; you lie down): where your eyes really were, body
  // and all, is where that starts from. Without this the camera sprang up to standing height on that frame if you
  // were crouched.
  B.bake = (camera) => {
    _e.setFromQuaternion(camera.quaternion);
    const yaw = _e.y;
    camera.position.addScaledVector(_v.set(Math.cos(yaw), 0, -Math.sin(yaw)), B.off.x); camera.position.y += B.off.y;
    if (B.push) camera.position.addScaledVector(_f.set(-Math.sin(yaw), 0, -Math.cos(yaw)), B.push);
  };
  // put the body on the camera for one drawn frame
  B.apply = (camera) => {
    const S = B.saved;
    S.p.copy(camera.position); S.q.copy(camera.quaternion); S.fov = camera.fov; S.on = true;
    _e.setFromQuaternion(camera.quaternion);
    const yaw = _e.y;
    _v.set(Math.cos(yaw), 0, -Math.sin(yaw));                                      // your right
    camera.position.addScaledVector(_v, B.off.x); camera.position.y += B.off.y;
    if (B.push) camera.position.addScaledVector(_f.set(-Math.sin(yaw), 0, -Math.cos(yaw)), B.push);
    camera.quaternion.multiply(_q.setFromEuler(_e.set(B.pitch, B.yawOff, B.roll, "YXZ")));
    if (Math.abs(B.fov) > 0.01) { camera.fov = S.fov + B.fov; camera.updateProjectionMatrix(); }
    if (B.after) B.after(camera, yaw);                                             // what you are holding goes where your hands now are
  };
  B.restore = (camera) => {
    const S = B.saved; if (!S.on) return; S.on = false;
    camera.position.copy(S.p); camera.quaternion.copy(S.q);
    if (camera.fov !== S.fov) { camera.fov = S.fov; camera.updateProjectionMatrix(); }
  };
  return B;
}
