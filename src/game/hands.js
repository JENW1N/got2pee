// What you are carrying, where you can see it.
//
// There are no arms in this game, and in the dark there do not need to be: what reads is the thing
// itself, low at the edge of your sight, moving the way a carried thing moves. The trash bag hangs
// from your right hand and swings (it is a pendulum: it lags when you set off, swings on when you
// stop, and keeps time with your feet in between); the toilet roll rides in your left; the RA's slip
// comes up in front of you while you read it.
//
// Like the rest of your body (src/game/body.js) none of this is in the rules' world. update() runs
// once a tick and only works out angles and how far each thing is raised; place() runs when a frame
// is drawn, on the camera as drawn, and puts the meshes there. Things also travel: up from the floor
// into your hand, out of your hand into the trash room. Those are flights, drawn the same way.
import * as THREE from "three";

const clamp = THREE.MathUtils.clamp;
const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const _r = new THREE.Vector3(), _f = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _yq = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// where each thing is held, from your eyes: metres to your right, up, and ahead (in the frame of your
// shoulders, not your gaze: look down and you see more of it). hang: the mesh's own point that is in
// your hand. low: how far below that it waits when it is not out.
const HELD = {
  bag: { at: [0.37, -0.3, 0.6], hang: [0, 0.5, 0], low: 0.55, swing: 1 },
  roll: { at: [-0.275, -0.27, 0.47], hang: [0, 0, 0], low: 0.3, swing: 0.25 },
  slip: { at: [0.02, -0.2, 0.4], hang: [0, 0, 0], low: 0.32, swing: 0.08, tilt: -0.95 },
};

// props: src/game/props.js (it has heldBag, heldRoll, heldSlip: the same things, built to be seen close)
export function createHands({ props }) {
  const item = (name, prop) => ({ name, prop, k: 0, want: 0, ax: 0, az: 0, vx: 0, vz: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), placed: false, ...HELD[name] });
  const H = {
    items: { bag: item("bag", props.heldBag), roll: item("roll", props.heldRoll), slip: item("slip", props.heldSlip) },
    flights: [], vel: new THREE.Vector3(), yaw: null, on: false,
  };

  // once a tick. s: { active (you are in the night, in your body), bag, roll, slip (is each in your hand),
  //                   velocity (world), yaw (radians, the way you face), phase / move (body.js: your feet) }
  H.update = (dt, s) => {
    H.on = !!s.active;
    // how your shoulders are accelerating, in their own frame
    const yaw = s.yaw ?? 0, yawRate = H.yaw === null ? 0 : Math.atan2(Math.sin(yaw - H.yaw), Math.cos(yaw - H.yaw)) / Math.max(dt, 1e-4);
    H.yaw = yaw;
    _f.set(-Math.sin(yaw), 0, -Math.cos(yaw)); _r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _a.copy(s.velocity ?? _a.set(0, 0, 0)).sub(H.vel).multiplyScalar(1 / Math.max(dt, 1e-4)); H.vel.copy(s.velocity ?? H.vel.set(0, 0, 0));
    const aF = clamp(_a.dot(_f), -12, 12), aR = clamp(_a.dot(_r), -12, 12), stride = Math.sin(Math.PI * (s.phase ?? 0)) * (s.move ?? 0);
    for (const it of Object.values(H.items)) {
      it.want = s.active && s[it.name] ? 1 : 0;
      it.k = clamp(it.k + (it.want ? dt / 0.4 : -dt / 0.3), 0, 1);
      // a pendulum half a metre long, damped: it lags what your hand does, and your stride keeps it going
      const w2 = 19, damp = 2.1, sw = it.swing;
      it.vx += (-w2 * it.ax - damp * it.vx - 0.115 * aF * sw + 1.5 * stride * sw) * dt;
      it.vz += (-w2 * it.az - damp * it.vz + 0.1 * aR * sw - 0.12 * clamp(yawRate, -4, 4) * sw) * dt;
      it.ax = clamp(it.ax + it.vx * dt, -0.6, 0.6); it.az = clamp(it.az + it.vz * dt, -0.5, 0.5);
      const flying = H.flights.some((f) => f.item === it);
      it.prop.on = H.on && (it.k > 0.001 || flying);
      it.prop.mesh.visible = false;                          // shown again by place(), if a frame is drawn with your body on
    }
    for (const f of H.flights) f.t += dt;
    const done = H.flights.filter((f) => f.t >= f.dur);
    if (done.length) {
      H.flights = H.flights.filter((f) => f.t < f.dur);
      // (A thing that has got where it was thrown is not in your hand on this frame either: it was still "on" from the
      // loop above, and with its flight over was drawn once more where a lowered hand would have it, a metre from
      // where it had just landed.)
      for (const f of done) { f.end?.(); if (!f.toHand) { f.item.k = 0; f.item.prop.on = false; } }
    }
    // Your hands are gone (you are through the restroom door, or he has you): what was on its way out of them still
    // gets where it was going. It used to be forgotten in the air: a bag dropped as you pressed E on the door was
    // nowhere for the rest of the night, and the bed kept saying "the trash first".
    if (!H.on && H.flights.length) { const cut = H.flights; H.flights = []; for (const f of cut) if (!f.toHand) { f.end?.(); f.item.k = 0; f.item.prop.on = false; } }
  };

  // where a held thing is, on the camera as drawn
  function hold(it, camera, yaw, out) {
    _r.set(Math.cos(yaw), 0, -Math.sin(yaw)); _f.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const up = it.at[1] - it.low * (1 - ease(it.k));
    _a.copy(camera.position).addScaledVector(_r, it.at[0]).addScaledVector(_f, it.at[2]); _a.y += up;       // the hand
    _yq.setFromAxisAngle(Y, yaw);
    out.q.copy(_yq).multiply(_q.setFromAxisAngle(X, it.ax + (it.tilt ?? 0))).multiply(_q2.setFromAxisAngle(Z, it.az));
    out.p.copy(_a).sub(_v.set(it.hang[0], it.hang[1], it.hang[2]).applyQuaternion(out.q));
    return out;
  }
  const _h = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  // when a frame is drawn (body.js B.after): camera is the drawn camera, yaw the way your shoulders face
  H.place = (camera, yaw) => {
    for (const it of Object.values(H.items)) {
      if (!it.prop.on) continue;
      const h = hold(it, camera, yaw, _h), fl = H.flights.find((f) => f.item === it);
      if (fl) {
        // on its way: from where it was (or from your hand) to your hand (or to where it is going), over an arc
        const k = clamp(fl.t / fl.dur, 0, 1), e = fl.toHand ? ease(k) : k * (0.4 + 0.6 * k);
        if (!fl.from) { fl.from = h.p.clone(); fl.fromQ = h.q.clone(); }
        const a = fl.toHand ? fl.from : fl.from, b = fl.toHand ? h.p : fl.to;
        it.prop.mesh.position.lerpVectors(a, b, e); it.prop.mesh.position.y += fl.arc * Math.sin(Math.PI * k);
        it.prop.mesh.quaternion.copy(fl.fromQ).slerp(fl.toHand ? h.q : fl.toQ ?? fl.fromQ, e);
        if (fl.spin) it.prop.mesh.quaternion.multiply(_q.setFromAxisAngle(X, fl.spin * k));
      } else { it.prop.mesh.position.copy(h.p); it.prop.mesh.quaternion.copy(h.q); }
      it.prop.mesh.visible = true;
    }
  };

  // it comes up off something (the floor, the tree) into your hand
  H.grab = (name, from, fromQ = null, seconds = 0.42) => {
    const it = H.items[name]; if (!it) return;
    it.k = 1; it.ax = it.az = it.vx = it.vz = 0;
    H.flights = H.flights.filter((f) => f.item !== it);
    H.flights.push({ item: it, toHand: true, from: from.clone(), fromQ: (fromQ ?? it.prop.mesh.quaternion).clone(), t: 0, dur: seconds, arc: 0.06 });
    it.prop.on = true;
  };
  // it leaves your hand for somewhere in the world; end() runs when it gets there
  H.send = (name, to, toQ = null, o = {}) => {
    const it = H.items[name]; if (!it) return o.end?.();
    H.flights = H.flights.filter((f) => f.item !== it);
    H.flights.push({ item: it, toHand: false, from: null, to: to.clone(), toQ: toQ ? toQ.clone() : null, t: 0, dur: o.seconds ?? 0.55, arc: o.arc ?? 0.3, spin: o.spin ?? 0, end: () => { it.k = 0; o.end?.(); } });
  };
  H.reset = () => { H.flights.length = 0; H.yaw = null; H.vel.set(0, 0, 0); for (const it of Object.values(H.items)) { it.k = 0; it.ax = it.az = it.vx = it.vz = 0; it.prop.on = false; } };
  // for tests and for anything that wants to know: is it in your hand, as far as the picture goes?
  H.holding = (name) => H.items[name].k > 0.5 && !H.flights.some((f) => f.item === H.items[name] && !f.toHand);
  return H;
}
