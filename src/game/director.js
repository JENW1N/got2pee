// The night's director.
//
// The rules (src/game.js) only ever answer what you do. This file is the floor doing things of its own:
// a handful of authored moments, each tied to a place, each at most once a night, started when the
// night has room for one. None of them can hurt you, stop you, undo anything you have done, or tell you
// something false about the two who can (nothing here sounds like the sword; the only feet you hear are
// his, and only when he really is on his way back).
//
//   hallSlam      past the trash room, on your way down: a door slams somewhere behind you.
//   feetAhead     he has been gone a while and is nearly back: quick light feet cross the dark ahead.
//   monitorsOut   you come home from the far end and both monitors are dark. They come back.
//   treeBlink     the first step into the lift lobby: the tree's lights catch, twice.
//   treeOut       your hand closes on the roll: the tree goes out, and comes back a string at a time.
//   rollIn        he has just left your door: a toilet roll comes in through it, on its own.
//   knockBack     you have the slip and have walked away: three knocks, from inside the RA's door.
//   trashSettle   the bag has landed: a moment later the pile in there shifts.
//   battery       a quiet stretch: your phone comes up by itself to say it has two per cent.
//   pipesWalk     standing still in the corridor to let it go quiet: the heating ticks its way past you.
//   stallKnock    in the restroom, mid-way: someone tries the handle.
//   liftCome      you have the roll and are on your way out of the lobby: the lift arrives, opens on a dark car with
//                 nobody in it, and shuts again. (The doors are the capture's own: src/main.js `lift`.)
//
// How one gets started: a "moment" is asked for by the thing that happened (errands.js: the roll taken,
// the bag thrown). Everything else has a ready(s) window, and the director starts the first one that is
// open when: nothing else is playing, the last one ended long enough ago (D.cool), you are not already
// frightened, and the sword is not out. Which of them a night has is chosen when the night begins: the
// first night always the same nine; later nights the three it left out and a different handful of the rest.
// One of them does not wait for that room: a moment marked `chain` follows straight on from what set it up (the lift,
// from the roll), whatever the gap since the last one, though never over another, with the sword out, or on top of a fright.
//
// Lights: D.lights = { m1, m2, tree } multiplies the two monitors and the tree (src/main.js frame()).
// Tests and automation: fire(id) starts one by name (still once a night, still one at a time).
import * as THREE from "three";

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
export const EVENTS = ["hallSlam", "feetAhead", "monitorsOut", "treeBlink", "treeOut", "rollIn", "knockBack", "trashSettle", "battery", "pipesWalk", "stallKnock", "liftCome"];
// (the lift is on the first night: it is the lobby's own set piece, and the first night is the one everybody plays)
export const FIRST_NIGHT = ["treeBlink", "treeOut", "hallSlam", "monitorsOut", "knockBack", "feetAhead", "battery", "stallKnock", "liftCome"];
export const COOL = [18, 30];                 // seconds between one ending and the next being allowed to start
const QUIET_START = 14;                       // seconds at the top of a night before anything may happen
// the lift: seconds into it at which the doors start to open and to close (the recordings: 2.2 s to slide open, 3 s to the
// thud of them shut), when it is over, and how loud the motor and the doors are from the doorway
export const LIFT = { open: 3.4, shut: 9.0, over: 12.4, gain: [2.6, 2.2] };

export function createDirector(env) {
  const { G, T, P, camera, fromRoom, U, V, HALL_FLOOR, sound, extra, kick, think, body, errands, note } = env;
  const X = errands.X, AT = errands.at, props = errands.props, lift = env.lift ?? null;
  const D = { on: new Set(), order: [], done: {}, fired: [], cur: null, cool: 0, calm: 0, stillT: 0, far: false, level: 0, rollT: 0, lights: { m1: 1, m2: 1, tree: 1 } };
  const uOf = (p) => p.dot(U), vOf = (p) => p.dot(V);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const seeded = (seed) => { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
  let rnd = seeded(1);
  const crossed = (e, time) => e.t0 < time && e.t >= time;                   // this tick is the one in which the event passes `time`
  const tick = (gain = 1.2) => extra(sound.SOUNDS.switch ? "switch" : "ui_move", { gain });                    // a relay: the small click a light makes going
  const stepIdx = () => ["go", "board", "ra", "code", "tp", "pee", "bed"].indexOf(X.step);
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), ZV = new THREE.Vector3(0, 0, 1), XV = new THREE.Vector3(1, 0, 0);

  // one of the set pieces is about to have its turn (the handle while you pee; the tree as you take the roll):
  // the fillers (the phone, the pipes) keep out of its way
  const soon = (s) => X.step === "pee" || (X.step === "tp" && s.inLobby);

  // ------------------------------------------------------------ the moments
  // ready(s): its window is open. start(e, s). run(e, s, dt): once a tick while it plays; true = over.
  const EV = {
    hallSlam: {
      ready: (s) => s.hall && s.pv > P.trashRoom.v[1] + 1.2 && s.pv < P.restroom.v[0] - 0.3 && s.vv > 0.3 && !s.carrying,
      start(e, s) {
        sound.play("far_door", { pos: fromRoom(P.corridorU - 0.3, s.pv - 9.5, 1.2), gain: 3.4 });
        kick(0.2, "thud"); body.gesture("startle", { seconds: 1.2 });
        G.fear = Math.max(G.fear, 0.42); G.heart = Math.max(G.heart, 0.36);
      },
      run(e) { if (crossed(e, 0.7)) think("dSlam", 2); return e.t > 2.2; },
    },
    feetAhead: {
      // the same sum orderAnderson does when he comes back: there has to be an "ahead" for him to be in
      where: (s) => Math.min(Math.max(s.pv + T.andersonAhead, T.andersonBlockV), P.corridorEnd - 0.6),
      ready(s) { const A = G.and; return s.hall && A.state === "away" && A.met && A.back > 2.5 && A.back < 8 && this.where(s) - s.pv >= T.stareSight + 0.6; },
      start(e, s) { e.v = this.where(s); e.n = 0; },
      run(e) {
        // six quick steps, one side of the corridor to the other, where he is about to be standing
        while (e.n < 6 && e.t >= e.n * 0.15) { sound.play("and_step", { pos: fromRoom(4.12 + 0.18 * e.n, e.v + 0.1 * e.n, HALL_FLOOR), gain: 3.0 }); e.n++; }
        if (crossed(e, 1.1)) think("dFeet", 1);
        return e.t > 2.0;
      },
    },
    monitorsOut: {
      // on the threshold, heading in, after a trip at least as far as the lifts. He may be behind you (then it is his
      // eyes that come to your door in the dark, and the screens are back before the three seconds matter); he may not
      // already be at it.
      ready: (s) => D.far && !s.inRoom && s.pu < P.door.u + 0.45 && s.pv > P.door.v[0] - 0.2 && s.pv < P.door.v[1] + 0.2 && s.vu < -0.2 && G.and.state !== "door" && s.andDist > 3,
      start(e) { e.inT = null; D.lights.m1 = D.lights.m2 = 0.015; },
      run(e, s) {
        // dark until you are well inside (or have plainly decided not to be); then they catch, and hold
        if (e.inT === null) {
          D.lights.m1 = D.lights.m2 = 0.015;
          if (s.pu < 2.25 || e.t > 7) { e.inT = e.t; if (s.pu < 2.25) think("dMonitors", 1); }
          return false;
        }
        const k = e.t - e.inT - 1.0;                                            // a second of it, standing in the dark
        if (k < 0) return false;
        if (!e.clicked) { e.clicked = true; tick(1.5); }
        // reduce motion: they come up once, the big one first, instead of catching and failing four times in half a second
        if (T.calm) { const up = (x) => 0.015 + 0.985 * clamp(x, 0, 1) ** 2; D.lights.m1 = up(k / 0.55); D.lights.m2 = up((k - 0.15) / 0.55); return k > 0.7; }
        const seq = [[0, 0.5], [0.07, 0.06], [0.22, 0.75], [0.3, 0.2], [0.52, 1]];
        let v = 0.015; for (const [t, g] of seq) if (k >= t) v = g;
        D.lights.m1 = v; D.lights.m2 = k > 0.36 ? v : Math.min(v, 0.1);          // the second one is always the slow one
        return k > 0.7;
      },
      end() { D.lights.m1 = D.lights.m2 = 1; },
    },
    treeBlink: {
      ready: (s) => s.inLobby && s.treeDist > 2.4 && !X.hasRoll,
      start() {},
      run(e) {
        const k = e.t, dip = (k > 0.0 && k < 0.09) || (k > 0.21 && k < 0.33);
        if (crossed(e, 0.001) || (crossed(e, 0.21) && !T.calm)) tick(1.1);
        D.lights.tree = T.calm ? 1 - 0.7 * Math.sin(Math.PI * clamp(k / 0.6, 0, 1)) ** 2 : dip ? 0.1 : 1;      // (reduce motion: one slow dip, not two blinks)
        return k > 0.6;
      },
      end() { D.lights.tree = 1; },
    },
    treeOut: {
      moment: true,
      start() { D.lights.tree = 0; extra("chapter", { gain: 0.8 }); kick(0.16, "thud"); },
      run(e) {
        if (crossed(e, 0.55)) think("dTree", 2);
        // dark; then the strings come back one at a time
        const back = [1.55, 2.0, 2.45, 2.9, 3.35]; let n = 0;
        for (const t of back) { if (e.t >= t) n++; if (crossed(e, t)) tick(1.0 + 0.1 * n); }
        D.lights.tree = n / back.length;
        return e.t > 3.5;
      },
      end() { D.lights.tree = 1; },
    },
    rollIn: {
      // he has just let go of your door and run: you are standing in your room looking at where he was
      ready: (s) => s.inRoom && s.pu > 1.9 && G.and.state === "away" && G.and.met && G.and.back > T.andersonAway - 14 && G.and.back < T.andersonAway - 3 && X.step !== "pee" && X.step !== "bed" && X.night !== 1,
      start(e, s) {
        e.from = P.door.u + 0.55; e.to = clamp((s?.pu ?? 2.6) + 0.8, 2.3, 3.45); e.v = (P.door.v[0] + P.door.v[1]) / 2 + 0.02; e.len = e.from - e.to;
        extra("roll_floor", { gain: 1 }); if (!sound.SOUNDS.roll_floor) sound.play("paper", { gain: 1.1 });
      },
      run(e) {
        // it comes out of the corridor's dark at a walking pace and runs out of push
        const dur = 2.3, k = clamp(e.t / dur, 0, 1), d = e.len * (1 - (1 - k) ** 2.2), u = e.from - d;
        const floor = lerp(HALL_FLOOR, -0.05, clamp((P.door.u + 0.1 - u) / 0.5, 0, 1));
        _q.setFromUnitVectors(XV, V); _q2.setFromAxisAngle(V, (d - e.len) / 0.054);      // (it comes to rest the way it was built: its light side up)
        props.strayRoll.put(fromRoom(u, e.v + 0.05 * Math.sin(d * 2.1), floor + 0.054), _q2.multiply(_q));
        if (crossed(e, 1.0)) body.gesture("down");                              // it is on the floor: your eyes go to it
        if (crossed(e, 2.6)) think("dRoll", 1);
        return e.t > 3.4;
      },
    },
    knockBack: {
      ready: (s) => (X.step === "code" || X.step === "tp" || X.step === "home") && !errands.inside && flat(camera.position, AT.ra) > 4.5 && s.hall,
      start() { sound.play("knock", { pos: AT.ra, gain: 1.5 }); kick(0.1, "thud"); G.fear = Math.max(G.fear, 0.3); G.heart = Math.max(G.heart, 0.28); },
      run(e) { if (crossed(e, 0.95)) think("dKnock", 2); return e.t > 2.0; },
    },
    trashSettle: {
      moment: true,
      start() {},
      run(e) {
        if (crossed(e, 1.7)) { sound.play("pipe_knock", { pos: AT.trashIn, gain: 2.4 }); sound.play("bag_drop", { gain: 0.4 }); }
        if (crossed(e, 2.6)) think("dTrash", 1);
        return e.t > 3.4;
      },
    },
    battery: {
      ready: (s) => G.t > 140 && D.calm > 25 && !soon(s) && !errands.reading && !errands.inside && !errands.phoneUp && s.speed < 1.2,
      start() { X.battery = 2; errands.showPhone(4.5); },
      run(e) { if (crossed(e, 0.9)) think("dBattery", 0); return e.t > 4.5; },
    },
    pipesWalk: {
      ready: (s) => s.hall && D.stillT > 2.5 && D.calm > 12 && !soon(s) && s.pv > 8 && s.pv < 31,
      start(e, s) { e.v = s?.pv ?? vOf(camera.position); },
      run(e) {
        const wall = P.restroom.u - 0.1;
        if (crossed(e, 0.001)) sound.play("pipe_knock", { pos: fromRoom(wall, e.v + 9, 2.0), gain: 2.2 });
        if (crossed(e, 0.95)) sound.play("pipe_knock", { pos: fromRoom(wall, e.v + 1.5, 2.1), gain: 1.5 });
        if (crossed(e, 1.9)) sound.play("pipe_knock", { pos: fromRoom(wall, e.v - 7, 2.0), gain: 2.2 });
        if (crossed(e, 2.5)) think("dPipes", 0);
        return e.t > 3.6;
      },
    },
    stallKnock: {
      inside: true,
      ready: () => { const I = X.inside; return !!I && I.kind === "pee" && I.sub === "go" && I.prog > 4.2 && I.prog < 6.8; },
      start() { sound.play("locked", { gain: 1.15 }); X.gapDim = 1.3; kick(0.1, "thud"); errands.say(["occupied."], 2.6); },
      run(e) { return e.t > 2.2; },
    },
    // The lift. Its motor is heard first, winding down behind the doors; then they open, on a car with no light in it and
    // nobody in it; they stand open; they close. Nothing gets out and nothing is in there: it says nothing about anyone.
    liftCome: {
      chain: true,
      ready: (s) => !!lift && X.hasRoll && X.step === "pee" && !X.peed && D.rollT > 1.2 && D.rollT < 20 && (s.inLobby || s.pu > 5.6) && s.pu < 7.6 && flat(camera.position, lift.mouth()) < 8,      // (on your way out, not while you are still at the tree: see below)
      start() { extra("lift_come", { pos: lift?.mouth(), gain: LIFT.gain[0] }); },
      run(e) {
        if (crossed(e, LIFT.open)) {
          lift?.open(); extra("lift_open", { pos: lift?.mouth(), gain: LIFT.gain[1] });
          // Its doors are as loud as when you call it, and the one on the floor hears a bang: he wakes for this one
          // too. (He did not, and a first night taught that the lift does not wake him; the night you have to call it,
          // it does.) So it comes once you are most of the way out: a hiss behind you and a short walk, not a trap.
          if (lift) env.loud?.(lift.mouth());
          kick(0.12, "thud"); body.gesture("startle", { seconds: 1.0 });
          G.fear = Math.max(G.fear, 0.36); G.heart = Math.max(G.heart, 0.32);
        }
        if (crossed(e, LIFT.open + 2.3)) think("dLift", 1);
        if (crossed(e, LIFT.shut)) { lift?.close(); extra("lift_close", { pos: lift?.mouth(), gain: LIFT.gain[1] }); }
        return e.t > LIFT.over;
      },
      end() { lift?.close(true); },                                             // (a night that ends with them open finds them shut)
    },
  };

  // ------------------------------------------------------------ a night
  // level 0 = the first night (always the same eight); after that, the three it left out and four of the others
  function pick(level, seed) {
    if (level <= 0) return FIRST_NIGHT.slice();
    const r = seeded(seed * 7919 + level * 104729), rest = FIRST_NIGHT.slice();
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    return EVENTS.filter((id) => !FIRST_NIGHT.includes(id)).concat(rest.slice(0, 4));
  }
  function reset(level = 0, seed = 1) {
    stop();
    D.level = level; rnd = seeded(seed * 31 + level * 17 + 5);
    const on = pick(level, seed); D.on = new Set(on);
    // which of two open windows goes first is the night's own business
    D.order = on.slice(); for (let i = D.order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [D.order[i], D.order[j]] = [D.order[j], D.order[i]]; }
    D.done = {}; D.fired = []; D.cool = QUIET_START; D.calm = 0; D.stillT = 0; D.far = false; D.rollT = 0;
    lift?.close(true);
    X.battery = 3; props.strayRoll?.hide();
  }
  // everything back as it was, at once (a night ended in the middle of one)
  function stop() {
    if (D.cur) EV[D.cur.id].end?.(D.cur);
    D.cur = null; D.lights.m1 = D.lights.m2 = D.lights.tree = 1;
  }
  function begin(id, s, forced = false) {
    const ev = EV[id];
    if (!ev || D.done[id] || D.cur) return false;                             // once a night; one at a time
    D.done[id] = true; D.fired.push(id); D.cur = { id, t: 0, t0: -1e-6, forced };
    note("director: " + id);
    ev.start.call(ev, D.cur, s);
    return true;
  }
  const sense = () => {
    const cam = camera.position, pu = uOf(cam), pv = vOf(cam), vel = env.velocity;
    const A = G.and, an = env.anderson?.(), b = G.bill;
    const inRoom = pu < P.roomEdge, inLobby = pu > P.corridorU + 0.6;
    return {
      pu, pv, vu: vel.dot(U), vv: vel.dot(V), speed: vel.length(), inRoom, inLobby, hall: !inRoom && !inLobby && pu > P.door.u + 0.2,
      carrying: errands.carrying, billAway: b.state === "away",
      andDist: an && !an.hidden && A.state !== "away" ? flat(an.anim.root.pos, cam) : Infinity,
      treeDist: env.tree ? Math.hypot(pu - env.tree[0], pv - env.tree[1]) : 9,
    };
  };
  // once a tick of a night being played
  function update(dt) {
    const s = sense();
    if (s.pv > 16 && !s.inRoom) D.far = true;                                 // you have been as far as the lifts
    D.stillT = s.speed < 0.1 && !errands.inside ? D.stillT + dt : 0;
    D.rollT = X.hasRoll && X.step === "pee" ? D.rollT + dt : 0;              // seconds since your hand closed on the roll
    // calm: seconds since anything was after you, or anything of ours happened
    const threat = !s.billAway || s.andDist < T.creepSight || G.heart > 0.45;
    D.calm = threat || D.cur ? 0 : D.calm + dt;
    if (X.battery === 2 && G.t > 400) X.battery = 1;                          // (it keeps going down; it never quite dies)
    const c = D.cur;
    if (c) {
      c.t0 = c.t; c.t += dt;
      const ev = EV[c.id];
      if (ev.run.call(ev, c, s, dt)) { ev.end?.(c); D.cur = null; D.cool = ev.chain ? Math.max(0, D.cool - c.t) : lerp(COOL[0], COOL[1], rnd());      // (a chained one leaves the gap as it found it, less its own length: the handle in the restroom still gets its turn)
        D.far = c.id === "monitorsOut" ? false : D.far; note("director: " + c.id + " over"); }
      return;
    }
    D.cool = Math.max(0, D.cool - dt);
    if (!s.billAway || G.heart > 0.5) return;                                 // not with the sword out; not when you are already afraid
    // what follows straight on from something you did does not wait out the gap between the others
    for (const id of D.order) { const ev = EV[id]; if (ev.chain && !D.done[id] && !!ev.inside === !!errands.inside && ev.ready.call(ev, s)) { begin(id, s); return; } }
    if (D.cool > 0) return;                                                   // not yet
    for (const id of D.order) {
      const ev = EV[id];
      if (ev.moment || D.done[id]) continue;
      if (!!ev.inside !== !!errands.inside) continue;
      if (ev.ready.call(ev, s)) { begin(id, s); break; }
    }
  }
  // asked for by the thing that happened (the roll taken, the bag thrown): starts now, if tonight has it and nothing else is playing
  function moment(id) { return D.on.has(id) && G.bill.state === "away" ? begin(id, sense()) : false; }
  // by name, for tests and for looking at one: still once a night, still one at a time
  function fire(id) { return begin(id, sense(), true); }

  return { D, EV, EVENTS, FIRST_NIGHT, COOL, LIFT, reset, stop, update, moment, fire, pick, get lights() { return D.lights; }, get playing() { return D.cur ? D.cur.id : null; } };
}
