// What stands between the player and the game, played by a script (the rules have src/game/selftest.js):
// the options and their storage, the controller (a fake one: no real pad is attached when this runs),
// its rumble, captions, the brightness card, sneak / run set to toggle, the mouse the browser will not
// give, the loading list, the first-run cards, and the two screens the title leads to that are not the game:
// the records and the credits.
//
//   (await import("/src/game/uitest.js?" + Date.now())).run()          // every case
//   (await import("/src/game/uitest.js?" + Date.now())).run("pad")     // one
//
// It puts back everything it changes (options, storage, the stored records, the title screen).
import { cleanOptions, loadOptions, saveOptions, DEFAULTS, markColour, KEYS } from "./front.js";
import { PAD } from "./pad.js";
import { whereFrom, CAPS } from "./captions.js";
import { SOUNDS } from "./sound.js";

const KEY = "gottap.options.v1", DT = 1 / 60;
const tick = () => new Promise((r) => setTimeout(r, 0));          // let observers and promises run

export async function run(only) {
  const g = window.__game, G = g.G, I = window.__iface, cam = window.__camera, keys = window.__keys, room = window.__room, opts = g.opts;
  const r2 = (x) => +(+x).toFixed(3);
  let kept = null; try { kept = localStorage.getItem(KEY); } catch { /* no storage */ }
  const was = { ...opts };
  // (The lights-on capture loads after the night's own. Asked for before it is here the lights wait for it, so the
  // checks below that switch them on would be looking at the night: wait for it, up to 20 s.)
  for (let i = 0; i < 100 && !G.rawReady; i++) await new Promise((r) => setTimeout(r, 200));
  const fresh = () => { window.__free(false); keys.clear(); g.startPlay(); G.and.state = "away"; G.and.back = 1e9; window.__anderson()?.setVisible(false); };
  const step = (s, each) => { for (let t = 0; t < s - 1e-9; t += DT) { each?.(t); window.__tick(DT); } };
  // ---- a controller that is not there
  const fake = { id: "fake pad (uitest)", connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), calls: [],
    vibrationActuator: { playEffect(kind, o) { fake.calls.push([kind, o.strongMagnitude, o.weakMagnitude, o.duration]); return Promise.resolve("complete"); } } };
  const press = (i, on = true) => { fake.buttons[i] = { pressed: on, value: on ? 1 : 0 }; };
  const sticks = (lx, ly, rx = 0, ry = 0) => { fake.axes = [lx, ly, rx, ry]; };
  const realPads = Object.getOwnPropertyDescriptor(Navigator.prototype, "getGamepads") ?? Object.getOwnPropertyDescriptor(navigator, "getGamepads");
  let padOn = false;
  const plug = (on) => { padOn = on; try { Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => (padOn ? [fake] : []) }); } catch { /* cannot fake it here */ } };
  const unplug = () => { padOn = false; try { delete navigator.getGamepads; if (realPads && !("getGamepads" in navigator)) Object.defineProperty(Navigator.prototype, "getGamepads", realPads); } catch { /* */ } I.pad.release(); I.setDevice("keys"); };
  const ui = (s = DT, n = 1) => { for (let i = 0; i < n; i++) I.update(s); };

  const tests = {
    // an old save (the first four options only) keeps what it had and gets defaults for the rest; rubbish is made safe; a save comes back the same
    options() {
      const old = cleanOptions({ sound: false, bob: true, sens: 1.44, quality: "low" });
      const wrong = cleanOptions({ volume: false, sens: "", fov: true }), typed = [wrong.volume, wrong.sens, wrong.fov].join();
      const bad = cleanOptions({ sound: "yes", sens: 99, fov: "wide", bright: -3, volume: null, sneak: "always", quality: "ultra", stick: 0, extra: 1, text: "huge" });
      const mine = { ...DEFAULTS, text: "larger", volume: 0.4, captions: true, fov: 84, invert: true, sneak: "toggle", run: "toggle", rumble: false, calm: true, bright: 1.35, stick: 1.7, seen: true, sens: 0.52, quality: "high", sound: false, bob: false, keys: { ...KEYS, use: "KeyF", phone: "KeyG" } };
      saveOptions(mine); const back = loadOptions(); const same = Object.keys(DEFAULTS).every((k) => JSON.stringify(back[k]) === JSON.stringify(mine[k]));
      // before anything has been chosen here, the system's own "reduce motion" and "more contrast" stand in; once something is stored, what was chosen does
      try { localStorage.removeItem(KEY); } catch { /* no storage */ }
      const asked = loadOptions(() => true), notAsked = loadOptions(() => false);
      saveOptions({ ...DEFAULTS, keys: { ...KEYS } }); const chosen = loadOptions(() => true);
      const system = [asked.calm, asked.clear, notAsked.calm, notAsked.clear, chosen.calm, chosen.clear].join();
      try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); } catch { /* no storage */ }
      return { pass: old.sound === false && old.sens === 1.44 && old.quality === "low" && old.volume === 1 && old.captions === false && old.fov === 72 && old.bright === 1 && old.seen === false
          && bad.sound === true && bad.sens === 2.5 && bad.fov === 72 && bad.bright === 0.6 && bad.volume === 1 && bad.sneak === "hold" && bad.quality === "auto" && bad.stick === 0.3 && bad.text === "normal" && old.text === "normal" && !("extra" in bad) && same && system === "true,true,false,false,false,false" && typed === "1,1,72",
        oldSave: old, rubbish: bad, roundTrip: same, systemSettingsStandIn: system };
    },
    // the options' pages: into audio and out again to the line you left; volume and field of view take effect at once; brightness opens its card
    pages() {
      g.showTitle(); g.front.show("options");
      for (let i = 0; i < 4; i++) g.onKey("ArrowDown");
      g.onKey("Enter"); const audio = g.front.screen;
      const v0 = opts.volume; g.onKey("ArrowLeft"); g.onKey("ArrowLeft"); const vol = opts.volume, stored = loadOptions().volume;
      g.onKey("ArrowRight"); g.onKey("ArrowRight");
      g.onKey("ArrowDown"); g.onKey("Enter"); const caps = opts.captions; g.onKey("Enter");
      g.onKey("Escape"); const backTo = [g.front.screen, g.front.state.sel].join();
      g.onKey("ArrowDown"); g.onKey("Enter"); const display = g.front.screen;
      g.onKey("Enter"); const card = g.front.screen; g.onKey("Escape"); const backFromCard = g.front.screen;
      g.onKey("ArrowDown"); const f0 = opts.fov; g.onKey("ArrowRight"); g.onKey("ArrowRight"); const fov = [opts.fov, cam.fov].join(); g.onKey("ArrowLeft"); g.onKey("ArrowLeft");
      g.onKey("ArrowDown"); g.onKey("Enter"); const calm = [opts.calm, g.TUNE.bob, window.__picture.calm].join(); g.onKey("Enter"); const calmOff = [opts.calm, g.TUNE.bob].join();
      g.onKey("Escape"); g.onKey("ArrowDown"); g.onKey("Enter"); const controls = g.front.screen;
      g.onKey("Enter"); const inv = opts.invert; g.onKey("Enter");
      g.onKey("ArrowDown"); g.onKey("Enter"); const sneak = opts.sneak; g.onKey("Enter");
      g.onKey("Escape"); g.onKey("Escape"); const out = g.front.screen;
      return { pass: audio === "audio" && Math.abs(vol - (v0 - 0.2)) < 1e-6 && Math.abs(stored - vol) < 1e-6 && opts.volume === v0 && caps === !was.captions && opts.captions === was.captions && backTo === "options,4" && display === "display"
          && card === "calibrate" && backFromCard === "display" && fov === [f0 + 4, f0 + 4].join() && opts.fov === f0 && cam.fov === f0 && calm === [!was.calm, false, !was.calm].join() && calmOff === [was.calm, was.bob && !was.calm].join()
          && controls === "controls" && inv === !was.invert && opts.invert === was.invert && sneak === (was.sneak === "hold" ? "toggle" : "hold") && opts.sneak === was.sneak && out === "title",
        audio, volumeAfterTwoLeft: vol, stored, captionsToggled: caps, backTo, display, card, backFromCard, fovAfterTwoRight: fov, calm, calmOff, controls, invert: inv, sneak, out };
    },
    // a controller: the dead zone, a little stick = a sneak, the trigger = a run, the bottom button = E, the right stick turns your head (and invert turns it over)
    async pad() {
      plug(true); fresh(); cam.position.fromArray(room(4.62, 8, 1.52)); cam.lookAt(...room(4.62, 30, 1.52));
      sticks(0.1, -0.1); ui(); const dead = [I.pad.state.move.m, keys.has("Space"), I.device].join();
      sticks(0, -0.5); ui(); const creep = [I.pad.state.move.m > 0, keys.has("Space"), keys.has("ShiftLeft"), I.device, document.body.dataset.input].join();
      const v0 = window.__uv()[1]; step(2, () => ui()); const crept = window.__uv()[1] - v0, sneaking = G.sneak;
      sticks(0, -1); ui(); const walk = [keys.has("Space"), keys.has("ShiftLeft")].join();
      const v1 = window.__uv()[1]; step(2, () => ui()); const walked = window.__uv()[1] - v1;
      press(7); ui(); const run = [keys.has("Space"), keys.has("ShiftLeft")].join(); press(7, false); ui();
      sticks(0, 0); ui(); const stopped = [...keys].join();
      // the bottom button is E: held while it is down, pressed once
      press(0); ui(); const useHeld = keys.has("KeyE"); ui(); press(0, false); ui(); const useUp = keys.has("KeyE");
      press(3); ui(); const phone = keys.has("Tab"); press(3, false); ui();
      // the right stick: hard right for half a second
      const yaw = () => { const d = new cam.position.constructor(); cam.getWorldDirection(d); return Math.atan2(d.x, d.z); }, pitch = () => { const d = new cam.position.constructor(); cam.getWorldDirection(d); return Math.asin(d.y); };
      const y0 = yaw(); sticks(0, 0, 1, 0); for (let i = 0; i < 30; i++) ui(DT); const turned = Math.atan2(Math.sin(yaw() - y0), Math.cos(yaw() - y0));
      const p0 = pitch(); sticks(0, 0, 0, -1); for (let i = 0; i < 15; i++) ui(DT); const up = pitch() - p0;
      opts.invert = true; const p1 = pitch(); for (let i = 0; i < 15; i++) ui(DT); const upInverted = pitch() - p1; opts.invert = was.invert;
      sticks(0, 0, 0.1, 0.1); const y1 = yaw(); for (let i = 0; i < 10; i++) ui(DT); const deadLook = Math.abs(yaw() - y1);
      sticks(0, 0);
      // the boxes the game writes its keys in say the pad's buttons, and the keys again when a key is pressed
      const pr = document.getElementById("g-prompt"); pr.innerHTML = "<kbd>e</kbd>take the trash"; await tick(); const glyph = pr.querySelector("kbd").textContent;
      const hud = document.getElementById("hud").innerHTML.includes("<b>stick</b> move");
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", bubbles: true })); window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyQ", bubbles: true })); await tick();
      const keysAgain = [I.device, pr.querySelector("kbd").textContent, document.getElementById("hud").innerHTML.includes("<b>wasd</b> move")].join(); pr.innerHTML = ""; pr.dataset.p = "";
      // start pauses; in the menu the d-pad moves and the bottom button chooses
      press(9); ui(); press(9, false); ui(); const paused = [G.paused, g.front.screen].join();
      press(13); ui(); press(13, false); ui(); const sel = g.front.state.sel;
      press(1); ui(); press(1, false); ui(); const resumed = [G.paused, g.front.open].join();
      // and when it is pulled out, nothing is left held, and the night waits and says why (go on, by the keyboard, and it goes on)
      sticks(0, -1); press(7); ui(); plug(false); ui(); const gone = [I.pad.connected, keys.has("ShiftLeft"), I.pad.state.move.m].join();
      const waits = [G.paused, g.front.screen, g.front.text().toLowerCase().includes("the controller has gone")].join(); g.onKey("Enter"); const goesOn = [G.paused, g.front.open].join();
      // the stick still pushed forward when the menu comes up does not move it (it used to take "go on" round to "give up");
      // back to the middle and pushed again, it does
      plug(true); fresh(); sticks(0, -1); ui(); press(9); ui(); press(9, false); ui(DT, 40); const heldStick = [G.paused, g.front.state.sel].join();
      sticks(0, 0); ui(); sticks(0, 1); ui(); const pushedAgain = g.front.state.sel; sticks(0, 0); ui(); press(1); ui(); press(1, false); ui();
      // run on toggle: armed standing still, it holds; it lets go when you stop after moving
      const run0 = opts.run; press(7, false); ui(); opts.run = "toggle"; ui(); const before = I.pad.state.runOn; press(7); ui(); press(7, false); ui(); const armed = !before && I.pad.state.runOn; sticks(0, -1); ui(); const runs = keys.has("ShiftLeft"); sticks(0, 0); ui(); const letGo = !I.pad.state.runOn; opts.run = run0;
      // a worn stick resting just past the dead zone does not creep you along
      sticks(0.2, 0); ui(); const worn = [I.pad.state.move.m, keys.has("Space")].join(); sticks(0, 0); ui();
      // pulled out while there is nothing to pause (the intro): it waits, and the night pauses the moment there is one
      plug(true); fresh(); press(0); ui(); press(0, false); ui(); const inHand = I.device;
      G.mode = "intro"; plug(false); ui(); const duringIntro = [G.paused, !!I.state.padGone].join(); G.mode = "play"; ui(); const onceAwake = [G.paused, g.front.text().toLowerCase().includes("the controller has gone")].join(); g.onKey("Enter");
      press(7, false); sticks(0, 0); unplug(); g.showTitle();
      const want = PAD.yaw * 0.5;
      return { pass: dead === "0,false,keys" && creep === "true,true,false,pad,pad" && sneaking && crept > 0.8 && crept < 1.3 && walk === "false,false" && walked > 1.7 && walked < 2.3 && run === "false,true" && stopped === ""
          && useHeld && !useUp && phone && Math.abs(-turned - want) < 0.12 && up > 0.15 && upInverted < -0.15 && deadLook < 1e-6 && glyph === "a" && hud && keysAgain === "keys,e,true"
          && paused === "true,pause" && sel === 1 && resumed === "false,false" && gone === "false,false,0" && waits === "true,pause,true" && goesOn === "false,false" && inHand === "pad" && duringIntro === "false,true" && onceAwake === "true,true"
          && heldStick === "true,0" && pushedAgain === 1 && armed && runs && letGo && worn === "0,false",
        deadZone: dead, littleStick: creep, metresCreptIn2s: r2(crept), fullStick: walk, metresWalkedIn2s: r2(walked), trigger: run, stopped, useHeld, useUp, phone, turnedRightIn05s: r2(-turned), wanted: r2(want), up: r2(up), upInverted: r2(upInverted),
        deadLook, promptSays: glyph, legendIsPads: hud, keysAgain, paused, menuLine: sel, resumed, pulledOut: gone, theNightWaits: waits, andGoesOn: goesOn, goneDuringTheIntro: duringIntro, pausedOnceAwake: onceAwake, stickHeldIntoTheMenu: heldStick, pushedAgain, runToggleArmedStandingStill: armed, runs, letGo, wornStick: worn };
    },
    // rumble: his footfalls by how far off they are, the blade, your heart only when it pounds; nothing when it is off, or when the keyboard is what you are using
    async rumble() {
      plug(true); fresh(); cam.position.fromArray(room(4.62, 8, 1.52)); g.sound.update?.(0, { camera: cam.position }); const ear = cam.position;
      press(0); ui(); press(0, false); ui();                              // (a button: the pad is in your hands)
      const at = (d) => ({ x: ear.x, y: 0, z: ear.z - d });
      const send = (c) => { fake.calls.length = 0; I.pad.state.rumble.until = 0; const ok = I.pad.onCue({ gain: 1, on: true, ...c }); return [ok, ...(fake.calls[0] ?? [])]; };
      const near = send({ name: "bill_step", pos: at(1.5) }), far = send({ name: "bill_step", pos: at(9) }), veryFar = send({ name: "bill_step", pos: at(30) });
      const hit = send({ name: "bill_hit" }), calmHeart = send({ name: "heart_lub", gain: 0.15 }), hardHeart = send({ name: "heart_lub", gain: 0.6 }), nothing = send({ name: "step_walk" });
      // a weak thing does not cut a strong one short
      fake.calls.length = 0; I.pad.state.rumble.until = 0; I.pad.onCue({ name: "bill_hit", gain: 1 }); const cut = I.pad.onCue({ name: "heart_lub", gain: 0.6 });
      // through the engine itself: a sound asked for is felt
      fake.calls.length = 0; I.pad.state.rumble.until = 0; g.sound.play("bill_thud", { pos: at(2), gain: 1.2 }); const viaSound = fake.calls.length;
      opts.rumble = false; const off = send({ name: "bill_hit" }); opts.rumble = was.rumble;
      I.setDevice("keys"); fake.calls.length = 0; I.pad.state.rumble.until = 0; g.sound.play("bill_thud", { pos: at(2), gain: 1.2 }); const onKeys = fake.calls.length;
      unplug(); g.showTitle();
      return { pass: near[0] && far[0] && near[2] > far[2] * 2 && veryFar[0] === false && hit[0] && hit[2] === 1 && hit[4] > 300 && calmHeart[0] === false && hardHeart[0] && hardHeart[2] === 0 && hardHeart[3] > 0.2 && nothing[0] === false
          && cut === false && viaSound === 1 && off[0] === false && onKeys === 0,
        stepAt1_5m: near, stepAt9m: far, stepAt30m: veryFar, bladeLands: hit, calmHeart, poundingHeart: hardHeart, yourOwnStep: nothing, weakCutsStrong: cut, feltThroughTheEngine: viaSound, withRumbleOff: off, onTheKeyboard: onKeys };
    },
    // captions: a sound that tells you something becomes a line, with where it is from the way you face; a repeat keeps its one line; four at most; they go when read
    captions() {
      const C = I.captions, e = { x: 0, y: 1.5, z: 0 }, f = { x: 0, y: 0, z: -1 };
      const dirs = [whereFrom({ x: 0, y: 0, z: -6 }, e, f), whereFrom({ x: 0, y: 0, z: 6 }, e, f), whereFrom({ x: 6, y: 0, z: 0 }, e, f), whereFrom({ x: -6, y: 0, z: 0 }, e, f),
        whereFrom({ x: 0, y: 0, z: -2 }, e, f), whereFrom({ x: 0, y: 0, z: 20 }, e, f), whereFrom({ x: 0, y: 0, z: 20 }, e, f, "a door slams, far off"), whereFrom({ x: 0.2, y: 0, z: 0.2 }, e, f), whereFrom(null, e, f)].join("|");
      fresh(); cam.position.fromArray(room(4.62, 12, 1.52)); cam.lookAt(...room(4.62, 30, 1.52)); g.sound.update?.(0, { camera: cam.position });
      const P = (dv) => { const p = room(4.62, 12 + dv, 0.2); return { x: p[0], y: p[1], z: p[2] }; };
      opts.captions = false; g.sound.play("far_door", { pos: P(-14) }); const whenOff = C.text().length;
      opts.captions = true; C.clear();
      g.sound.play("far_door", { pos: P(-14) }); const one = C.text().join("/");
      g.sound.play("bill_step", { pos: P(3), gain: 2 }); g.sound.play("bill_step", { pos: P(2.6), gain: 2 }); const two = C.text().length, step2 = C.text()[0];
      g.sound.play("step_walk"); const own = C.text().length;                                       // your own feet say nothing
      g.sound.play("knock", { pos: P(6) }); g.sound.play("and_step", { pos: P(-3), gain: 3 }); g.sound.play("pipe_knock", { pos: P(15) }); const capped = C.text().length;
      C.cue({ name: "bill_scrape", cap: "a blade dragging on the floor", pos: P(4), loop: true, on: true }); C.update(CAPS.life + 1); const loopStays = C.text().join("/");
      C.cue({ name: "bill_scrape", cap: "a blade dragging on the floor", loop: true, on: false }); C.update(CAPS.linger + 0.1); const afterLoop = C.text().length;
      // turn round: the same sound is now behind you
      C.cue({ name: "knock", cap: "knocking", pos: P(6) }); const ahead = C.text()[0]; cam.lookAt(...room(4.62, 0, 1.52)); C.update(0.1); const behind = C.text()[0];
      C.update(CAPS.life + 0.1); const expired = C.text().length;
      // heard again while it was fading out: it comes back (it used to stay invisible, holding its place)
      C.clear(); C.cue({ name: "knock", cap: "knocking", pos: P(6) }); C.update(0.1); C.update(CAPS.life - 0.25); const fading = !C.lines.get("knock").el.classList.contains("on");
      C.cue({ name: "knock", cap: "knocking", pos: P(6) }); C.update(0.05); const backAgain = C.lines.get("knock").el.classList.contains("on"); C.clear();
      // what is only in your head has a line too, and no direction: your heart once it pounds (not before), the tone while your eyes are on his
      g.sound.play("heart_lub", { gain: 0.2 }); const quietHeart = C.text().length; g.sound.play("heart_lub", { gain: 0.5 }); g.sound.play("heart_lub", { gain: 0.55 }); const heart = C.text().join("/");
      C.clear(); const tone = SOUNDS.and_tone.cap;
      opts.captions = was.captions; C.clear(); g.showTitle();
      return { pass: dirs === "ahead|behind|right|left|ahead, close|behind, far|behind||" && whenOff === 0 && one === "a door slams, far offbehind" && two === 2 && step2.startsWith("heavy footsteps") && step2.includes("ahead, close") && own === 2
          && capped === CAPS.max && loopStays === "a blade dragging on the floorahead" && afterLoop === 0 && ahead === "knockingahead" && behind === "knockingbehind" && expired === 0
          && quietHeart === 0 && heart === "your heart, pounding" && tone === "a high tone, held" && fading && backAgain,
        yourHeartOnceItPounds: heart, theStare: tone, directions: dirs, withCaptionsOff: whenOff, aFarDoorBehindYou: one, twoSteps: two, theSecond: step2, afterYourOwnStep: own, capped, loopStays, afterLoop, ahead, behind, expired };
    },
    // the brightness card: its gain is on the night's picture, and not on the lights-on one
    async bright() {
      // (in free roam: a night has moments of its own when the monitors go out, and this is about the picture, not the night)
      g.goFree(); window.__free(true); cam.position.fromArray(room(1.0, 5.3, 1.52)); cam.lookAt(...room(0.2, 6.6, 1.1));
      const gl = document.querySelector("canvas").getContext("webgl2");
      // one drawn frame, and the middle third of it read back. Frames are given room between them: the splats are sorted off the main thread.
      const shot = async () => {
        await new Promise((r) => setTimeout(r, 40)); window.__bench(1); cam.rotateY(-0.01);
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, w = Math.max(8, Math.floor(W / 3)), h = Math.max(8, Math.floor(H / 3)), px = new Uint8Array(w * h * 4);
        gl.readPixels(Math.floor(W / 3), Math.floor(H / 3), w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let t = 0; for (let i = 0; i < px.length; i += 4) t += px[i] + px[i + 1] + px[i + 2]; return t / (px.length / 4) / 3;
      };
      const mean = async (n = 4) => { let s = 0; for (let k = 0; k < n; k++) s += await shot(); return s / n; };
      const settle = async () => { let last = -1; for (let k = 0; k < 40; k++) { const v = await shot(); if (k > 6 && Math.abs(v - last) < 0.25) break; last = v; } };
      const P = window.__picture, b0 = P.bright;
      P.bright = 1; await settle(); const night1 = await mean(); P.bright = 1.8; await shot(); const night18 = await mean(); P.bright = 0.6; await shot(); const night06 = await mean();
      window.__setRaw(true); P.bright = 1; await settle(); const raw1 = await mean(); P.bright = 1.8; await shot(); const raw18 = await mean();
      const rawReady = !!G.rawReady && raw1 > 5;              // (the lights-on capture may not have loaded yet: then that half is black either way, and says so)
      window.__setRaw(false); P.bright = b0; window.__free(false);
      const marks = [markColour("a", 1), markColour("b", 1), markColour("a", 1.8), markColour("a", 0.6)].join(" ");
      g.showTitle();
      return { pass: night1 > 8 && night18 > night1 * 1.15 && night06 < night1 * 0.9 && (!G.rawReady || Math.abs(raw18 - raw1) < Math.max(0.6, raw1 * 0.02)) && marks === "rgb(12,2,2) rgb(4,1,1) rgb(19,4,4) rgb(7,1,1)",
        nightAt1: r2(night1), nightAt1_8: r2(night18), nightAt0_6: r2(night06), lightsOnAt1: r2(raw1), lightsOnAt1_8: r2(raw18), lightsOnWasLoaded: rawReady, marks };
    },
    // sneak set to toggle: one press and it stays, another and it lets go; run toggled lets go when you stop
    // Readable text: the writing goes from the night's red to a pale ink, at once, and is kept; nothing else moves.
    // text size: everything written grows by a quarter, then a half, and goes back; it is kept; a menu still fits the window at the biggest
    textSize() {
      const px = (id) => parseFloat(getComputedStyle(document.getElementById(id)).fontSize), was0 = opts.text;
      const set = (v) => { opts.text = v; g.apply?.("text"); document.documentElement.dataset.text = { large: "1", larger: "2" }[v] ?? ""; };
      g.showTitle(); set("normal"); const base = [px("g-hint"), px("g-prompt"), px("c-caps"), px("hud"), px("f-items")];
      g.front.show("display"); const at = g.front.state.items.findIndex((i) => i.label().includes("text size"));
      for (let i = 0; i < at; i++) g.onKey("ArrowDown"); g.onKey("Enter");
      const large = [opts.text, document.documentElement.dataset.text, loadOptions().text].join(), l = [px("g-hint"), px("g-prompt"), px("c-caps"), px("hud"), px("f-items")];
      g.onKey("Enter"); const larger = [opts.text, document.documentElement.dataset.text].join(), ll = [px("g-hint"), px("g-prompt"), px("c-caps"), px("hud"), px("f-items")];
      const boxes = [...document.querySelectorAll("#f-mark,#f-title,#f-body,#f-items,#f-foot")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
      const fits = Math.min(...boxes.map((b) => b.top)) >= 0 && Math.max(...boxes.map((b) => b.bottom)) <= innerHeight && Math.max(...boxes.map((b) => b.right)) <= innerWidth;
      // (the tallest screens there are, at the biggest size: drawn smaller if they must be, never cut off)
      const whole = (s) => { g.front.show(s); const bs = [...document.querySelectorAll("#f-mark,#f-title,#f-body,#f-items,#f-foot")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()); return Math.min(...bs.map((b) => b.top)) >= 0 && Math.max(...bs.map((b) => b.bottom)) <= innerHeight; };
      const tall = [whole("records"), whole("how"), whole("keys")].join(); g.front.show("display"); for (let i = 0; i < at; i++) g.onKey("ArrowDown");
      g.onKey("Enter"); const round = [opts.text, document.documentElement.dataset.text].join();
      set(was0); saveOptions(opts); g.showTitle();
      const grew = (a, b, k) => a.every((x, i) => Math.abs(b[i] / x - k) < 0.02);
      try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); } catch { /* no storage */ }
      return { pass: at >= 0 && large === "large,1,large" && grew(base, l, 1.25) && larger === "larger,2" && grew(base, ll, 1.5) && fits && tall === "true,true,true" && round === "normal,",
        line: at, normalPx: base.map((x) => +x.toFixed(1)), largePx: l.map((x) => +x.toFixed(1)), largerPx: ll.map((x) => +x.toFixed(1)), theMenuStillFits: fits, theTallestScreensToo: tall, window: innerWidth + "x" + innerHeight, kept: large, round };
    },
    readable() {
      const lum = (el) => { const m = getComputedStyle(el).color.match(/[\d.]+/g).map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) * (m[3] ?? 1); };
      const hint = document.getElementById("g-hint"), was0 = opts.clear;
      g.showTitle(); const item = () => document.querySelector("#f-items li.sel");
      opts.clear = false; g.apply?.("clear"); document.body.classList.toggle("clear", false);
      const red = [lum(hint), lum(item())];
      g.front.show("display"); const at = g.front.state.items.findIndex((i) => i.label().includes("readable text"));
      for (let i = 0; i < at; i++) g.onKey("ArrowDown"); g.onKey("Enter");
      const on = opts.clear, stored = loadOptions().clear, cls = document.body.classList.contains("clear"), pale = [lum(hint), lum(document.querySelector("#f-items li.sel"))];
      g.onKey("Enter"); const off = !opts.clear && !document.body.classList.contains("clear");
      opts.clear = was0; saveOptions(opts); document.body.classList.toggle("clear", !!was0); g.showTitle();
      return { pass: at >= 0 && on && stored && cls && off && pale[0] > red[0] * 1.8 && pale[1] > red[1] * 1.5 && pale[0] > 180,
        line: at, redLuminance: red.map((x) => Math.round(x)), paleLuminance: pale.map((x) => Math.round(x)), kept: stored, offAgain: off };
    },
    // Which night. Somebody who has never got back to bed presses "begin" and the night begins. Somebody who has is asked
    // which: every night up to the one they have reached, that one already under their hand; the night they pick is the
    // night that starts. A script's Enter is never asked. An old save (from before the nights differed) counts its
    // longest run as how far it has been.
    nights() {
      const R = g.Records; let had = null; try { had = localStorage.getItem(R.KEY); } catch { /* no storage */ }
      const store = (o) => { try { if (o === null) localStorage.removeItem(R.KEY); else localStorage.setItem(R.KEY, JSON.stringify(o)); } catch { /* no storage */ } R.live.reload(); };
      const wasScripted = g.scripted;
      g.scripted = false;
      store(null); g.showTitle(); g.onKey("Enter"); const never = [G.mode, g.level].join(); g.scripted = true; g.showTitle(); g.scripted = false;
      store({ nights: 9, survived: 2, longest: 2 }); const old = g.records.reached;                       // an old save: no "reached" in it
      store({ nights: 9, survived: 4, longest: 1, reached: 2 }); g.showTitle(); g.onKey("Enter");
      const asked = g.front.screen, lines = g.front.state.items.map((i) => i.label().replace(/<[^>]+>/g, " ").trim()).join(" | "), under = g.front.state.sel;
      g.onKey("ArrowUp"); g.onKey("Enter"); const picked = [G.mode, g.level].join(); g.scripted = true; g.showTitle(); g.scripted = false;
      g.onKey("Enter"); g.onKey("Escape"); const backOut = [g.front.screen, g.front.state.sel].join();
      g.scripted = true; g.onKey("Enter"); const script = [G.mode, g.level].join(); g.showTitle();
      store(had === null ? null : JSON.parse(had)); try { if (had !== null) localStorage.setItem(R.KEY, had); } catch { /* no storage */ } R.live.reload();
      g.scripted = wasScripted; g.showTitle();
      return { pass: never === "intro,0" && old === 2 && asked === "nights" && lines === "the first night | the next night | the night after that go on | back" && under === 2
          && picked === "intro,1" && backOut === "title,0" && script === "intro,0",
        neverBeenFurther: never, anOldSaveHasReached: old, asked, lines, underYourHand: under, picked, backOut, aScriptIsNotAsked: script };
    },
    // The keys can be given to other things, through the page, as a hand would do it: choose the line, press the key. The
    // night then hears the new key as the old one and the old key as nothing; a key another line had changes places with
    // it; Esc leaves a line alone; the how-to and the legend say the keys you have; "as they were" puts them back.
    async keys() {
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
      const before = JSON.stringify(opts.keys), down = (n) => { for (let i = 0; i < n; i++) g.onKey("ArrowDown"); };
      g.showTitle(); down(2); g.onKey("Enter"); down(6); g.onKey("Enter"); down(3); g.onKey("Enter"); const page = g.front.screen;
      down(6); g.onKey("Enter"); const asking = g.front.text().toLowerCase().includes("press a key");
      key("keydown", "KeyF"); key("keyup", "KeyF");
      const use = opts.keys.use, stored = loadOptions().keys.use, shown = /use\s*f\b/i.test(g.front.text()), stillThere = g.front.screen;
      down(1); g.onKey("Enter"); key("keydown", "KeyF"); key("keyup", "KeyF");                 // phone takes F: use gets what phone had
      const swapped = [opts.keys.phone, opts.keys.use].join();
      // Enter still held from choosing a line (its repeats) is not the key for that line
      key("keydown", "Enter"); const waiting = g.front.state.binding !== null; window.dispatchEvent(new KeyboardEvent("keydown", { code: "Enter", repeat: true, bubbles: true })); const heldEnter = [waiting && g.front.state.binding !== null, opts.keys.phone, opts.keys.use].join(); key("keyup", "Enter"); key("keydown", "Escape"); key("keyup", "Escape");
      g.onKey("Enter"); key("keydown", "Escape"); const left = [opts.keys.phone, g.front.screen, g.front.state.binding].join();
      g.showTitle(); g.front.show("how"); const how = g.front.text().toLowerCase().includes("tab / click");
      fresh(); cam.position.fromArray(room(4.62, 8, 1.52));
      const heard = [window.__asBound("Tab"), window.__asBound("KeyF"), window.__asBound("KeyE"), window.__asBound("KeyW")].join();
      key("keydown", "KeyF"); const phoneHeld = keys.has("Tab"); key("keyup", "KeyF"); const phoneLetGo = !keys.has("Tab");
      key("keydown", "KeyE"); const oldDoesNothing = !keys.has("KeyE") && !keys.has("Tab"); key("keyup", "KeyE");
      // a key given to an action is no longer one of the old switches (R for run must not turn the lights on), and with Ctrl as
      // the sneak key the browser's own Ctrl+S / Ctrl+D are not let through in a night (they are, under a menu)
      const mine = JSON.stringify(opts.keys), hudMode = () => document.getElementById("hud").dataset.mode;
      opts.keys = { ...KEYS, run: "KeyR", sneak: "ControlLeft" };
      const lit0 = hudMode(); key("keydown", "KeyR"); const runOnR = [keys.has("ShiftLeft"), hudMode() === lit0].join(); key("keyup", "KeyR");
      const combo = (code, more = {}) => { const e = new KeyboardEvent("keydown", { code, ctrlKey: true, bubbles: true, cancelable: true, ...more }); window.dispatchEvent(e); const r = [e.defaultPrevented, keys.has(code)].join(); window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })); return r; };
      key("keydown", "ControlLeft"); const sneakOnCtrl = keys.has("Space");
      // the one line that names a key names the one that sneaks now
      g.hint("loud", 2, null, 2); const loudSays = g.voice.text; g.voice.clear();
      const ctrlS = combo("KeyS"), ctrlD = combo("KeyD"), devtools = combo("KeyI", { shiftKey: true }).split(",")[0], other = combo("KeyP").split(",")[0]; key("keyup", "ControlLeft");
      g.onKey("Escape"); const inMenu = combo("KeyS").split(",")[0]; g.onKey("Escape");
      // with Ctrl as a game key, Shift does not let a key through (creep into a run and step sideways is Ctrl+Shift+A), and
      // the keys that cannot be given away are kept as well (Ctrl+H is head bob, and the browser's history)
      const shifted = [combo("KeyA", { shiftKey: true }).split(",")[0], combo("KeyH").split(",")[0]].join();
      // Alt as a key: letting go of it is kept from the browser too (its menu), in a night and only when it is bound
      const altUp = (bound) => { opts.keys = { ...KEYS, run: "KeyR", sneak: bound ? "AltLeft" : "ControlLeft" }; const e = new KeyboardEvent("keyup", { code: "AltLeft", bubbles: true, cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
      const alt = [altUp(true), altUp(false)].join();
      // ...and with Alt as a key the arrows that turn your head are not the browser's Back and Forward
      opts.keys = { ...KEYS, sneak: "AltLeft" }; const altArrow = (() => { const e = new KeyboardEvent("keydown", { code: "ArrowLeft", altKey: true, bubbles: true, cancelable: true }); window.dispatchEvent(e); window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowLeft", bubbles: true })); return e.defaultPrevented; })();
      // with no modifier given to the game, Ctrl+Shift+S is still the browser's, and Ctrl+R still reloads
      opts.keys = { ...KEYS }; const plainMods = [combo("KeyS").split(",")[0], combo("KeyS", { shiftKey: true }).split(",")[0], combo("KeyR").split(",")[0]].join();
      opts.keys = { ...KEYS, run: "KeyR", sneak: "ControlLeft" };
      // and a night being played is not left without being asked (a test's night is: nothing of it would be lost)
      const ask = (real) => { const wasReal = G.real; G.real = real; const e = { prevented: false, preventDefault() { this.prevented = true; } }; window.__leaving(e); G.real = wasReal; return e.prevented; };
      const asked = [ask(true), ask(false)].join();
      // a key that goes down on "begin" comes up as the key it went down as: Space there, with sneak given to Ctrl, was
      // sneak held for the whole night
      g.showTitle(); key("keydown", "Space"); const began = G.mode; key("keyup", "Space"); const stuck = keys.has("Space"); fresh();
      // an arrow held since the night (looking with it) does not walk the menu that comes up; pressed in the menu, it does
      opts.keys = { ...KEYS }; key("keydown", "ArrowUp"); g.pause(); const sel0 = g.front.state.sel;
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp", repeat: true, bubbles: true })); const heldArrow = g.front.state.sel === sel0;
      key("keyup", "ArrowUp"); key("keydown", "ArrowUp"); key("keyup", "ArrowUp"); const pressedArrow = g.front.state.sel !== sel0; g.resume();
      // free roam's picture switches are not live in a night
      const sw0 = JSON.stringify(window.__switches()); key("keydown", "KeyF"); key("keyup", "KeyF"); key("keydown", "BracketRight"); key("keyup", "BracketRight"); const inNight = JSON.stringify(window.__switches()) === sw0;
      opts.keys = JSON.parse(mine); keys.clear();
      opts.keys = { ...KEYS }; g.hint("loud", 2, null, 2); const loudAsItWas = g.voice.text; g.voice.clear(); opts.keys = JSON.parse(mine);
      await new Promise((r) => setTimeout(r, 40));
      const legend = document.getElementById("hud").innerHTML.includes("<b>tab</b> use") && document.getElementById("hud").innerHTML.includes("<b>f</b> phone");
      g.showTitle(); g.front.show("keys"); down(8); g.onKey("Enter"); const back = JSON.stringify(opts.keys) === JSON.stringify({ forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", run: "ShiftLeft", sneak: "Space", use: "KeyE", phone: "Tab" });
      const rubbish = JSON.stringify(cleanOptions({ keys: { use: "KeyW", phone: 7, run: "Escape" } }).keys) === JSON.stringify(cleanOptions(null).keys);       // (two actions on one key, a number, Esc: the set as it came)
      opts.keys = JSON.parse(before); saveOptions(opts); keys.clear(); g.showTitle();
      await new Promise((r) => setTimeout(r, 40));
      return { pass: page === "keys" && asking && use === "KeyF" && stored === "KeyF" && shown && stillThere === "keys" && swapped === "KeyF,Tab" && left === "KeyF,keys," && how
          && heard === "KeyE,Tab,Unbound,KeyW" && phoneHeld && phoneLetGo && oldDoesNothing && legend && back && rubbish
          && runOnR === "true,true" && sneakOnCtrl && loudSays === "too loud. stand still, or hold ctrl and creep." && loudAsItWas === "too loud. stand still, or hold space and creep." && ctrlS === "true,true" && ctrlD === "true,true" && devtools === "false" && other === "false" && inMenu === "false" && alt === "true,false" && asked === "true,false"
          && heldEnter === "true,KeyF,Tab" && heldArrow && pressedArrow && inNight && shifted === "true,true" && altArrow === true && plainMods === "true,false,false" && began === "intro" && stuck === false,
        page, asking, use, stored, shownOnThePage: shown, swapped, afterEsc: left, howToSaysIt: how, theNightHears: heard, phoneHeld, phoneLetGo, oldDoesNothing, legendSaysIt: legend, asTheyWere: back, rubbishIsRefused: rubbish,
        runOnRAndTheLightsStayOff: runOnR, sneakOnCtrl, theLineSaysTheKey: loudSays, andTheOldOne: loudAsItWas, ctrlSKeptFromTheBrowser: ctrlS, ctrlD, ctrlShiftILeftAlone: devtools, ctrlPLeftAlone: other, underAMenuLeftAlone: inMenu, altLetGoKeptWhenBound: alt, askedBeforeLeaving: asked,
        enterHeldOnALine: heldEnter, arrowHeldIntoAMenu: heldArrow, arrowPressedInIt: pressedArrow, fAndBracketInANight: inNight, ctrlShiftAAndCtrlH: shifted, altArrowKept: altArrow, withNoModifierBound: plainMods, beganWithSpace: began, spaceLeftHeld: stuck };
    },
    toggle() {
      const key = (type, code, repeat = false) => window.dispatchEvent(new KeyboardEvent(type, { code, repeat, bubbles: true }));
      fresh(); cam.position.fromArray(room(4.62, 8, 1.52)); cam.lookAt(...room(4.62, 30, 1.52));
      opts.sneak = "hold"; key("keydown", "Space"); const held = keys.has("Space"); key("keyup", "Space"); const let1 = keys.has("Space");
      opts.sneak = "toggle"; key("keydown", "Space"); key("keyup", "Space"); const stays = keys.has("Space"), sneaking = g.sneaking;
      key("keydown", "Space", true); const repeatKeeps = keys.has("Space");
      key("keydown", "Space"); key("keyup", "Space"); const off = keys.has("Space");
      opts.run = "toggle"; key("keydown", "Space"); key("keyup", "Space"); key("keydown", "ShiftLeft"); key("keyup", "ShiftLeft"); const runOn = [keys.has("ShiftLeft"), keys.has("Space")].join();
      key("keydown", "KeyW"); step(1.0, () => cam.lookAt(...room(4.62, 30, 1.52))); const running = window.__velocity.length() > 1.5;
      key("keyup", "KeyW"); step(0.8); const runLetGo = keys.has("ShiftLeft");
      opts.sneak = was.sneak; opts.run = was.run; keys.clear(); g.showTitle();
      return { pass: held && !let1 && stays && sneaking && repeatKeeps && !off && runOn === "true,false" && running && !runLetGo,
        holdHeld: held, holdReleased: let1, toggleStays: stays, sneaking, aHeldKeyDoesNotFlipIt: repeatKeeps, secondPressLetsGo: off, runOnDropsSneak: runOn, running, runLetsGoWhenYouStop: runLetGo };
    },
    // what a night leaves behind. Giving up from inside the restroom: you are out of it, its door is shut, nothing of the
    // night is in the place the title looks at. A go that ended in giving up still counts as a go. Free roam's picture
    // switches go back when you leave it.
    leftovers() {
      const E = g.errands, door = window.__door, DT2 = 1 / 60;
      const tries0 = G.tries, level0 = G.triesLevel; g.showTitle(); G.tries = 0; G.triesLevel = 0;
      g.onKey("Enter"); const t1 = G.tries, intro = [G.mode, E.props.bag.on, E.props.note.on].join();      // "begin": the intro, with the bag and the note already in the room
      g.showTitle(); const bare = Object.values(E.props.all).some((p) => p.on); g.onKey("Enter"); const t2 = G.tries;
      g.showTitle(); const at0 = g.front.state.items.findIndex((i) => /free roam/.test(i.label())); for (let i = 0; i < at0; i++) g.onKey("ArrowDown"); g.onKey("Enter"); const roam = [G.mode, E.props.bag.on, E.props.roll1.on].join();
      g.showTitle(); fresh(); const t3 = G.tries; G.tries = tries0; G.triesLevel = level0;
      E.skipTo("pee", { knowTrash: true, trashDone: true }); cam.position.fromArray(room(4.9, 34.27, 1.52)); cam.lookAt(E.at.door.x, E.at.door.y, E.at.door.z);
      step(0.3); g.onKey("KeyE"); step(2.5); const inside = [!!E.inside, door.target > 0].join();
      // lights on and off again in there (R, R): you are still sat where you were, looking where you were looking. (It
      // counted as having left, and sat you down again with your eyes pulled back to the door.)
      const dirY = () => { const v = cam.position.clone(); cam.getWorldDirection(v); return v.y; };
      window.__bench(1); cam.rotateY(-0.01); cam.rotateX(0.5); const y0 = dirY();
      window.__setRaw(true); window.__bench(1); cam.rotateY(-0.01); const litIn = window.__stall.on, wereLit = document.getElementById("hud").dataset.mode === "raw";
      window.__setRaw(false); window.__bench(1); cam.rotateY(-0.01); const rr = [window.__stall.on, litIn, Math.abs(dirY() - y0) < 0.02, wereLit || !G.rawReady].join();
      g.pause(); g.showTitle(); const after = [!!E.inside, door.target, door.angle, Object.values(E.props.all).some((p) => p.on || p.mesh.visible)].join();
      fresh(); const laid = [E.props.bag.on, E.props.note.on].join();
      // free roam: F and ] change the picture there, and it is put back on the way out
      g.showTitle(); const at = g.front.state.items.findIndex((i) => /free roam/.test(i.label())); for (let i = 0; i < at; i++) g.onKey("ArrowDown"); g.onKey("Enter");
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
      window.__tick(DT2); key("keydown", "KeyF"); key("keyup", "KeyF"); key("keydown", "BracketRight"); key("keyup", "BracketRight"); const s1 = window.__switches(), inFree = [G.mode, s1.flicker, s1.exposure > s1.base].join();
      g.onKey("Escape"); window.__tick(DT2); const s2 = window.__switches(), back = [G.mode, s2.flicker, s2.exposure === s2.base].join();
      keys.clear(); g.showTitle();
      return { pass: t1 === 1 && intro === "intro,true,true" && bare === false && t2 === 2 && roam === "free,true,true" && t3 === 2 && inside === "true,true" && rr === "true,true,true,true" && after === "false,0,0,false" && laid === "true,true" && inFree === "free,false,true" && back === "title,true,true",
        aGoCounts: t1, thingsInTheRoomDuringTheIntro: intro, titleIsBare: !bare, theNextGoIsTheSecond: t2, freeRoamHasTheThings: roam, aTestsNightIsNotAGo: t3,
        inTheRestroom: inside, stillSatThroughLightsOnAndOff: rr, theLightsDidComeOn: wereLit, afterGivingUp: after, thingsLaidOutAgain: laid, inFreeRoam: inFree, backFromIt: back };
    },
    // reduce motion and the floor's own lights (src/game/director.js): the monitors coming back after going out catch and
    // fail four times in half a second as they are; steadied they come up once. The tree blinks twice; steadied, one dip.
    steadyLights() {
      const turns = (id, at, calm) => {
        fresh(); cam.position.fromArray(room(at[0], at[1], 1.52)); const T = g.TUNE, was = T.calm; T.calm = calm;
        g.director.fire(id); const v = []; for (let i = 0; i < 150; i++) { step(1 / 60); v.push(id === "treeBlink" ? g.director.lights.tree : g.director.lights.m1); }
        T.calm = was; let n = 0, dir = 0; for (let i = 1; i < v.length; i++) { const d = Math.sign(v[i] - v[i - 1]); if (d && dir && d !== dir) n++; if (d) dir = d; }
        return [n, +Math.min(...v).toFixed(2), +v[v.length - 1].toFixed(2)];
      };
      const mon = turns("monitorsOut", [2.2, 5.3], false), monCalm = turns("monitorsOut", [2.2, 5.3], true);
      const tree = turns("treeBlink", [8.2, 18.0], false), treeCalm = turns("treeBlink", [8.2, 18.0], true);
      g.showTitle();
      return { pass: mon[0] >= 4 && monCalm[0] <= 1 && monCalm[1] < 0.05 && monCalm[2] === 1 && tree[0] >= 2 && treeCalm[0] === 1 && treeCalm[1] > 0.2 && treeCalm[1] > tree[1] && treeCalm[2] === 1,      // (as it is: two hard blinks to a tenth; steadied: one slow dip to a third)
        monitorsAsTheyAre: mon, monitorsSteadied: monCalm, treeAsItIs: tree, treeSteadied: treeCalm, read: "[turns of direction, lowest, last]" };
    },
    // raw mouse: off, the mouse is asked for the ordinary way; on, without the system's acceleration; and a browser that
    // cannot do that is asked again the ordinary way instead of being left without the mouse
    async rawMouse() {
      const c = document.querySelector("canvas"), calls = [], was0 = opts.raw, L = window.__lockInfo, keepL = { ...L };
      let cannot = false;
      c.requestPointerLock = (o) => { calls.push(o ? JSON.stringify(o) : "plain"); return o && cannot ? Promise.reject(Object.assign(new Error("no"), { name: "NotSupportedError" })) : Promise.resolve(); };
      const wait = () => new Promise((r) => setTimeout(r, 20));
      opts.raw = false; window.__lock(); await wait(); const off = calls.join("|"); calls.length = 0;
      opts.raw = true; window.__lock(); await wait(); const on = calls.join("|"); calls.length = 0;
      cannot = true; L.refused = false; window.__lock(); await wait(); const fallback = calls.join("|"), refused = L.refused;
      delete c.requestPointerLock; opts.raw = was0; Object.assign(L, keepL);
      g.showTitle(); g.front.show("controls"); const listed = g.front.state.items.some((i) => i.label().includes("raw mouse")); g.showTitle();
      const kept = cleanOptions({ raw: true }).raw === true && cleanOptions({ raw: "yes" }).raw === false;
      return { pass: off === "plain" && on === '{"unadjustedMovement":true}' && fallback === '{"unadjustedMovement":true}|plain' && refused === false && listed && kept,
        asksWhenOff: off, asksWhenOn: on, whenTheBrowserCannot: fallback, leftWithoutTheMouse: refused, onTheControlsPage: listed, kept };
    },
    // the browser will not hand over the mouse: the cursor stays, as a ring, and one line says to drag; when the lock works, neither
    drag() {
      const L = window.__lockInfo, hint = document.getElementById("g-hint"), keepL = { ...L };
      fresh(); g.voice?.clear?.(); cam.position.fromArray(room(4.62, 8, 1.52)); cam.lookAt(...room(4.62, 30, 1.52));
      L.locked = false; L.refused = false; L.asked = 0; I.state.drag = false; I.state.dragSaid = 0; document.body.classList.remove("drag");
      ui(0.1, 20); const quiet = [I.drag, document.body.classList.contains("drag")].join();
      L.refused = true; ui(0.1, 3); const ring = [I.drag, document.body.classList.contains("drag")].join(), tooSoon = I.state.dragSaid;
      ui(0.1, 12); step(0.2); const said = I.state.dragSaid, line = hint.textContent;
      // they drag, the head turns: it is never said again
      cam.rotateY(0.5); ui(0.1, 200); const afterTurning = I.state.dragSaid;
      // the arrow keys turn your head as well
      const d0 = new cam.position.constructor(); cam.getWorldDirection(d0); keys.add("ArrowLeft"); ui(0.05, 10); keys.delete("ArrowLeft"); const d1 = new cam.position.constructor(); cam.getWorldDirection(d1);
      const arrows = Math.atan2(Math.sin(Math.atan2(d1.x, d1.z) - Math.atan2(d0.x, d0.z)), Math.cos(Math.atan2(d1.x, d1.z) - Math.atan2(d0.x, d0.z)));
      // the lock works after all: the ring goes
      L.locked = true; ui(0.1, 2); const locked = [I.drag, document.body.classList.contains("drag")].join();
      Object.assign(L, keepL); I.state.drag = false; I.state.dragSaid = 0; document.body.classList.remove("drag"); g.voice?.clear?.(); g.showTitle();
      return { pass: quiet === "false,false" && ring === "true,true" && tooSoon === 0 && said === 1 && line.includes("hold the mouse button and drag") && afterTurning === 3 && arrows > 0.8 && arrows < 1.1 && locked === "false,false",
        beforeAnyRefusal: quiet, refused: ring, saidAtOnce: tooSoon, saidAfterAMoment: said, line, afterYouTurn: afterTurning, arrowLeftHalfASecond: r2(arrows), whenTheLockWorks: locked };
    },
    // the loading list: bytes where the loader gives them; a part that fails is said, with a way to try again
    loading() {
      const LD = window.__loads, keep = LD.map((l) => ({ ...l })), ready = G.ready;
      g.showTitle(); const done = g.front.text().toLowerCase().includes("begin");
      G.ready = false; LD[0].done = false; LD[0].loaded = 10e6; LD[0].total = 40e6; LD[1].done = false; LD[1].loaded = 0; LD[1].total = 0; g.front.refresh();
      const text = g.front.text().toLowerCase().replace(/\s+/g, " "), items = g.front.state.items.length;
      LD[1].failed = true; g.front.refresh(); const failed = g.front.text().toLowerCase().replace(/\s+/g, " "), retry = g.front.state.items.map((i) => i.label()).join();
      LD.forEach((l, i) => Object.assign(l, keep[i])); G.ready = ready; g.front.refresh();
      return { pass: done && text.includes("loading") && text.includes("your room") && text.includes("25%") && items === 0 && failed.includes("it did not load") && failed.includes("the hallway") && retry === "try again" && g.front.text().toLowerCase().includes("begin"),
        whenLoaded: done, whileLoading: text.slice(0, 150), failed: failed.slice(0, 110), retry };
    },
    // the first time: the brightness card, then what the game does to your eyes and ears (with reduce motion there to be
    // switched), then one quiet card, then the title; never again after that. Someone who had been through the first card
    // before there was a second gets the second alone, once.
    firstRun() {
      g.showTitle(); opts.seen = false; opts.told = false; const calm0 = opts.calm; if (calm0) { opts.calm = false; window.__picture.calm = false; }
      const shown = g.front.firstRun(), card = g.front.screen, mark = g.front.text().toLowerCase().includes("before you start");
      g.onKey("ArrowRight"); const brighter = opts.bright, applied = window.__picture.bright; g.onKey("ArrowLeft");
      const onTheWayOn = g.front.state.sel; g.onKey("Enter");
      const notice = g.front.screen, seen = opts.seen, says = g.front.text().toLowerCase(), said = says.includes("flicker") && says.includes("loud") && says.includes("reduce motion"), goOn = g.front.state.sel;
      g.onKey("ArrowUp"); g.onKey("Enter"); const steadied = [opts.calm, window.__picture.calm].join(); g.onKey("Enter"); const unsteadied = opts.calm;
      g.onKey("ArrowDown"); g.onKey("Enter"); const then = g.front.screen, told = opts.told, quiet = g.front.text().toLowerCase().includes("headphones");
      g.onKey("KeyA"); const title = g.front.screen;
      const again = g.front.firstRun();
      // (the one who had only seen the first card)
      opts.told = false; const late = g.front.firstRun(), lateCard = g.front.screen; g.onKey("Escape"); const lateThen = g.front.screen, lateTold = opts.told; g.onKey("KeyA");
      opts.seen = was.seen; opts.told = was.told; opts.bright = was.bright; window.__picture.bright = was.bright; opts.calm = calm0; window.__picture.calm = calm0; g.showTitle();
      try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); } catch { /* no storage */ }
      return { pass: shown === true && card === "calibrate" && mark && Math.abs(brighter - (was.bright + 0.05)) < 1e-6 && Math.abs(applied - brighter) < 1e-6 && onTheWayOn === 1
          && notice === "notice" && seen === true && said && goOn === 1 && steadied === "true,true" && unsteadied === false
          && then === "ready" && told === true && quiet && title === "title" && again === false && late === true && lateCard === "notice" && lateThen === "ready" && lateTold === true,
        shown, card, brighterAfterRight: brighter, appliedToThePicture: applied, notice, said, reduceMotionFromTheCard: steadied, then, seen, told, title, shownAgain: again, lateCard, lateThen };
    },
    // the records, from the title: what is stored is what is shown; every thing to be earned is there (thirteen), the ones not earned withheld; back is the
    // line you left; a controller gets in and out as well. What was really stored is put back.
    records() {
      const R = g.Records; let had = null; try { had = localStorage.getItem(R.KEY); } catch { /* no storage */ }
      const store = (o) => { try { if (o === null) localStorage.removeItem(R.KEY); else localStorage.setItem(R.KEY, typeof o === "string" ? o : JSON.stringify(o)); } catch { /* no storage */ } R.live.reload(); };
      const seed = { nights: 14, survived: 3, best: 271.4, deaths: { "anderson-stare": 6, "anderson-close": 2, bill: 4, ethan: 5 }, washed: 2, unwashed: 1, longest: 2, earned: { clean: true, twice: true, again: true } };
      const ALL = R.ACHIEVEMENTS.length;      // (thirteen since Ethan: "tiptoe")
      const text = () => g.front.text().toLowerCase().replace(/\s+/g, " ");
      const cards = () => [...document.querySelectorAll("#f-body .ach p")];
      store(seed); g.showTitle();
      const lines = g.front.state.items.map((i) => i.label()).join();
      for (let i = 0; i < 4; i++) g.onKey("ArrowDown");
      g.onKey("Enter"); const screen = g.front.screen, t = text();
      const numbers = ["nights 14", "back in bed 3", "best night 4:31", "most in a row 2", "hands washed 2 of 3", "his eyes 6", "his hands 2", "the sword 4", "the floor 5", `earned 3 of ${ALL}`].filter((s) => !t.includes(s));
      const named = cards().filter((p) => !p.classList.contains("not")).map((p) => p.querySelector("b").textContent + ": " + p.querySelector("span").textContent).join(" | ");
      const want = R.ACHIEVEMENTS.filter((a) => seed.earned[a.id]).map((a) => a.name + ": " + a.text).join(" | ");
      const withheld = cards().filter((p) => p.classList.contains("not")).length, slots = cards().length;
      const leaks = R.ACHIEVEMENTS.filter((a) => !seed.earned[a.id] && (t.includes(a.name) || t.includes(a.text))).map((a) => a.id);
      // it is all on the screen, whatever the window
      const box = document.getElementById("f-col").getBoundingClientRect(), last = cards()[slots - 1].getBoundingClientRect();
      const fits = box.top >= -1 && box.bottom <= innerHeight + 1 && last.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1;
      g.onKey("Escape"); const back = [g.front.screen, g.front.state.sel].join();
      // nothing kept at all: dashes, every one withheld, and it says so
      store(null); g.onKey("Enter"); const empty = text(), noneEarned = cards().filter((p) => p.classList.contains("not")).length;
      g.onKey("Enter"); const backByItsLine = [g.front.screen, g.front.state.sel].join();
      // a controller: down the d-pad to it, the bottom button in, the right-hand button out
      store(seed); g.showTitle(); plug(true);
      const tap = (i) => { press(i); ui(); press(i, false); ui(); };
      for (let i = 0; i < 4; i++) tap(13);
      tap(0); const padIn = g.front.screen; tap(1); const padOut = [g.front.screen, g.front.state.sel].join();
      unplug();
      store(had); g.showTitle();
      const restored = (() => { try { return localStorage.getItem(R.KEY) === had; } catch { return true; } })(), live = JSON.stringify(g.records);
      store(had);
      return { pass: lines === "begin,how to play,options,free roam,records,credits" && screen === "records" && !numbers.length && named === want && withheld === ALL - 3 && slots === ALL && ALL === 13 && !leaks.length && fits && back === "title,4"
          && empty.includes(`earned 0 of ${ALL}`) && empty.includes("nothing yet") && !/\d+ of \d+ /.test(empty.replace(`earned 0 of ${ALL}`, "")) && noneEarned === ALL && backByItsLine === "title,4"
          && padIn === "records" && padOut === "title,4" && restored && live === JSON.stringify(R.live.data),
        titleLines: lines, screen, missingNumbers: numbers, earnedShown: named, withheld, slots, namesOfTheWithheldShown: leaks, fitsTheWindow: fits, window: innerWidth + "x" + innerHeight, back, whenNothingIsKept: empty.slice(0, 140), backByItsLine, padIn, padOut, storeRestored: restored };
    },
    // the credits, from the title: the cards the ending plays, one at a time, and then the title again on the line you left. The key that chose
    // them does not end them; any key after that does, and so does a click, and so does a controller.
    titleCredits() {
      const text = () => g.front.text().toLowerCase().replace(/\s+/g, " ");
      g.showTitle();
      for (let i = 0; i < 5; i++) g.onKey("ArrowDown");
      g.onKey("Enter"); const screen = [G.mode, g.front.screen].join(), first = text();
      g.onKey("Enter"); const sameKey = g.front.screen;                              // (still inside its guard)
      const cards = new Set(), said = []; let n = 0;
      while (g.front.screen === "credits" && n++ < 60 * 90) { window.__tick(DT); cards.add(g.front.state.card); const t = text(); if (!said.includes(t)) said.push(t); }
      const secs = n * DT, after = [G.mode, g.front.screen, g.front.state.sel].join(), all = said.join(" / ");
      const open = () => { g.onKey("Enter"); g.front.state.guard = 0; window.__tick(DT); };
      open(); g.onKey("Space"); const byKey = [g.front.screen, g.front.state.sel].join();
      open(); window.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); const byClick = [g.front.screen, g.front.state.sel].join();
      plug(true); g.showTitle();
      const tap = (i) => { press(i); ui(); press(i, false); ui(); };
      for (let i = 0; i < 5; i++) tap(13);
      tap(0); const padIn = g.front.screen; g.front.state.guard = 0; tap(1); const padOut = [g.front.screen, g.front.state.sel].join();
      unplug(); g.showTitle();
      return { pass: screen === "title,credits" && /got\s*2\s*pee/.test(first) && sameKey === "credits" && cards.size >= 4 && all.includes("bigsoundbank") && all.includes("gaussian splats") && all.includes("thanks for playing")
          && secs > 8 && secs < 45 && after === "title,title,5" && byKey === "title,5" && byClick === "title,5" && padIn === "credits" && padOut === "title,5",
        screen, cards: cards.size, seconds: r2(secs), after, endedByAKey: byKey, endedByAClick: byClick, padIn, padOut };
    },
  };

  const out = {};
  for (const [name, fn] of Object.entries(tests)) {
    if (only && name !== only) continue;
    try { out[name] = await fn(); } catch (e) { out[name] = { pass: false, error: String(e && e.stack || e).slice(0, 400) }; unplug(); }
    // (The brightness case reads the drawn picture back, and in a tab that is not in front a frame can be a stale one:
    // it failed about one full run in six and passed every time it was asked again. So it is asked again, once, and
    // says so. Nothing else is: every other case is about state, not pixels.)
    if (name === "bright" && out[name] && out[name].pass === false && !out[name].error) { try { const again = await fn(); out[name] = { ...again, askedTwice: true }; } catch { /* the first answer stands */ } }
  }
  // back as it was
  for (const k of Object.keys(was)) opts[k] = was[k];
  try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); } catch { /* no storage */ }
  window.__picture.bright = was.bright; window.__picture.calm = was.calm; keys.clear(); unplug();
  if (g.mode !== "title") g.showTitle();
  out.allPass = Object.values(out).every((r) => r.pass);
  return out;
}
