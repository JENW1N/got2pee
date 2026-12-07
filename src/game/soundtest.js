// Every sound, rendered with no speakers. Nobody has listened to these: this only proves that each
// voice makes a signal that is finite, not silent and not clipping, that placed sounds come from
// the side they are on, that the wall between room and corridor takes the top off, that the corridor
// rings and your heart does not, and that the layers the game turns up and down (he is stirring, the
// air around Anderson) rise and fall with the numbers they are given.
//
//   (await import("/src/game/soundtest.js")).run()
import { createSound, SOUNDS } from "./sound.js";

const SR = 44100;
const r3 = (x) => +x.toFixed(4);
function measure(buf) {
  const out = { peak: 0, rmsL: 0, rmsR: 0, finite: true, last: 0 };
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch); let sum = 0;
    for (let i = 0; i < d.length; i++) { const v = d[i]; if (!Number.isFinite(v)) out.finite = false; const a = Math.abs(v); if (a > out.peak) out.peak = a; if (a > 0.001) out.last = Math.max(out.last, i / SR); sum += v * v; }
    out[ch ? "rmsR" : "rmsL"] = Math.sqrt(sum / d.length);
  }
  return out;
}
// brightness: how much of the energy is above ~2 kHz (a one-pole split is enough to compare two renders)
function bright(buf) {
  const d = buf.getChannelData(0); let lo = 0, hi = 0, y = 0; const a = Math.exp(-2 * Math.PI * 2000 / SR);
  for (let i = 0; i < d.length; i++) { y = a * y + (1 - a) * d[i]; lo += y * y; hi += (d[i] - y) ** 2; }
  return hi / Math.max(lo + hi, 1e-12);
}

// how much edge a sound has: the energy of its second difference against its energy (a one-pole split cannot
// show a top being taken off: too much of the bottom leaks into its "high" half)
function edge(buf) {
  const d = buf.getChannelData(0); let a = 0, b = 0;
  for (let i = 2; i < d.length; i++) { const x = d[i] - 2 * d[i - 1] + d[i - 2]; a += x * x; b += d[i] * d[i]; }
  return a / Math.max(b, 1e-12);
}

// o.rec: wait for the recordings first, so it is the file that is measured and not the voice it replaces
async function render(name, o = {}) {
  const def = SOUNDS[name], seconds = o.seconds ?? (def.loop ? 2 : name === "flush" ? 6.5 : name === "door_open" ? 2.5 : name === "stir_wake" ? 5.5 : 1.6);
  const ac = new OfflineAudioContext(2, Math.floor(SR * seconds), SR);
  const s = createSound({ context: ac, volume: 1, files: !!o.rec, random: o.random });
  s.start();
  if (!s.context) throw new Error("no context");
  if (o.rec) await s.ready;
  if (def.loop) s.loops[name].g.gain.value = 1;
  else {
    s.update(0, { playing: false, fear: 0, wind: 0, camera: { x: 0, y: 1.5, z: 0 }, forward: { x: 0, y: 0, z: -1 }, inRoom: o.inRoom ?? def.zone !== "corridor", inside: !!o.inside });
    s.play(name, { pos: o.pos, gain: o.gain ?? 1 });
  }
  return ac.startRendering();
}

// Ten seconds of a bad night through the whole engine, stepped the way the game steps it: fear
// climbing, out of breath, his eyes on yours, the sword dragging, then the silence after the cut.
export async function night(seconds = 10, rec = false) {
  const ac = new OfflineAudioContext(2, Math.floor(SR * seconds), SR), s = createSound({ context: ac, volume: 0.8, files: rec });
  s.start();
  if (rec) await s.ready;
  const cam = { x: 0, y: 1.5, z: 0 }, state = { playing: true, fear: 0, wind: 0, camera: cam, forward: { x: 0, y: 0, z: -1 }, inRoom: false, hum: 1, contact: 0,
    scrape: null, humPos: { x: -3, y: 1.1, z: 1 }, farPos: () => ({ x: 0, y: 1.2, z: -10 }), noise: 0, stirPos: { x: 2, y: 0, z: -20 }, billOut: false, near: 0, nearPos: { x: -1, y: 1.5, z: -4 } };
  let errors = 0;
  const dt = 0.05;
  for (let t = dt; t < seconds; t += dt) {
    ac.suspend(t).then(() => {
      try {
        state.fear = Math.min(1, t / 6); state.wind = Math.min(1, t / 4); state.noise = Math.min(1, t / 5); state.billOut = t > 5.2; state.near = t > 2 && t < 6 ? (t - 2) / 4 : 0; state.contact = t > 3 && t < 6 ? 1 : 0;
        state.scrape = t > 2 && t < 5 ? { gain: 0.8, pos: { x: 1, y: 0, z: -3 + t * 0.4 } } : null; state.inRoom = t > 7;
        s.update(dt, state);
        if (Math.abs(t - 1) < dt / 2) s.play("bill_step", { pos: { x: 0, y: 0, z: -6 }, gain: 2.2 });
        if (Math.abs(t - 4) < dt / 2) { s.play("and_closer", { gain: 1.5 }); s.play("step_sneak"); }
        if (Math.abs(t - 5.5) < dt / 2) { s.play("bill_whoosh", { pos: { x: 0.3, y: 1.4, z: -1 }, gain: 2.4 }); s.play("bill_hit"); s.play("sting", { gain: 0.55, delay: 0.03 }); }
        if (Math.abs(t - 8) < dt / 2) s.silence(1.5);
      } catch (e) { errors++; }
      ac.resume();
    });
  }
  const buf = await ac.startRendering(), m = measure(buf);
  // how loud each second is
  const d = buf.getChannelData(0), loud = [];
  for (let k = 0; k < seconds; k++) { let p = 0; for (let i = k * SR; i < (k + 1) * SR; i++) p = Math.max(p, Math.abs(d[i])); loud.push(r3(p)); }
  let hush = 0; for (let i = Math.floor(8.3 * SR); i < Math.floor(9.4 * SR); i++) hush = Math.max(hush, Math.abs(d[i]));      // inside the silence
  return { pass: m.finite && errors === 0 && m.peak <= 1.0001 && hush < 0.01 && (s.asked.heart_lub ?? 0) > 5, errors, peak: r3(m.peak), silence: r3(hush), loudEachSecond: loud, asked: s.asked };
}

// rms of a stretch of a render, both ears
function level(buf, t0, t1) {
  let sum = 0, n = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = Math.floor(t0 * SR); i < Math.min(d.length, Math.floor(t1 * SR)); i++) { sum += d[i] * d[i]; n++; } }
  return Math.sqrt(sum / Math.max(n, 1));
}
// The engine stepped the way the game steps it for `seconds`, with each(t, state, sound) setting what it is told.
// Calm (no fear: the heart is silent), standing in the corridor.
async function drive(seconds, each, rec = false) {
  const ac = new OfflineAudioContext(2, Math.floor(SR * seconds), SR), s = createSound({ context: ac, volume: 0.8, random: () => 0.5, files: rec });
  s.start();
  if (rec) await s.ready;
  const cam = { x: 0, y: 1.5, z: 0 }, state = { playing: true, fear: 0, wind: 0, camera: cam, forward: { x: 0, y: 0, z: -1 }, inRoom: false, hum: 1, contact: 0, scrape: null,
    humPos: { x: -30, y: 1.1, z: 1 }, noise: 0, stirPos: { x: 0, y: 0, z: -20 }, billOut: false, near: 0, nearPos: { x: 0, y: 1.5, z: -5 } };
  let errors = 0; const dt = 0.1;          // (coarse: every step waits its turn behind the game's own frame)
  for (let t = dt; t < seconds; t += dt) ac.suspend(t).then(() => { try { each(t, state, s); s.update(dt, state); } catch (e) { errors++; } ac.resume(); });
  return { buf: await ac.startRendering(), s, errors };
}
// The noise line and Anderson's distance, as sound: each against the same ten seconds with nothing happening.
export async function layers(rec = false) {
  const ramp = (t) => (t < 5 ? t / 5 : t < 6 ? 1 : 0);
  const base = await drive(11, () => {}, rec);
  const stir = await drive(11, (t, st) => { st.noise = ramp(t); }, rec);
  const out = await drive(11, (t, st) => { st.noise = ramp(t); st.billOut = true; }, rec);
  const near = await drive(11, (t, st) => { st.near = ramp(t); }, rec);
  const puff = await drive(11, (t, st) => { st.wind = ramp(t); }, rec);
  const r = (x) => level(x.buf, 0.5, 1.4), hi = (x) => level(x.buf, 4.6, 6), after = (x) => level(x.buf, 9.5, 10.8), mid = (x) => level(x.buf, 2.4, 3.2);
  // Everything is measured against the same stretch of the night with nothing happening: you are breathing in
  // all of them (a recording, with silences in it), so "quiet" is not one number any more.
  const rel = (f, x) => r3(f(x.buf ? x : x) / Math.max(f(base), 1e-9));
  // his feet at 3 m, against him breathing at its loudest: the feet must stay on top. Every take of the step is measured
  // (which one plays is chance, and they are not equally loud: judged on one drawn at random, this check passed or failed by luck).
  const steps = [];
  for (let i = 0; i < 12; i++) { const c = (i + 0.5) / 12; steps.push(measure(await render("and_step", { pos: { x: 0, y: 0, z: -3 }, gain: 3.2, inRoom: false, rec, random: () => c })).peak); }
  steps.sort((a, b) => a - b);
  const step = steps[Math.floor(steps.length / 2)], stepLeast = steps[0];
  const res = {
    errors: base.errors + stir.errors + out.errors + near.errors + puff.errors,
    quiet: r3(r(base)),
    stir: { below03: rel(r, stir), at05: rel(mid, stir), full: rel(hi, stir), after4s: rel(after, stir), steps: stir.s.asked.stir_step ?? 0, wakes: stir.s.asked.stir_wake ?? 0 },
    billOut: { full: rel(hi, out), steps: out.s.asked.stir_step ?? 0, wakes: out.s.asked.stir_wake ?? 0 },
    near: { far: rel(r, near), half: rel(mid, near), close: rel(hi, near), closeAbs: r3(hi(near)), after4s: rel(after, near) },
    andStepAt3m: r3(step), andStepAt3mQuietestTake: r3(stepLeast),
    breath: { winded: rel(hi, puff), after4s: rel(after, puff) },
  };
  res.pass = res.errors === 0
    && res.stir.below03 < 1.15 && res.stir.at05 > 1.2 && res.stir.full > 1.8 && res.stir.full > res.stir.at05 && res.stir.after4s < 1.3
    && res.stir.steps >= 2 && res.stir.wakes === 1
    && res.billOut.full < 1.15 && res.billOut.steps === 0 && res.billOut.wakes === 0
    && res.near.far < 1.15 && res.near.half > 0.97 && res.near.close > 1.5 && res.near.close > res.near.half * 1.2 && res.near.after4s < 1.2
    && res.near.closeAbs < res.andStepAt3m * 0.5 && res.near.closeAbs < res.andStepAt3mQuietestTake * 0.6      // (a usual step is twice his breath; the quietest take is still well on top)
    && res.breath.winded > 1.5 && res.breath.after4s < 1.3;      // out of breath is heard; and it passes
  return res;
}

// Your breath gives way to what you are listening for (DUCK in sound.js). Out of breath, with the recordings: the same
// eight seconds twice, and in one of them something you hold your breath for is played, far too quietly to be heard
// itself. Only the breath can account for the difference: it must drop under the sound, and be back afterwards.
export async function duck() {
  const hard = (t, st) => { st.wind = 1; };
  const plain = await drive(8, hard, true);
  const held = await drive(8, (t, st, s) => { hard(t, st); if (Math.abs(t - 3) < 0.05) s.play("and_flee", { pos: { x: 0, y: 1.5, z: -4 }, gain: 0.002 }); }, true);
  const other = await drive(8, (t, st, s) => { hard(t, st); if (Math.abs(t - 3) < 0.05) s.play("knock", { pos: { x: 0, y: 1.5, z: -4 }, gain: 0.002 }); }, true);
  const rel = (x, a, b) => r3(level(x.buf, a, b) / Math.max(level(plain.buf, a, b), 1e-9));
  const res = { errors: plain.errors + held.errors + other.errors, before: rel(held, 1.5, 2.8), under: rel(held, 3.4, 5.2), after: rel(held, 7.0, 7.9), underSomethingElse: rel(other, 3.4, 5.2) };
  res.pass = res.errors === 0 && res.before > 0.9 && res.before < 1.1 && res.under < 0.6 && res.after > 0.8 && res.underSomethingElse > 0.9;
  return res;
}

export async function run() {
  const table = {}, problems = [];
  const probe = createSound({ context: new OfflineAudioContext(2, SR, SR), volume: 1 }); probe.start(); await probe.ready;      // which sounds have a recording
  for (const name of Object.keys(SOUNDS)) {
    try {
      const def = SOUNDS[name];
      const m = measure(await render(name, { pos: def.zone === "self" ? undefined : { x: 0, y: 1.5, z: -1.4 } }));
      const ok = m.finite && m.peak < 1.2 && (def.rec ? true : m.peak > 0.003);      // (rec: no voice of its own, only the recording)
      table[name] = { ok, peak: r3(m.peak), rms: r3(Math.max(m.rmsL, m.rmsR)), ends: r3(m.last), zone: def.zone, loop: !!def.loop };
      if (!ok) problems.push(name);
      // the recording that replaces it in the game, if there is one: it must be a signal too, and not a different loudness altogether
      if (probe.has(def.as ?? name)) {
        const q = measure(await render(name, { pos: def.zone === "self" ? undefined : { x: 0, y: 1.5, z: -1.4 }, rec: true }));
        const okRec = q.finite && q.peak > 0.003 && q.peak < 1.2 && (def.rec || (q.peak / m.peak < 4 && q.peak / m.peak > 0.2));
        Object.assign(table[name], { recPeak: r3(q.peak), recRms: r3(Math.max(q.rmsL, q.rmsR)), recEnds: r3(q.last), recOk: okRec });
        if (!okRec) problems.push(name + " (recording)");
      } else if (def.rec) problems.push(name + " (no recording)");
    } catch (e) { table[name] = { ok: false, error: String(e) }; problems.push(name); }
  }
  // placed: a step 3 m to your right is louder in the right ear; to your left, the left
  // (his feet, at ear height, and only the first sixth of a second: a low thump has no side to speak of, and after
  // that it is the corridor you hear, which is everywhere)
  const same = () => 0.5;      // (the voice has chance in it: both sides get the same step)
  const right = measure(await render("and_step", { pos: { x: 3, y: 1.5, z: 0 }, seconds: 0.15, inRoom: false, random: same })), left = measure(await render("and_step", { pos: { x: -3, y: 1.5, z: 0 }, seconds: 0.15, inRoom: false, random: same }));
  // (The corridor's echo is made of noise once a page, and in a sixth of a second one ear can get more of it than the other
  // by luck. So the two sides are judged against each other: how far the same step leans when it changes sides.)
  const lean = Math.sqrt((right.rmsR / Math.max(right.rmsL, 1e-9)) / Math.max(left.rmsR / Math.max(left.rmsL, 1e-9), 1e-9));
  const near = measure(await render("bill_step", { pos: { x: 0, y: 0, z: -2 } })), far = measure(await render("bill_step", { pos: { x: 0, y: 0, z: -12 } }));
  // the wall: his scurry in the corridor, heard from the corridor and from inside the room
  const open = await render("and_step", { pos: { x: 0, y: 0, z: -2 }, inRoom: false }), walled = await render("and_step", { pos: { x: 0, y: 0, z: -2 }, inRoom: true });
  const checks = {
    rightIsRight: lean > 1.15, leftIsLeft: lean > 1.15, lean: r3(lean), sides: [r3(right.rmsL), r3(right.rmsR), r3(left.rmsL), r3(left.rmsR)],
    nearLouderThanFar: r3(near.peak / Math.max(far.peak, 1e-9)),
    wallQuieter: r3(measure(walled).peak / Math.max(measure(open).peak, 1e-9)), wallDuller: [r3(bright(open)), r3(bright(walled))],
  };
  // the space: a step in the corridor leaves a tail; the same step heard in your room does not; your heart never does
  const tail = (b) => r3(level(b, 0.7, 1.5)), body = (b) => Math.max(level(b, 0, 0.3), 1e-9);
  const stepHall = await render("step_walk", { inRoom: false, seconds: 2.6 }), stepRoom = await render("step_walk", { inRoom: true, seconds: 2.6 });
  const hisStep = await render("and_step", { pos: { x: 0, y: 0, z: -4 }, gain: 3.2, inRoom: false, seconds: 2.6 });
  const heartHall = await render("heart_lub", { inRoom: false, seconds: 2.6 }), breathHall = await render("gasp", { inRoom: false, seconds: 2.6 });
  // the restroom: your own step rings off tile, and a far door has lost its top by the time it reaches you
  const stepTile = await render("step_walk", { inRoom: false, inside: true, seconds: 2.6 });
  const doorNear = await render("and_peek", { pos: { x: 0, y: 1.5, z: -2 }, inRoom: false, rec: true }), doorFar = await render("and_peek", { pos: { x: 0, y: 1.5, z: -18 }, inRoom: false, rec: true });      // (a breath: one recording, and it has a top to lose)
  checks.space = {
    ownStepCorridorTail: tail(stepHall), ownStepRoomTail: tail(stepRoom), hisStepTail: tail(hisStep), heartTail: tail(heartHall), breathTail: tail(breathHall),
    ownStepTailOverBody: r3(level(stepHall, 0.7, 1.5) / body(stepHall)), hisStepTailOverBody: r3(level(hisStep, 0.7, 1.5) / body(hisStep)),
    corridorRingsFor: r3(measure(hisStep).last),
    tileTail: r3(level(stepTile, 0.25, 0.7)), roomTailEarly: r3(level(stepRoom, 0.25, 0.7)), farDuller: [+edge(doorNear).toFixed(5), +edge(doorFar).toFixed(5)],
  };
  const sp = checks.space;
  sp.pass = sp.ownStepCorridorTail > 0.0002 && sp.ownStepRoomTail < sp.ownStepCorridorTail * 0.1 && sp.hisStepTail > 0.00005 && sp.heartTail < 0.00002 && sp.breathTail < 0.00002 && sp.corridorRingsFor > 0.5 && sp.tileTail > sp.roomTailEarly * 3 && sp.farDuller[1] < sp.farDuller[0] * 0.3;   // (his step itself is over in a tenth of a second)
  // the restroom's own sounds: your zip is a recording; the tap drips only while you are in there (with the dice held at a
  // half: the first drop after 1.8 s, then one every 6 s); and a drop has a side: put to your left, the left ear gets more of it
  const dry = await drive(14, () => {}), wet = await drive(22, (t, st) => { st.inside = true; });
  const dripLeft = measure(await render("drip", { pos: { x: -1.5, y: 1, z: 0.9 }, seconds: 0.6, rec: true, random: same, inside: true }));
  const dripRight = measure(await render("drip", { pos: { x: 1.5, y: 1, z: 0.9 }, seconds: 0.6, rec: true, random: same, inside: true }));
  const dripLean = Math.sqrt((dripLeft.rmsL / Math.max(dripLeft.rmsR, 1e-9)) / Math.max(dripRight.rmsL / Math.max(dripRight.rmsR, 1e-9), 1e-9));      // (judged as the step's sides are, above)
  checks.restroom = { dripsOutside: dry.s.asked.drip ?? 0, dripsIn22s: wet.s.asked.drip ?? 0, errors: dry.errors + wet.errors, zipRecorded: probe.has("zip"), dripRecorded: probe.has("drip"), dripSides: [r3(dripLeft.rmsL), r3(dripLeft.rmsR), r3(dripRight.rmsL), r3(dripRight.rmsR)], dripLean: r3(dripLean) };
  const rr = checks.restroom;
  rr.pass = rr.errors === 0 && rr.dripsOutside === 0 && rr.dripsIn22s >= 3 && rr.dripsIn22s <= 5 && rr.zipRecorded && rr.dripRecorded && dripLean > 1.15;
  // the lift: three recordings and no voice of their own; the doors are louder than the motor, and are heard from where they are
  const liftHum = measure(await render("lift_come", { pos: { x: 0, y: 1.2, z: -4 }, seconds: 3.5, rec: true, inRoom: false })), liftDoors = measure(await render("lift_open", { pos: { x: 0, y: 1.2, z: -4 }, seconds: 3, rec: true, inRoom: false }));
  const liftL = measure(await render("lift_open", { pos: { x: -3, y: 1.2, z: 0 }, seconds: 1.2, rec: true, inRoom: false })), liftR = measure(await render("lift_open", { pos: { x: 3, y: 1.2, z: 0 }, seconds: 1.2, rec: true, inRoom: false }));
  const liftLean = Math.sqrt((liftL.rmsL / Math.max(liftL.rmsR, 1e-9)) / Math.max(liftR.rmsL / Math.max(liftR.rmsR, 1e-9), 1e-9));
  checks.lift = { recorded: ["lift_come", "lift_open", "lift_close"].every((n) => probe.has(n)), motorPeak: r3(liftHum.peak), doorsPeak: r3(liftDoors.peak), lean: r3(liftLean) };
  checks.lift.pass = checks.lift.recorded && liftHum.peak > 0.003 && liftDoors.peak > liftHum.peak * 1.3 && liftLean > 1.15;
  checks.duck = await duck();
  checks.layers = await layers(); checks.layersRecorded = await layers(true);
  checks.night = await night(); checks.nightRecorded = await night(10, true);
  const pass = checks.space.pass && checks.restroom.pass && checks.lift.pass && checks.duck.pass && checks.layers.pass && checks.layersRecorded.pass && checks.night.pass && checks.nightRecorded.pass && !problems.length && checks.rightIsRight && checks.leftIsLeft && checks.nearLouderThanFar > 2 && checks.wallQuieter < 0.8 && checks.wallDuller[1] < checks.wallDuller[0];
  return { pass, problems, checks, table };
}
