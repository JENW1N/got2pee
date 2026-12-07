// Sound.
//
// Every sound has a name, a synthesised voice that needs no file, and (optionally) a recording that
// replaces the voice once one is listed in SFX_FILES. Nothing is fetched unless it is listed there,
// so a missing recording is never an error: the voice plays instead.
//
// Where a sound comes from matters more than what it is, in the dark. Sounds in the world are placed
// (HRTF panner, inverse distance) and belong to a zone, "room" or "corridor"; whichever zone you are
// not standing in is heard through the wall (low-passed, quieter). Your own body (heart, breath,
// feet) is not placed.
//
// The place has a sound of its own: two reverbs, made here (no files). The corridor is long, hard and
// dark (about two seconds); your room is short and soft. Anything in the world rings in the space it is
// in, and further away it is more echo than sound. Your own feet, the bag, a handle ring in whichever
// one you are standing in. Your heart and your breath do not: they are in your head. The restroom is a
// third space (update's `inside`): small and tiled, with the corridor dull behind its door.
//
// Distance takes the top off as well as the level (air, and a long corridor): a door slammed twenty
// metres away is a thud, not a crack.
//
// Nothing exists until start() is called from a click (browsers require it), and all of it is
// optional: the game runs the same with no audio. createSound({ context }) takes an
// OfflineAudioContext, which is how src/game/soundtest.js checks every voice without speakers.

// name -> "/sfx/<file>" or [several variants, one picked at random]. Files live in public/sfx/ and the
// list is written by tools/sfx_build.py (the user approved the downloads on 2026-11-18).
import FILES from "./sfx_files.js";
import { asset } from "../asset.js";
export const SFX_FILES = FILES;

// What each sound is for (the manifest). zone: self = in your head, not placed. loop = runs all night
// and is only turned up and down. ring: a sound of your own that the space answers (0..1 how much).
// amb: part of the place itself (no echo of its own). as: plays another sound's voice and recordings.
// cap: what a caption says when it is heard (only sounds that tell you something have one). capAt: how loud it has to be
// played before the caption is worth a line (your heart is always going a little: it is said when it pounds).
export const SOUNDS = {
  heart_lub:      { cap: "your heart, pounding", capAt: 0.35, zone: "self", what: "heartbeat, first thump (rate and loudness follow fear)" },
  heart_dub:      { zone: "self", what: "heartbeat, second thump" },
  step_walk:      { zone: "self", ring: 1, what: "your footstep, walking (in time with the head bob)" },
  step_run:       { zone: "self", ring: 1, what: "your footstep, running" },
  step_sneak:     { zone: "self", ring: 0.6, what: "your footstep, creeping: toe first, almost nothing" },
  // your breath: three recordings of someone breathing, running all night, faded between (update's wind / fear)
  breath_calm:    { zone: "self", loop: true, what: "you, breathing through your nose: barely there" },
  breath_run:     { zone: "self", loop: true, what: "you, out of breath after running" },
  breath_fear:    { zone: "self", loop: true, what: "you, afraid: quick and shallow" },
  // rec: there is no synthesised voice for it, only the recording (silent without the file)
  cloth:          { zone: "self", rec: true, what: "your clothes moving: one handful with every step (the engine adds it to step_*)" },
  blanket:        { zone: "self", rec: true, ring: 0.2, what: "the blanket: getting up off the couch, lying back down" },
  pickup:         { zone: "self", rec: true, ring: 0.2, what: "a hand closing on something" },
  yawn:           { zone: "self", rec: true, what: "waking up at 4:07" },
  exhale:         { zone: "self", rec: true, what: "one long breath out: the three seconds at your door are over" },
  sight:          { zone: "self", as: "chapter", ring: 0.8, what: "the first time you see his eyes down the hall: one low hit, and the hall answers" },
  roll:           { zone: "self", rec: true, ring: 0.3, what: "the toilet roll coming off the tree" },
  gasp:           { zone: "self", what: "a sharp breath in: he has heard you, his blade goes up, his head comes round your door" },
  bill_step:      { cap: "heavy footsteps", zone: "corridor", what: "Bill's foot coming down, at his foot" },
  bill_scrape:    { cap: "a blade dragging on the floor", zone: "corridor", loop: true, what: "his sword tip dragging on the floor, at the tip" },
  bill_whoosh:    { cap: "a blade through the air", zone: "corridor", what: "the cut, at the blade" },
  bill_thud:      { cap: "the blade hits the floor", zone: "corridor", what: "a missed cut spending itself" },
  bill_hit:       { zone: "self", what: "the blade landing on you" },
  and_step:       { cap: "quick footsteps", zone: "corridor", what: "Anderson's quick light feet, at his foot" },
  and_tone:       { cap: "a high tone, held", zone: "self", loop: true, what: "a held high pressure while your eyes meet his" },
  and_near:       { cap: "breathing, close", zone: "corridor", loop: true, what: "him breathing, slowly, through his nose: only there when he is close (update's near / nearPos)" },
  and_closer:     { cap: "something slams", zone: "self", ring: 0.9, what: "you look back and he is nearer than he was: something heavy slams, somewhere (gain 0.3..1.5 = how much nearer)" },
  and_peek:       { cap: "a breath at the door", zone: "corridor", what: "his head fully round your door" },
  and_flee:       { cap: "footsteps, running away", zone: "corridor", what: "he lets go and runs" },
  // Ethan (recordings only; registered 2026-11-22, not yet played by any rule). The caption line adds where and how far by itself.
  eth_step:       { cap: "pattering on the floor", capAt: 0.9, zone: "corridor", rec: true, what: "one of Ethan's hands or feet coming down on the hard floor, at that hand or foot: light, dry, many to the second when he moves (five takes; under gain 0.15, a limb only settling, it is not worth a caption)" },
  eth_spit:       { cap: "a sharp hiss", zone: "corridor", rec: true, what: "the short hard hiss between his teeth as he springs, at his mouth (two takes: one of a person's four sharp calls each, a third of a second)" },
  eth_hiss:       { cap: "a hiss", zone: "corridor", rec: true, what: "his hiss, at his mouth: one long rasping hiss, a second and three quarters (three takes: a barn owl's territorial hiss)" },
  room_hum:       { zone: "room", loop: true, amb: true, what: "computer fans and monitor hum, at the desk" },
  corridor_drone: { zone: "corridor", loop: true, amb: true, what: "the low empty-building drone of the corridor" },
  pipe_knock:     { cap: "ticking in the walls", zone: "corridor", what: "hot metal ticking in the walls somewhere down the hall (rare, random)" },
  far_door:       { cap: "a door slams, far off", zone: "corridor", what: "a door closing a long way off (rare, random)" },
  sting:          { zone: "self", what: "the hit when he gets you" },
  // the noise line, heard (update's noise / stirPos / billOut): how close you are to calling Bill
  stir_scrape:    { cap: "metal shifting, far off", zone: "corridor", loop: true, what: "his sword shifting on the floor, far off: starts when the noise line is a third full" },
  stir_swell:     { zone: "corridor", loop: true, what: "a low pressure from where he would come out, growing with the noise line" },
  stir_wake:      { cap: "metal groans, far off", zone: "corridor", what: "one slow dark swell from the far end: the noise line has passed half" },
  stir_step:      { cap: "heavy footsteps, far off", zone: "corridor", as: "bill_step", what: "his feet, far off, slow, quickening: the noise line is nearly full" },
  door_open:      { cap: "a door creaks open", zone: "self", ring: 0.8, what: "the restroom door, at the end" },
  flush:          { cap: "the flush", zone: "self", ring: 0.9, what: "the flush: the loudest thing you do all night" },
  // the errands (src/game/errands.js)
  rustle:         { zone: "self", ring: 0.7, what: "the trash bag, at every step you take with it" },
  bag_drop:       { zone: "self", ring: 1, what: "the bag hitting the floor (dropped, or thrown in the trash room)" },
  knock:          { cap: "knocking", zone: "corridor", what: "three raps on the RA's door" },
  paper:          { zone: "self", what: "paper: a note read, a slip picked up, a roll taken" },
  locked:         { cap: "a locked handle", zone: "self", ring: 0.8, what: "the restroom handle, locked" },
  door_close:     { cap: "a door shuts", zone: "self", ring: 0.8, what: "the restroom door shutting behind you" },
  ui_move:        { zone: "self", what: "the menu: the selection moves" },
  ui_pick:        { zone: "self", what: "the menu: something chosen" },
  phone:          { zone: "self", what: "your phone coming out of your pocket (Tab)" },
  shoulder:       { zone: "self", rec: true, ring: 0.5, what: "your shoulder into Bill as you force past him while he is spent" },
  switch:         { zone: "self", rec: true, ring: 0.3, what: "a light going off or on: the tree, the monitors" },
  chapter:        { zone: "self", ring: 0.5, what: "the night moves on: one quiet low hit under a chapter mark" },
  pee:            { zone: "self", loop: true, ring: 0.5, what: "what you came for" },
  tap:            { zone: "self", loop: true, ring: 0.5, what: "the tap, if you wash your hands" },
  zip:            { zone: "self", rec: true, ring: 0.5, what: "your zip: down before, up after" },
  // placed: it is in the room with you, not in your head, but in no zone either (update's `inside` puts it in the tiled room)
  drip:           { zone: "self", rec: true, placed: true, ring: 1, what: "a tap that does not quite shut: one drop every few seconds while you are in the restroom (the engine does it: update's inside)" },
  // the lift by the tree, on its own (src/game/director.js liftCome): heard from its doorway
  lift_come:      { cap: "a lift, arriving", zone: "corridor", rec: true, what: "the lift's motor winding down behind its doors as the car arrives: nobody called it" },
  lift_open:      { cap: "lift doors open", zone: "corridor", rec: true, what: "its doors sliding open" },
  lift_close:     { cap: "lift doors close", zone: "corridor", rec: true, what: "its doors sliding shut, and the thud of them meeting" },
};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sm = (x, a, b) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
// what distance leaves of the top of a sound (Hz of a low-pass): all of it up close, a thud at twenty metres
export const airHz = (d) => clamp(18000 * Math.exp(-Math.max(0, d - 1.5) / 6), 1600, 18000);
// the restroom's tap: the first drop this long after the door shuts behind you, then one every gap[0]..gap[1] seconds,
// from a point `at` metres to your left / up / behind you as you stood when you came in (it stays there as you turn)
const DRIP = { first: 1.8, gap: [3, 9], at: [1.5, -0.5, 0.9], gain: [3.6, 6] };      // (the drops are quiet recordings: at 1.8-3 they stood 6 dB over the room's own bed in a played night, and were not heard)
const STEP_CLOTH = { step_walk: 0.9, step_run: 1.6, step_sneak: 0.5 };      // how much your clothes move with each kind of step
const IMPULSES = {};                                    // the two rooms' impulse responses, made once a page
const DECODED = {};                                     // url -> the decoded recording (a promise), shared by every engine on the page

export function createSound(opts = {}) {
  let ac = null, muted = false, noise = null, silentUntil = 0, inRoomNow = true;
  // The sounds you hold your breath for. Played nights showed your own breathing covering exactly the things you
  // listen hardest for: after you have stared him down, the feet that tell you he has gone; under the blade, the blade.
  // [how far your breath drops (a gain), for how many seconds] from the moment the sound starts; it comes back by itself.
  const DUCK = { and_flee: [0.3, 2.4], bill_whoosh: [0.3, 1.5], bill_thud: [0.3, 1.3], lift_open: [0.5, 2.6], lift_come: [0.6, 3.0], far_door: [0.5, 1.5], eth_hiss: [0.35, 2.0] };
  const trims = {}, TAKE_SPREAD = 2;      // per-take gains (see load): takes of one sound stay within this many dB of each other
  const N = {}, loops = {}, buffers = {}, loads = [];
  const asked = {};                                    // how often each sound was asked for (counted with or without audio)
  // cues: everything that is heard, told to whoever asked (captions, a controller's rumble). They are sent
  // whether or not there is any audio, so captions work with the sound off.
  const hearers = [], heardLoop = {}, loopAt = {};
  let volume = opts.volume ?? 0.8;
  function cue(name, o) { if (!hearers.length) return; const def = SOUNDS[name]; const c = { name, cap: def?.cap && (o.loop || (o.gain ?? 1) >= (def.capAt ?? 0)) ? def.cap : null, zone: def?.zone ?? "self", pos: o.pos ?? null, gain: o.gain ?? 1, loop: !!o.loop, on: o.on ?? true }; for (const f of hearers) { try { f(c); } catch { /* a listener's problem */ } } }
  const st = { beat: 0, breath: 1.2, breathIn: true, next: 40, wind: 0, stir: 0, stirStep: 0.5, woke: false, near: 0, drip: DRIP.first, dripAt: null };
  const ear = { x: 0, y: 1.5, z: 0 };                   // where you were listening from, last frame
  const _p1 = { x: 0, y: 0, z: 0 }, _p2 = { x: 0, y: 0, z: 0 }, _p3 = { x: 0, y: 0, z: 0 };
  // a point d metres from your ears in the direction of pos: for layers whose loudness is the game's to
  // say, not the distance's (where it comes from still matters)
  function toward(pos, d, out) {
    if (!pos) { out.x = ear.x; out.y = ear.y; out.z = ear.z - d; return out; }
    const dx = pos.x - ear.x, dz = pos.z - ear.z, len = Math.hypot(dx, dz) || 1;
    out.x = ear.x + dx / len * d; out.y = pos.y ?? ear.y; out.z = ear.z + dz / len * d; return out;
  }
  const rnd = opts.random ?? Math.random;

  // ------------------------------------------------------------ building blocks
  const gainAt = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; };
  // attack then exponential decay
  function shaped(t, peak, attack, dur, to) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(to); return g;
  }
  // a tone falling (or rising) from f0 to f1
  function tone(c, f0, f1, dur, peak, o = {}) {
    const t = c.t + (o.at ?? 0), osc = ac.createOscillator();
    osc.type = o.type ?? "sine"; osc.frequency.setValueAtTime(f0, t); osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    let to = c.out;
    if (o.band) { const f = ac.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = o.band; f.Q.value = o.q ?? 4; f.connect(to); to = f; }
    osc.connect(shaped(t, peak, o.attack ?? 0.008, dur, to)); osc.start(t); osc.stop(t + dur + 0.03);
    return (o.at ?? 0) + dur;
  }
  function noiseSource(t, dur) {
    const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; s.start(t, rnd() * 1.5); if (dur) s.stop(t + dur + 0.05); return s;
  }
  // filtered noise, optionally sweeping the filter from f to f1
  function hiss(c, f, dur, peak, o = {}) {
    const t = c.t + (o.at ?? 0), s = noiseSource(t, dur), fl = ac.createBiquadFilter();
    fl.type = o.type ?? "bandpass"; fl.Q.value = o.q ?? 0.9; fl.frequency.setValueAtTime(f, t);
    if (o.f1) fl.frequency.exponentialRampToValueAtTime(o.f1, t + (o.sweep ?? dur));
    if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    s.connect(fl); fl.connect(shaped(t, peak, o.attack ?? 0.004, dur, c.out));
    return (o.at ?? 0) + dur;
  }

  // ------------------------------------------------------------ the voices (no files)
  const VOICE = {
    // the heartbeat the user liked: left exactly as it was
    heart_lub: (c) => tone(c, 62, 38, 0.16, 1),
    heart_dub: (c) => tone(c, 54, 34, 0.13, 0.7),
    // socks on vinyl: a soft low pad and a little scuff
    step_walk: (c) => { tone(c, 92 + 14 * rnd(), 52, 0.07, 0.26); return hiss(c, 800 + 500 * rnd(), 0.06, 0.05, { q: 0.7 }); },
    step_run: (c) => { tone(c, 112 + 16 * rnd(), 48, 0.09, 0.5); hiss(c, 260, 0.08, 0.2, { type: "lowpass" }); return hiss(c, 1100 + 600 * rnd(), 0.08, 0.13, { q: 0.7 }); },
    step_sneak: (c) => { tone(c, 78 + 10 * rnd(), 46, 0.06, 0.1); return hiss(c, 600 + 300 * rnd(), 0.05, 0.02, { q: 0.7 }); },
    gasp: (c) => hiss(c, 1500, 0.34, 0.7, { f1: 2900, attack: 0.05, q: 1.6 }),
    ui_move: (c) => tone(c, 1400, 900, 0.03, 0.08, { type: "triangle" }),
    ui_pick: (c) => { tone(c, 260, 140, 0.06, 0.14); return hiss(c, 1800, 0.03, 0.05, { q: 1.2 }); },
    phone: (c) => hiss(c, 3200, 0.25, 0.08, { q: 0.6, attack: 0.06 }),
    chapter: (c) => tone(c, 70, 38, 0.5, 0.2),
    // a very big man's foot: the floor takes it
    bill_step: (c) => { tone(c, 70, 30, 0.28, 0.8); hiss(c, 190, 0.14, 0.4, { type: "lowpass" }); return hiss(c, 900, 0.05, 0.06, { at: 0.012 }); },
    bill_whoosh: (c) => { hiss(c, 380, 0.34, 0.75, { f1: 2600, sweep: 0.12, f2: 420, attack: 0.05, q: 1.3 }); return hiss(c, 5200, 0.16, 0.12, { at: 0.04, attack: 0.03, q: 2.5 }); },
    bill_thud: (c) => { tone(c, 82, 28, 0.36, 0.8); hiss(c, 280, 0.16, 0.4, { type: "lowpass" }); return tone(c, 2100, 1900, 0.22, 0.05, { at: 0.01, type: "triangle" }); },
    bill_hit: (c) => { hiss(c, 700, 0.13, 1.0, { q: 0.8 }); hiss(c, 3400, 0.05, 0.35, { type: "highpass" }); return tone(c, 125, 28, 0.42, 1.0); },
    and_step: (c) => { tone(c, 190, 120, 0.03, 0.07); return hiss(c, 1500 + 500 * rnd(), 0.045, 0.2); },
    and_peek: (c) => { hiss(c, 2600, 0.22, 0.3, { type: "highpass", attack: 0.012 }); tone(c, 742, 698, 0.7, 0.13, { attack: 0.02 }); return tone(c, 1109, 1046, 0.5, 0.06, { attack: 0.02 }); },
    // a hit with no room in it: low, and two notes a semitone apart that do not get time to ring
    and_closer: (c) => { tone(c, 98, 36, 0.24, 0.5); tone(c, 1245, 1228, 0.16, 0.06, { attack: 0.004 }); tone(c, 1318, 1300, 0.14, 0.05, { attack: 0.004 }); return hiss(c, 2200, 0.05, 0.14, { q: 1.2 }); },
    stir_wake: (c) => { hiss(c, 150, 2.8, 0.5, { type: "lowpass", attack: 1.1 }); return tone(c, 47, 39, 2.6, 0.45, { attack: 1.0 }); },
    and_flee: (c) => { tone(c, 48, 30, 0.7, 0.3); return hiss(c, 2400, 0.3, 0.06, { f1: 600, attack: 0.02 }); },
    pipe_knock: (c) => { let d = 0; for (const [at, g] of [[0, 1], [0.21 + 0.05 * rnd(), 0.7], [0.5 + 0.1 * rnd(), 0.45]]) d = tone(c, 410 + 20 * rnd(), 372, 0.13, 0.5 * g, { at, type: "triangle", band: 430, q: 5 }); return d; },
    far_door: (c) => { hiss(c, 240, 0.4, 0.5, { type: "lowpass", attack: 0.01 }); return tone(c, 58, 34, 0.55, 0.5); },
    sting: (c) => { hiss(c, 900, 0.5, 0.5); return tone(c, 110, 24, 0.9, 0.9); },
    door_open: (c) => { hiss(c, 2400, 0.03, 0.3, { type: "highpass" }); tone(c, 170, 330, 0.85, 0.11, { at: 0.08, type: "sawtooth", band: 900, q: 7, attack: 0.15 }); return hiss(c, 220, 0.3, 0.3, { at: 1.15, type: "lowpass" }); },
    flush: (c) => { hiss(c, 2600, 3.4, 0.45, { f1: 900, sweep: 1.6, f2: 320, attack: 0.3, type: "lowpass", q: 0.7 }); hiss(c, 520, 2.6, 0.2, { at: 0.5, f1: 180, attack: 0.5, q: 3 }); return hiss(c, 3800, 2.2, 0.05, { at: 3.0, attack: 0.6, q: 0.8 }); },
    rustle: (c) => { hiss(c, 4200 + 1500 * rnd(), 0.09, 0.2, { q: 0.5 }); return hiss(c, 2400, 0.16, 0.12, { at: 0.05 + 0.04 * rnd(), q: 0.6, attack: 0.03 }); },
    bag_drop: (c) => { tone(c, 95, 44, 0.16, 0.6); hiss(c, 3000, 0.22, 0.28, { q: 0.5, attack: 0.01 }); return hiss(c, 500, 0.2, 0.3, { type: "lowpass" }); },
    knock: (c) => { for (const at of [0, 0.19, 0.38]) { tone(c, 190, 120, 0.07, 0.75, { at }); hiss(c, 900, 0.03, 0.2, { at, q: 1.5 }); } return 0.5; },
    paper: (c) => { hiss(c, 5200, 0.07, 0.12, { q: 0.6 }); return hiss(c, 3600, 0.1, 0.08, { at: 0.09, q: 0.6, attack: 0.02 }); },
    locked: (c) => { for (const at of [0, 0.13]) { tone(c, 1500, 700, 0.03, 0.25, { at, type: "square", band: 1900, q: 3 }); tone(c, 240, 130, 0.05, 0.35, { at: at + 0.02 }); } return 0.3; },
    door_close: (c) => { tone(c, 120, 55, 0.14, 0.6); return hiss(c, 700, 0.12, 0.25, { type: "lowpass" }); },
  };
  // loops: built once, left running at zero until something turns them up
  // (a stand-in breath for when the recordings are missing: air through a band, coming and going)
  const breathLoop = (hz, f, g) => (out) => {
    const s = noiseSource(ac.currentTime), b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = f; b.Q.value = 1;
    const a = gainAt(g, out), l = ac.createOscillator(), d = ac.createGain(); l.frequency.value = hz; d.gain.value = g * 0.9; l.connect(d); d.connect(a.gain); l.start();
    s.connect(b); b.connect(a);
  };
  const LOOP = {
    breath_calm: breathLoop(0.22, 1100, 0.07), breath_run: breathLoop(1.1, 1400, 0.16), breath_fear: breathLoop(1.4, 1500, 0.22),
    bill_scrape(out) { const s = noiseSource(ac.currentTime); for (const [f, q, g] of [[3100, 7, 1], [5300, 9, 0.6], [1400, 3, 0.25]]) { const b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(gainAt(g * 0.5, out)); } },
    // the same sword, a long way down the corridor: the top of it gone
    stir_scrape(out) { const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1500; lp.connect(out); const s = noiseSource(ac.currentTime); for (const [f, q, g] of [[1100, 5, 1], [1900, 7, 0.5], [620, 3, 0.4]]) { const b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(gainAt(g * 0.6, lp)); } },
    // a pressure more than a sound: two low tones beating slowly, and air moving under them
    stir_swell(out) {
      const body = gainAt(0.6, out), lfo = ac.createOscillator(), depth = ac.createGain(); lfo.frequency.value = 0.21; depth.gain.value = 0.3; lfo.connect(depth); depth.connect(body.gain); lfo.start();
      for (const [f, g] of [[51.9, 0.3], [55.4, 0.26], [103.8, 0.2], [110.9, 0.13]]) { const o = ac.createOscillator(); o.type = "sine"; o.frequency.value = f; o.connect(gainAt(g, body)); o.start(); }
      const s = noiseSource(ac.currentTime), b = ac.createBiquadFilter(); b.type = "lowpass"; b.frequency.value = 260; s.connect(b); b.connect(gainAt(0.4, body));
    },
    // the air around Anderson. It will not hold still: a low band of noise whose pitch wanders, two tones
    // a few cycles apart, a thin shiver on top. Nothing in it has an edge, so his feet stay on top of it.
    and_near(out) {
      const t = ac.currentTime, lfo = (hz, amount, param) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = hz; g.gain.value = amount; o.connect(g); g.connect(param); o.start(t); };
      const s1 = noiseSource(t), b1 = ac.createBiquadFilter(); b1.type = "bandpass"; b1.frequency.value = 250; b1.Q.value = 2.4; lfo(0.37, 85, b1.frequency); lfo(0.23, 55, b1.frequency);
      const g1 = gainAt(0.55, out); lfo(0.13, 0.2, g1.gain); s1.connect(b1); b1.connect(g1);
      for (const [f, g] of [[87.3, 0.14], [92.6, 0.11], [174.9, 0.03]]) { const o = ac.createOscillator(); o.type = "sine"; o.frequency.value = f; o.connect(gainAt(g, out)); o.start(t); }
      const s2 = noiseSource(t), b2 = ac.createBiquadFilter(); b2.type = "bandpass"; b2.frequency.value = 6100; b2.Q.value = 3; const g2 = gainAt(0.035, out); lfo(6.3, 0.03, g2.gain); lfo(0.41, 900, b2.frequency); s2.connect(b2); b2.connect(g2);
    },
    and_tone(out) {
      // two tones a few cycles apart, so the pressure beats
      for (const [f, g] of [[2960, 0.05], [3011, 0.04], [5920, 0.012]]) { const o = ac.createOscillator(); o.type = "sine"; o.frequency.value = f; o.connect(gainAt(g, out)); o.start(); }
    },
    pee(out) {
      // a stream into water: a narrow hiss, and the bubbling under it
      const s1 = noiseSource(ac.currentTime), b1 = ac.createBiquadFilter(); b1.type = "bandpass"; b1.frequency.value = 2300; b1.Q.value = 1.4; s1.connect(b1); b1.connect(gainAt(0.11, out));
      const s2 = noiseSource(ac.currentTime), b2 = ac.createBiquadFilter(); b2.type = "bandpass"; b2.frequency.value = 520; b2.Q.value = 5;
      const wob = ac.createOscillator(), wg = ac.createGain(); wob.frequency.value = 9.5; wg.gain.value = 170; wob.connect(wg); wg.connect(b2.frequency); wob.start();
      s2.connect(b2); b2.connect(gainAt(0.16, out));
    },
    tap(out) {
      const s1 = noiseSource(ac.currentTime), b1 = ac.createBiquadFilter(); b1.type = "highpass"; b1.frequency.value = 1700; b1.Q.value = 0.6; s1.connect(b1); b1.connect(gainAt(0.09, out));
      const s2 = noiseSource(ac.currentTime), b2 = ac.createBiquadFilter(); b2.type = "bandpass"; b2.frequency.value = 380; b2.Q.value = 2; s2.connect(b2); b2.connect(gainAt(0.07, out));
    },
    room_hum(out) {
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420; lp.connect(out);
      for (const [f, type, g] of [[60, "sine", 0.05], [120, "sawtooth", 0.022], [180, "sine", 0.012]]) { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.connect(gainAt(g, lp)); o.start(); }
      const s = noiseSource(ac.currentTime), b = ac.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = 1050; b.Q.value = 0.5; s.connect(b); b.connect(gainAt(0.03, out));   // the fans
    },
    corridor_drone(out) {
      for (const f of [41.2, 43.1]) { const o = ac.createOscillator(); o.type = "sine"; o.frequency.value = f; o.connect(gainAt(0.085, out)); o.start(); }
      const s = noiseSource(ac.currentTime), b = ac.createBiquadFilter(); b.type = "lowpass"; b.frequency.value = 110; s.connect(b); b.connect(gainAt(0.04, out));       // air (the whole voice sits where its recording does)
    },
  };

  // ------------------------------------------------------------ the graph
  function panner(to) {
    const p = ac.createPanner();
    p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 1.4; p.maxDistance = 60; p.rolloffFactor = 1.5;
    p.connect(to); return p;
  }
  function place(p, pos) {
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
  }
  // An impulse response, made of noise: it starts dense and bright and the top dies first. rt60 seconds
  // to fall 60 dB; bright -> dark: where its low-pass sits at the start and at the end; fall: how fast it
  // gets there; early: how much louder the first few hundredths are than the tail they lead into.
  function impulse(seconds, o) {
    const sr = ac.sampleRate, n = Math.floor(sr * seconds), buf = ac.createBuffer(2, n, sr);
    const hp = 1 - Math.exp(-2 * Math.PI * 110 / sr), got = [0, 0];
    let flat = 0;                                                       // the energy it would have with nothing filtered out
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let y1 = 0, y2 = 0, lo = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, fc = o.dark + (o.bright - o.dark) * Math.exp(-t / o.fall), a = 1 - Math.exp(-2 * Math.PI * fc / sr);
        y1 += a * ((Math.random() * 2 - 1) - y1); y2 += a * (y1 - y2);
        lo += hp * (y2 - lo);                                           // (no rumble: the tail is kept out of the bottom octave)
        const env = Math.exp(-6.91 * t / o.rt60) * (1 + o.early * Math.exp(-t / 0.028)) * Math.min(1, t / 0.004);
        d[i] = (y2 - lo) * env; got[ch] += d[i] * d[i]; if (!ch) flat += env * env / 3;
      }
    }
    // Scaled as if it were white: the low-passes then only ever take away, so no band comes back louder
    // than it went in and the send levels mean what they say. Both ears get the same share.
    const mean = (got[0] + got[1]) / 2;
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch), k = Math.sqrt(mean / (got[ch] || 1)) / Math.sqrt(flat || 1); for (let i = 0; i < n; i++) d[i] *= k; }
    return buf;
  }
  // wet: how loud a space's echo is against the sounds in it. ring: how much of your own feet it gets.
  const SPACE = {
    corridor: { seconds: 2.4, rt60: 2.1, bright: 5200, dark: 650, fall: 0.5, early: 2.0, wet: 0.75, ring: 0.7 },
    room: { seconds: 0.5, rt60: 0.36, bright: 3600, dark: 1100, fall: 0.15, early: 1.2, wet: 0.26, ring: 0.2 },
    tile: { seconds: 1.3, rt60: 0.95, bright: 8000, dark: 2600, fall: 0.45, early: 2.6, wet: 0.55, ring: 0.9 },      // the restroom: small, hard, bright
  };
  function start() {
    if (ac) { ac.resume?.(); return; }
    const AC = opts.context ? null : globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!opts.context && !AC) return;
    try {
      ac = opts.context ?? new AC();
      const sr = ac.sampleRate, n = Math.floor(sr * 2);
      noise = ac.createBuffer(1, n, sr); const d = noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      // a limiter on the way out: a blade and a heartbeat landing together must not clip
      // (a soft clip, not a compressor: nothing below 0.6 is touched, so the quiet stays quiet)
      const lim = ac.createWaveShaper(), curve = new Float32Array(2049);
      for (let i = 0; i < curve.length; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4)); }
      lim.curve = curve; const pre = ac.createGain(); pre.gain.value = 0.5; pre.connect(lim);        // the curve spans -2..2
      lim.connect(ac.destination); N.out = lim;
      N.master = gainAt(muted ? 0 : volume, pre);
      N.pause = gainAt(1, N.master);                   // ducked while the game is paused
      N.all = gainAt(1, N.pause);                      // pulled to nothing for the silence after a death
      N.self = gainAt(1, N.all);
      N.breath = gainAt(1, N.self);                    // your breathing, on its own way out: it gives way to what you are listening for (DUCK)
      N.ring = ac.createGain();                        // your own sounds, on their way to the space you are standing in
      for (const z of ["room", "corridor"]) {
        // everything in a zone (the sounds, their echo, the place's own hum) leaves it through one
        // low-pass: the wall, when you are on the other side of it
        const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 16000; lp.Q.value = 0.5; lp.connect(N.all);
        N[z + "LP"] = lp; N[z + "Out"] = gainAt(1, lp); N[z] = gainAt(1, N[z + "Out"]);
        try {
          const cv = ac.createConvolver(); cv.normalize = false; cv.buffer = (IMPULSES[z + "@" + ac.sampleRate] ??= impulse(SPACE[z].seconds, SPACE[z]));
          cv.connect(gainAt(SPACE[z].wet, N[z + "Out"]));
          N[z + "Rev"] = ac.createGain(); N[z + "Rev"].connect(cv);
          N[z + "Ring"] = ac.createGain(); N[z + "Ring"].gain.value = 0; N.ring.connect(N[z + "Ring"]); N[z + "Ring"].connect(cv);
        } catch { N[z + "Rev"] = null; /* no echo: everything else still plays */ }
      }
      try {
        const cv = ac.createConvolver(); cv.normalize = false; cv.buffer = (IMPULSES["tile@" + ac.sampleRate] ??= impulse(SPACE.tile.seconds, SPACE.tile));
        cv.connect(gainAt(SPACE.tile.wet, N.all));
        N.tileRing = ac.createGain(); N.tileRing.gain.value = 0; N.ring.connect(N.tileRing); N.tileRing.connect(cv);
      } catch { N.tileRing = null; }
      for (const name of Object.keys(LOOP)) {
        const zone = SOUNDS[name].zone, g = ac.createGain(); g.gain.value = 0;
        const amb = SOUNDS[name].amb, to = name.startsWith("breath_") ? N.breath : amb ? N[zone + "Out"] : N[zone];            // the place's own hum has no echo of its own
        const pan = zone === "self" || name === "corridor_drone" ? null : panner(to);
        let air = null;
        if (pan) { air = ac.createBiquadFilter(); air.type = "lowpass"; air.Q.value = 0.5; air.frequency.value = 18000; g.connect(air); air.connect(pan); } else g.connect(to);
        if (zone === "self" && SOUNDS[name].ring) g.connect(gainAt(SOUNDS[name].ring, N.ring));
        if (pan && !amb && N[zone + "Rev"]) pan.connect(gainAt(0.3, N[zone + "Rev"]));
        const voice = gainAt(1, g);                    // the synthesised loop, until a recording takes over
        LOOP[name](voice); loops[name] = { g, pan, voice, air };
      }
      if (opts.files !== false) for (const [name, files] of Object.entries(SFX_FILES)) loads.push(load(name, [].concat(files)));   // files: false = the voices only (tests)
    } catch (e) { ac = null; }
  }
  // recordings: decoded once; if anything about one fails, the voice stays
  async function load(name, urls) {
    const got = [];
    for (const url of urls) {
      try {
        DECODED[url] ??= fetch(asset(url)).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ac.decodeAudioData(b) : null));     // once a page, whoever asks
        const buf = await DECODED[url]; if (buf) got.push(buf);
      } catch { delete DECODED[url]; /* the synth voice stands in */ }
    }
    if (!got.length) return;
    buffers[name] = got;
    // The takes of one sound are not equally loud as files (the three of `paper` are 15 dB apart: each was levelled by
    // its peak, and a take with one sharp tick in it comes out far quieter than one without). Which take plays is
    // chance, so here they are matched: each is brought to within TAKE_SPREAD dB of the middle one, by how loud its
    // loudest twentieth of a second is. What is left is the difference between one footstep and the next.
    if (got.length > 1) {
      const loud = got.map((b) => { const d = b.getChannelData(0), w = Math.max(1, Math.floor(b.sampleRate / 20)); let best = 1e-9; for (let i = 0; i + w <= d.length; i += w) { let e = 0; for (let j = i; j < i + w; j++) e += d[j] * d[j]; if (e / w > best) best = e / w; } return 10 * Math.log10(best); });
      const sorted = loud.slice().sort((a, b) => a - b), mid = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
      trims[name] = loud.map((l) => { const off = l - mid, keep = clamp(off, -TAKE_SPREAD, TAKE_SPREAD); return Math.pow(10, clamp(keep - off, -12, 12) / 20); });
    }
    const l = loops[name];
    if (l && !l.rec) {                                 // a recorded loop replaces the synthesised one
      const s = ac.createBufferSource(); s.buffer = got[0]; s.loop = true; s.connect(l.g); s.start();
      l.voice.gain.value = 0; l.rec = s;
    }
  }

  // ------------------------------------------------------------ playing
  // o: { pos: where in the world (omit for sounds in your head), gain, delay (s), rate }
  function play(name, o = {}) {
    asked[name] = (asked[name] ?? 0) + 1;
    const gain = o.gain ?? 1;
    const def = SOUNDS[name], base = def?.as ?? name;
    if (gain > 0.0008) cue(name, o);
    if (STEP_CLOTH[name]) play("cloth", { gain: STEP_CLOTH[name] * gain, delay: (o.delay ?? 0) + 0.03 + 0.05 * rnd() });
    if (!ac || muted || gain <= 0.0008 || (!VOICE[base] && !buffers[base])) return;
    if (ac.state !== "running" && !opts.context) return;       // not started by a click yet: do not pile up sounds that cannot play
    try {
      const t = ac.currentTime + (o.delay ?? 0);
      if (t < silentUntil && !o.force) return;
      const hush = DUCK[base];
      if (hush && N.breath) { const b = N.breath.gain; b.cancelScheduledValues(t); b.setTargetAtTime(hush[0], t, 0.04); b.setTargetAtTime(1, t + hush[1], 0.5); }
      const zone = def?.zone ?? "self";
      const g = ac.createGain(); g.gain.value = gain;
      if (o.pos && zone !== "self") {
        const d = Math.hypot(o.pos.x - ear.x, o.pos.y - ear.y, o.pos.z - ear.z);
        const p = panner(N[zone]); place(p, o.pos);
        const air = ac.createBiquadFilter(); air.type = "lowpass"; air.Q.value = 0.5; air.frequency.value = airHz(d); g.connect(air); air.connect(p);      // distance takes the top off
        // its echo falls off far more slowly than it does: down the corridor a sound is mostly the corridor
        if (N[zone + "Rev"]) air.connect(gainAt(0.4 * 1.4 / (1.4 + 0.35 * Math.max(0, d - 1.4)), N[zone + "Rev"]));   // (measured: 4 dB under the sound itself at 2 m, level with it at 10)
      } else if (o.pos && def?.placed) {
        // in the room with you (the restroom's tap): it has a side, and turns as you turn; its ring is the room's
        const p = panner(N.self); place(p, o.pos); g.connect(p);
        if (def.ring) g.connect(gainAt(def.ring, N.ring));
      } else {
        g.connect(N[zone] ?? N.self);
        if (zone === "self") { if (def?.ring) g.connect(gainAt(def.ring, N.ring)); } else if (N[zone + "Rev"]) g.connect(gainAt(0.35, N[zone + "Rev"]));
      }
      const recs = buffers[base];
      if (recs) { const s = ac.createBufferSource(), i = Math.floor(rnd() * recs.length); s.buffer = recs[i]; g.gain.value = gain * (trims[base]?.[i] ?? 1); s.playbackRate.value = (o.rate ?? 1) * (0.96 + 0.08 * rnd()); s.connect(g); s.start(t); }
      else VOICE[base]?.({ t, out: g });
    } catch { /* sound must never stop the game */ }
  }
  // tc: seconds it takes to get there. air: Hz to take the top off at (default: from how far pos is)
  function setLoop(name, gain, pos, tc = 0.09, air = null) {
    const l = loops[name]; if (!l) return;
    const was = !!heardLoop[name], is = gain > (was ? 0.012 : 0.03);                 // (told once when it starts to be heard, once when it stops)
    loopAt[name] = is ? { pos: pos ?? null, gain } : null;
    if (is !== was) { heardLoop[name] = is; cue(name, { pos, gain, loop: true, on: is }); }
    l.g.gain.setTargetAtTime(muted ? 0 : gain, ac.currentTime, tc);
    if (pos && l.pan) { place(l.pan, pos); l.air?.frequency.setTargetAtTime(air ?? airHz(Math.hypot(pos.x - ear.x, pos.y - ear.y, pos.z - ear.z)), ac.currentTime, 0.15); }
  }

  const _f = { x: 0, y: 0, z: -1 };
  // how loud the layers that are only ever turned up and down sit
  const LEVEL = { hum: 1.5, drone: 0.2, droneFear: 0.14, scrape: 0.9, stirScrape: 6, stirSwell: 0.8, near: 0.75, breathCalm: 0.3, breathRun: 0.75, breathFear: 0.65, title: 0.6 };
  return {
    start, play, SPACE, LEVEL, state: st, loop: (name, gain, pos) => { try { if (ac) setLoop(name, gain, pos); } catch { /* never the game's problem */ } }, SOUNDS, asked, loops, nodes: N,
    get on() { return !!ac && !muted; },
    get context() { return ac; },
    // What actually goes to the speakers, taken down as it is made: tap({ mute }) starts, and its stop() returns
    // { rate, samples (Float32Array, one channel) }. mute: nothing reaches the speakers meanwhile (a night can be
    // played and recorded without a sound in the room). For src/game/playtest.js: the soundtest renders each sound
    // on its own, and only this hears the night as a whole.
    tap(o = {}) {
      if (!ac || !N.out) return null;
      const sp = ac.createScriptProcessor(4096, 2, 1), sink = ac.createGain(), chunks = []; sink.gain.value = 0;
      sp.onaudioprocess = (e) => { const a = e.inputBuffer.getChannelData(0), b = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : a, m = new Float32Array(a.length); for (let i = 0; i < a.length; i++) m[i] = (a[i] + b[i]) * 0.5; chunks.push(m); };
      N.out.connect(sp); sp.connect(sink); sink.connect(ac.destination);
      if (o.mute) { try { N.out.disconnect(ac.destination); } catch { /* it was not connected */ } }
      return { rate: ac.sampleRate, get seconds() { return chunks.length * 4096 / ac.sampleRate; },
        stop() {
          sp.onaudioprocess = null; try { N.out.disconnect(sp); sp.disconnect(); sink.disconnect(); } catch { /* already gone */ }
          if (o.mute) { try { N.out.connect(ac.destination); } catch { /* fine */ } }
          const out = new Float32Array(chunks.length * 4096); chunks.forEach((c, i) => out.set(c, i * 4096));
          return { rate: ac.sampleRate, samples: out };
        } };
    },
    get ready() { return Promise.all(loads); },         // every recording that is going to load has loaded (or failed, and its voice stands in)
    has: (name) => !!buffers[name],
    toggle() { muted = !muted; if (N.master) N.master.gain.value = muted ? 0 : volume; return !muted; },
    // v 0..1: how loud the whole game is (1 = as mixed)
    setVolume(v) { volume = clamp(v, 0, 1) * (opts.volume ?? 0.8); if (N.master && !muted) N.master.gain.setTargetAtTime(volume, ac.currentTime, 0.05); },
    // fn({ name, cap, zone, pos, gain, loop, on }) for every sound as it is heard; returns a function that stops it
    // every loop that is being heard right now, told again: for a listener that has only just started listening
    // (captions switched on in the middle of a hunt had nothing to say until the blade stopped and started)
    recue() { for (const [name, l] of Object.entries(loopAt)) if (l && heardLoop[name]) cue(name, { pos: l.pos, gain: l.gain, loop: true, on: true }); },
    onCue(fn) { hearers.push(fn); return () => { const i = hearers.indexOf(fn); if (i >= 0) hearers.splice(i, 1); }; },
    get ear() { return ear; },
    setPaused(on) { if (ac) N.pause.gain.setTargetAtTime(on ? 0.12 : 1, ac.currentTime, 0.08); },
    // for good: nothing is heard again from this page (the picture is gone, and with it the night). silence() below
    // is the cut after a death: it comes back by itself, and with no frames being drawn nothing would ever turn the
    // loops down again.
    shut() { muted = true; if (ac && N.master) { const t = ac.currentTime; N.master.gain.cancelScheduledValues(t); N.master.gain.setTargetAtTime(0, t, 0.03); } },
    // everything stops dead, holds, and the place comes back slowly
    silence(seconds = 1.5) {
      if (!ac) return;
      const t = ac.currentTime; silentUntil = t + seconds;
      N.all.gain.cancelScheduledValues(t); N.all.gain.setTargetAtTime(0, t, 0.012); N.all.gain.setTargetAtTime(1, t + seconds, 0.7);
    },
    // once a frame. s: { playing, fear 0..1, wind 0..1, speed, camera, forward {x,y,z}, inRoom,
    //                    hum 0..1 (the monitors' flicker), contact 0..1, scrape: { gain, pos } | null, humPos,
    //                    noise 0..1 (the noise line: Bill comes at 1), stirPos (where he would come out, or null),
    //                    billOut (he is in the world: the stirring stops, he is his own sound now),
    //                    near 0..1 (how close Anderson is), nearPos (where he is, or null),
    //                    inside (you are in the restroom), dripPos (optional: where its dripping tap is, in the world),
    //                    title (the menu is up: only the place is heard) }
    update(dt, s) {
      if (!ac) return;
      const t = ac.currentTime, on = s.playing ? 1 : 0, amb = on ? 1 : s.title ? LEVEL.title : 0, inside = !!s.inside;
      try {
        // your ears
        if (s.camera) {
          const L = ac.listener, p = s.camera, f = s.forward ?? _f;
          ear.x = p.x; ear.y = p.y; ear.z = p.z;
          if (L.positionX) {
            L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
            L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
          } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
        }
        // the wall between you and the other zone
        inRoomNow = !!s.inRoom;
        for (const z of ["room", "corridor"]) {
          const same = !inside && (z === "room") === inRoomNow;
          const ring = same ? SPACE[z].ring : 0;                                   // your own feet ring in the space you are in
          const hz = same ? 16000 : inside ? 420 : 620, lv = same ? 1 : inside ? 0.4 : 0.55;                    // (a shut door takes more than an open doorway does)
          if (st.first !== false) { N[z + "LP"].frequency.value = hz; N[z + "Out"].gain.value = lv; if (N[z + "Ring"]) N[z + "Ring"].gain.value = ring; }   // the first time, at once
          else { N[z + "LP"].frequency.setTargetAtTime(hz, t, 0.12); N[z + "Out"].gain.setTargetAtTime(lv, t, 0.12); N[z + "Ring"]?.gain.setTargetAtTime(ring, t, 0.1); }
        }
        N.tileRing?.gain.setTargetAtTime(inside ? SPACE.tile.ring : 0, t, st.first !== false ? 0.001 : 0.1);
        st.first = false;
        // the place
        setLoop("room_hum", amb * LEVEL.hum * (0.35 + 0.65 * (s.hum ?? 1)), s.humPos, 0.3);
        setLoop("corridor_drone", amb * (LEVEL.drone + LEVEL.droneFear * (s.fear ?? 0)), null, 0.3);
        // your breath: winded beats afraid beats calm
        const wind = on ? clamp(s.wind ?? 0, 0, 1) : 0, fear = on ? clamp(s.fear ?? 0, 0, 1) : 0, quiet = t < silentUntil ? 0 : on;
        const run = sm(wind, 0.2, 0.65), afraid = (1 - run) * sm(fear, 0.3, 0.7), calm = (1 - run) * (1 - afraid);
        setLoop("breath_calm", quiet * calm * LEVEL.breathCalm, null, 0.6);
        setLoop("breath_run", quiet * run * LEVEL.breathRun * (0.55 + 0.45 * wind), null, 0.45);
        setLoop("breath_fear", quiet * afraid * LEVEL.breathFear * (0.6 + 0.4 * fear), null, 0.4);
        setLoop("and_tone", on * clamp(s.contact ?? 0, 0, 1) * 0.5);
        setLoop("bill_scrape", on && s.scrape ? clamp(s.scrape.gain, 0, 1) * LEVEL.scrape : 0, s.scrape?.pos);
        // the noise line, heard: under a third of it, nothing. Then his sword shifts on the floor a long
        // way off and the air thickens; it comes up fast and takes a couple of seconds to settle again.
        const nz = clamp(s.noise ?? 0, 0, 1), wantStir = on && !s.billOut ? clamp((nz - 0.3) / 0.7, 0, 1) : 0;
        st.stir += (wantStir - st.stir) * Math.min(1, dt / (wantStir > st.stir ? 0.3 : 1.0));
        if (st.stir < 0.002) st.stir = 0;
        const from = toward(s.stirPos, 5, _p1);
        setLoop("stir_scrape", st.stir ** 0.6 * LEVEL.stirScrape, from, 0.09, 2600);      // (it is there as soon as it starts: a faint thing nobody notices warns nobody; and it is far: no top)
        setLoop("stir_swell", st.stir ** 0.8 * LEVEL.stirSwell, from, 0.09, 18000);
        // Anderson: the air around him, from where he is, louder the closer he is
        const nr = on ? clamp(s.near ?? 0, 0, 1) : 0;
        st.near += (nr - st.near) * Math.min(1, dt / 0.25);
        setLoop("and_near", st.near ** 1.5 * LEVEL.near, toward(s.nearPos, 2.5, _p2));
        if (!on || t < silentUntil) { st.beat = 0; st.woke = false; return; }
        // past half: one slow swell from down there (once, until it has gone quiet again)
        if (wantStir > 0 && nz > 0.55 && !st.woke) { st.woke = true; play("stir_wake", { pos: toward(s.stirPos, 7, _p3), gain: 1.6 }); }
        if (nz < 0.3) st.woke = false;
        // nearly full: his feet, far off and slow, and quicker the closer you are to calling him
        if (wantStir > 0 && nz > 0.7) {
          st.stirStep -= dt;
          if (st.stirStep <= 0) { const k = (nz - 0.7) / 0.3; play("stir_step", { pos: toward(s.stirPos, 9, _p3), gain: 0.9 + 0.9 * k, rate: 0.88 }); st.stirStep = (2.3 - 1.4 * k) * (0.9 + 0.2 * rnd()); }
        } else st.stirStep = Math.min(st.stirStep, 0.5);
        // your heart: lub-dub, 62 -> 150 a minute, louder with fear; silent when you are calm
        if (s.fear >= 0.04) {
          st.beat -= dt;
          if (st.beat <= 0) {
            const g = 0.10 + 0.5 * s.fear;
            play("heart_lub", { gain: g }); play("heart_dub", { gain: g, delay: 0.15 - 0.05 * s.fear });
            st.beat = 60 / (62 + 88 * s.fear);
          }
        } else st.beat = 0;
        // the restroom: somewhere to your left a tap does not quite shut
        if (inside) {
          if (s.dripPos) st.dripAt = s.dripPos;                // (whoever draws the room may say where its tap is)
          else if (!st.dripAt) {
            const f = s.forward ?? _f, len = Math.hypot(f.x, f.z) || 1, fx = f.x / len, fz = f.z / len;       // (left of the way you face is (fz, -fx))
            st.dripAt = { x: ear.x + fz * DRIP.at[0] - fx * DRIP.at[2], y: ear.y + DRIP.at[1], z: ear.z - fx * DRIP.at[0] - fz * DRIP.at[2] };
          }
          st.drip -= dt;
          if (st.drip <= 0) { play("drip", { pos: st.dripAt, gain: DRIP.gain[0] + (DRIP.gain[1] - DRIP.gain[0]) * rnd() }); st.drip = DRIP.gap[0] + (DRIP.gap[1] - DRIP.gap[0]) * rnd(); }
        } else { st.drip = DRIP.first; st.dripAt = null; }
        // the building, now and then
        st.next -= dt;
        if (st.next <= 0 && s.farPos) {
          const pipe = rnd() < 0.55; play(pipe ? "pipe_knock" : "far_door", { pos: s.farPos(rnd()), gain: (pipe ? 2.6 : 1.1) * (0.8 + 0.5 * rnd()) });
          st.next = 28 + 55 * rnd();
        }
      } catch { /* never the game's problem */ }
    },
  };
}
