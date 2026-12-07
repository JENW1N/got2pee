// A night, played. In real time, through the keyboard and the mouse.
//
//   const p = await import("/src/game/playtest.js?" + Date.now());
//   p.play({ upload: true });        // returns at once; window.__play is the run: { done, log, result, perf, sound }
//
// selftest.js and soaktest.js step the world by hand and never draw. This does neither: it presses the keys the
// page listens for and drags the mouse the page listens to, at the speed the screen refreshes, and waits for the
// night to answer. So it is the only check of the things a person actually meets: the input handlers, the frame
// rate while walking, the front end's own way into a night, and the sound as a whole (the engine's output is
// taken down while it plays, with the speakers shut off: sound.tap). The player is a careful one who knows the
// errands: the note, the bag, Anderson at the door, the trash, the locked restroom, the board, the RA, the code,
// no paper, the tree, the lift, the pee, the flush, the tap, Bill's feet under the door, out under his cut, past
// him, bed.
//
// The tab has to be the one in front: a hidden page is given a frame a second. Nothing of the night is recorded
// to the player's records. With { upload: true } and the capture server (vite.capture.config.js, port 5186) the
// sound and the log are written to debug/capture/ for tools/capture_ears.py to listen to.
//
// { pad: true } plays the same night on a controller instead: the page is handed a pad (navigator.getGamepads) whose
// sticks and buttons are this player's thumbs, and no key or mouse event is sent at all. The left stick walks (half of
// it creeps, once, in your room), the right stick looks at a rate, A uses, B leaves the restroom, the trigger runs.
import { PAD } from "./pad.js";
const r2 = (x) => +x.toFixed(2), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const KEYNAME = { KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", KeyE: "e", ShiftLeft: "Shift", Space: " ", Enter: "Enter", Escape: "Escape" };

export function play(o = {}) {
  const g = window.__game, G = g.G, T = g.TUNE, cam = window.__camera, room = window.__room, E = g.errands, X = E.X, at = E.at, canvas = document.querySelector("canvas");
  const V3 = cam.position.constructor, EU = cam.rotation.constructor, eu = new EU(0, 0, 0, "YXZ");
  const R = window.__play = { done: false, log: [], result: null, perf: null, sound: null, started: performance.now(), hiddenAtStart: document.hidden };
  const uv = (p = cam.position) => window.__uv(p);
  const frame = () => new Promise((r) => requestAnimationFrame(r)), sleep = (s) => { padRest(); return new Promise((r) => setTimeout(r, s * 1000)); };
  const now = () => (performance.now() - R.started) / 1000;
  let tap = null;
  const mark = (what, extra = {}) => { R.log.push({ what, t: r2(now()), sound: tap ? r2(tap.seconds) : null, night: r2(G.t), at: uv().map(r2), noise: r2(G.noise), anderson: G.and.state, ...extra }); };
  const playing = () => G.mode === "play";
  class Over extends Error {}
  const alive = () => { if (!playing()) throw new Over(G.mode === "won" ? "back in bed" : G.mode); if (now() > (o.limit ?? 900)) throw new Over("out of time"); };

  // ---- a controller, as the page gets one (o.pad): what is "held" is turned into sticks and buttons once a frame
  const down = new Set();
  const fake = !o.pad ? null : {
    id: "playtest pad (STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], rumbles: 0,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: { playEffect: () => { fake.rumbles++; return Promise.resolve("complete"); } },
  };
  const TH = { lx: 0, ly: 0, looked: false, pulse: new Set(), creep: false };      // this player's thumbs
  if (fake) Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [fake, null, null, null] });
  const padApply = () => {
    if (!fake) return;
    const has = (c) => down.has(c), inside = !!X.inside, btn = (i, on) => { fake.buttons[i].pressed = !!on; fake.buttons[i].value = on ? 1 : 0; };
    const x = (has("KeyD") ? 1 : 0) - (has("KeyA") ? 1 : 0), y = (has("KeyS") && !inside ? 1 : 0) - (has("KeyW") ? 1 : 0), m = Math.hypot(x, y) || 1, far = TH.creep ? 0.45 : 1;
    fake.axes[0] = x / m * far; fake.axes[1] = y / m * far; fake.axes[2] = TH.lx; fake.axes[3] = TH.ly;
    btn(0, has("KeyE") || TH.pulse.has(0)); btn(1, (inside && has("KeyS")) || has("Space")); btn(3, has("Tab")); btn(7, has("ShiftLeft")); btn(9, TH.pulse.has(9));
    fake.timestamp = performance.now();
  };
  const padRest = () => { if (fake) { TH.lx = 0; TH.ly = 0; padApply(); } };      // (thumb off the right stick: nothing is asking you to look anywhere)
  // ---- the keyboard and the mouse, as the page gets them
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: KEYNAME[code] ?? code, bubbles: true, cancelable: true }));
  const hold = (...codes) => {
    if (fake) { down.clear(); for (const c of codes) down.add(c); padApply(); return; }
    for (const c of [...down]) if (!codes.includes(c)) { key("keyup", c); down.delete(c); } for (const c of codes) if (!down.has(c)) { key("keydown", c); down.add(c); }
  };
  const press = async (code) => {
    if (fake) { const i = code === "Escape" ? 9 : 0; TH.lx = 0; TH.ly = 0; padApply(); await frame(); TH.pulse.add(i); padApply(); await frame(); await frame(); TH.pulse.delete(i); padApply(); await frame(); return; }
    key("keydown", code); await frame(); await frame(); key("keyup", code);
  };
  const mouse = (type, target, init = {}) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: innerWidth / 2, clientY: innerHeight / 2, ...init }));
  let dragging = false;
  const grab = () => { if (!dragging && !fake) { mouse("mousedown", canvas); dragging = true; } };
  const letGo = () => { if (dragging) { mouse("mouseup", window); dragging = false; } };
  // how far your eyes are from a point (yaw, pitch), and a drag of the mouse that takes them part of the way there
  const off = (p) => { eu.setFromQuaternion(cam.quaternion); const dx = p.x - cam.position.x, dy = p.y - cam.position.y, dz = p.z - cam.position.z; return [wrap(Math.atan2(-dx, -dz) - eu.y), Math.atan2(dy, Math.hypot(dx, dz)) - eu.x]; };
  const turn = (p, dt, tau = 0.09) => {
    if (fake) {
      // the right stick: pushed as far as it takes to turn at the rate that closes the gap (pad.js turns at travel ^ PAD.curve)
      const [ey, ep] = off(p), k = 1 - Math.exp(-dt / tau), s = g.opts.stick ?? 1, d = Math.max(dt, 1e-3);
      const ax = ey * k / d / (PAD.yaw * s), ay = ep * k / d / (PAD.pitch * s), M = Math.hypot(ax, ay);
      if (M < 1e-4) { TH.lx = 0; TH.ly = 0; } else { const mm = Math.pow(Math.min(M, 1), 1 / PAD.curve), raw = PAD.dead + mm * (1 - PAD.dead); TH.lx = -ax / M * raw; TH.ly = -ay / M * raw * (g.opts.invert ? -1 : 1); }
      TH.looked = true; padApply();
      return Math.hypot(ey, ep);
    }
    grab();
    const [ey, ep] = off(p), k = 1 - Math.exp(-dt / tau), per = 0.0022 * (g.opts.sens ?? 1);
    const mx = -(ey * k) / per, my = -(ep * k) / per * (g.opts.invert ? -1 : 1);
    if (Math.abs(mx) + Math.abs(my) > 0.3) window.dispatchEvent(new MouseEvent("mousemove", { movementX: mx, movementY: my, bubbles: true }));
    return Math.hypot(ey, ep);
  };
  const point = (u, v, y = 1.45) => new V3(...room(u, v, y));
  let last = performance.now();
  const tick = async () => {
    if (fake) { if (!TH.looked) { TH.lx = 0; TH.ly = 0; } TH.looked = false; padApply(); }      // (a frame in which nothing asked for a look: the stick is let go)
    await frame(); const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000); last = t; return dt;
  };
  // for `seconds`, or until each(dt) returns false
  const during = async (seconds, each) => { const t0 = performance.now(); while (performance.now() - t0 < seconds * 1000) { const dt = await tick(); alive(); if (each && each(dt) === false) return false; } return true; };
  const look = (p, seconds, tau) => during(seconds, (dt) => { turn(p, dt, tau); });
  const quiet = async (below = 0.05) => { if (G.noise <= below) return; hold(); mark("standing still for quiet"); await during(30, () => G.noise > below); };
  async function walkTo(u, v, w = {}) {
    const p = point(u, v), t0 = performance.now(); let stuck = 0, from = uv();
    for (;;) {
      const dt = await tick(); alive();
      const [pu, pv] = uv(), d = Math.hypot(u - pu, v - pv);
      if (d < (w.near ?? 0.2)) break;
      if (w.quiet && G.noise > (w.limit ?? 0.6)) { await quiet(); continue; }
      const err = turn(p, dt, 0.07);
      // (Ethan's floor, the lift lobby and its mouth: he hears a footstep, so while he lies still this player creeps there)
      const lying = !G.eth || G.eth.state === "nest" || G.eth.state === "return" || G.eth.state === "away";
      // (...and does not step onto it while he is up and at its edge: waits in the corridor until he has given up)
      if (u > 5.2 && pu <= 5.25 && G.eth && G.eth.state !== "nest" && G.eth.state !== "away") { hold(); if (!w.waited) { w.waited = true; mark("waiting for ethan to lie still", { state: G.eth.state }); } continue; }
      // (on the way in, from wherever he would hear a walk: with the bag in hand that is well out in the corridor. Walking
      // past his lobby this player walks: he hears the bag, hisses, and cannot reach the corridor.)
      const eh = G.eth && !window.__ethan().hidden ? window.__ethan().headWorld() : null;
      const earshot = !!eh && Math.hypot(eh.x - cam.position.x, eh.z - cam.position.z) < T.ethHearWalk * (X.carrying ? T.ethHearBag : 1) + 0.4;
      const creep = !w.run && lying && (pu > 5.2 || (u > 5.2 && earshot));
      hold(...(err < 0.5 ? ["KeyW", ...(w.run ? ["ShiftLeft"] : []), ...(creep ? ["Space"] : [])] : []));
      if ((stuck += dt) > 2) { const here = uv(); if (Math.hypot(here[0] - from[0], here[1] - from[1]) < 0.1) { mark("stuck", { to: [u, v] }); hold("KeyA"); await sleep(0.4); hold(); } from = here; stuck = 0; }
      if (performance.now() - t0 > (w.max ?? 90) * 1000) { mark("gave up walking", { to: [u, v] }); break; }
    }
    hold();
  }
  // The way into the lobby keeps to the lifts' side of it, wide of his corner. Something that wakes him while you are in
  // there (the lift's doors, the bag put down) is answered by walking straight out, by whichever side of the mouth the
  // watcher is not standing at.
  const IN = [[4.62, 17.8], [6.6, 17.6]];
  async function fleeLobby() {
    if (uv()[0] < 5.2 || !G.eth || G.eth.state === "nest" || G.eth.state === "return" || G.eth.state === "away") return;
    const a = window.__anderson(), h = G.and.state !== "away" && a && !a.hidden ? uv(a.anim.root.pos)[1] : null, near = h !== null && Math.abs(h - 18.68) < 2.7;
    const side = near ? (h >= 18.68 ? 17.7 : 19.65) : 17.75;
    mark("ethan is up: out", { state: G.eth.state, side });
    await walkTo(6.3, side); await walkTo(4.62, near ? side - Math.sign(h - side) * 0.4 : 17.9);
    mark("out of the lobby", { ethan: G.eth.state, mode: G.mode });
  }
  // eyes on it, then E (or, once, the left button: a click that is not a drag)
  async function use(p, w = {}) {
    let ok = 0;
    for (let i = 0; i < 400 && ok < 4; i++) { const dt = await tick(); alive(); ok = turn(p, dt, 0.06) < 0.035 ? ok + 1 : 0; }
    if (w.click && !fake) { letGo(); await frame(); mouse("mousedown", canvas); dragging = true; await sleep(0.07); letGo(); } else await press("KeyE");
    await sleep(0.2);
  }
  const him = () => { try { return window.__anderson().eyeWorld(); } catch { return null; } };
  async function stareOff() {
    await during(60, (dt) => { turn(point(0, 5.3), dt); return window.__anderson().anim.peeking !== "hold"; });
    mark("anderson: his head is round the door"); await sleep(0.25);
    await during(8, (dt) => { const p = him(); if (p) turn(p, dt, 0.06); return G.and.state === "door"; });
    mark("anderson: gone", { stare: r2(G.stare) }); await look(point(0, 5.3), 2);
  }
  async function ritual() {
    mark("anderson: to the door");
    await walkTo(4.62, 5.28, { quiet: true }); await walkTo(2.6, 5.3, { quiet: true });
    await during(60, (dt) => { turn(point(0, 5.3), dt); return window.__anderson().anim.peeking !== "hold"; });
    mark("anderson: his head is round the door");
    await sleep(0.25);                                    // (a person sees it, then looks)
    const t0 = now();
    await during(8, (dt) => { const p = him(); if (p) turn(p, dt, 0.06); return G.and.state === "door"; });
    mark("anderson: gone", { seconds: r2(now() - t0), stare: r2(G.stare) });
    await look(point(0, 5.3), 2.5);
  }

  // the front end's own way in (a later night is asked for by its level: 1 = the lift, 2 = closed for cleaning)
  async function begin() {
    g.scripted = true; g.front.show("title"); if (o.level) g.setLevel(o.level); await sleep(0.6);
    await press("Enter");
    tap = g.sound.tap?.({ mute: o.mute !== false }) ?? null; R.sound = { tapped: !!tap, context: g.sound.context?.state ?? null };
    mark("begin pressed", { mode: G.mode });
    const t0 = performance.now(); while (!playing() && performance.now() - t0 < 40000) await frame();
    if (window.__perf) { window.__perf.moving.fill(0); window.__perf.still.fill(0); window.__perf.worst.length = 0; }
    mark("awake"); alive(); last = performance.now();
  }
  async function night() {
    await begin();
    await look(point(0.15, 6.05, 1.2), 2.5);              // the monitors, while the first lines are said
    // ---- the room: the note (with a click), the bag
    if (fake) {                                           // (half the stick is a creep: the first steps of the night are taken that way)
      TH.creep = true; let crept = 0, n = 0; const from = uv();
      await during(1.6, (dt) => { turn(point(2.6, 5.3), dt, 0.07); hold("KeyW"); n++; if (G.sneak) crept++; }); hold(); TH.creep = false;
      const here = uv(); R.pad = { ...(R.pad ?? {}), creptFrames: crept, ofFrames: n, creptMetres: r2(Math.hypot(here[0] - from[0], here[1] - from[1])), legend: (document.querySelector("#hud")?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 160) };
      mark("crept on half a stick", R.pad);
    }
    await walkTo(2.6, 5.3); await use(at.note, { click: true }); mark("note", { known: X.knowTrash }); await during(2.2);
    await use(X.bagAt); mark("bag", { carrying: X.carrying });
    await ritual();
    // ---- the corridor: trash, the locked door, the board, the RA
    await walkTo(4.62, 5.28, { quiet: true }); mark("into the corridor");
    await walkTo(4.9, 29.63, { quiet: true }); await use(at.trash); mark("trash", { done: X.trashDone }); await during(1.5);
    await walkTo(4.9, 34.27, { quiet: true }); await use(at.door); mark("locked", { step: X.step });
    await during(9, (dt) => { turn(at.board, dt); return X.step === "board"; }); mark("board read", { step: X.step });
    await walkTo(5.0, 36.4, { quiet: true }); await quiet(0.01);
    for (let i = 0; i < 3; i++) { await use(at.ra); mark("knock " + (i + 1)); await look(at.ra, 1.0); }
    await during(5, (dt) => { turn(at.ra, dt); return !X.slipOut; });
    await use(at.slip); mark("slip", { step: X.step }); await during(2);
    // ---- the code, and no paper
    await quiet(); await walkTo(4.9, 34.27, { quiet: true }); await use(at.door); mark("in: no paper", { inside: !!X.inside });
    letGo(); await during(14, () => !!X.inside); mark("out: no paper", { step: X.step });
    // ---- the lobby: the roll, and the lift
    await walkTo(...IN[0], { quiet: true }); await walkTo(...IN[1], { quiet: true }); mark("in the lobby", { ethan: G.eth?.state, sneaking: g.sneaking });
    await walkTo(9.3, 17.0, { quiet: true }); await use(at.roll); mark("roll", { has: X.hasRoll, ethan: G.eth?.state });
    const lift = window.__lift;
    if (lift) {
      // The lift comes on its own once you are on your way out with the roll (src/game/director.js), and its doors wake
      // the one on the floor. So: most of the way to the mouth, wait for it, watch it open, and when he hisses, walk out.
      await walkTo(7.3, 17.55, { quiet: true });
      await during(14, (dt) => { turn(lift.mouth(), dt, 0.25); return g.director.playing !== "liftCome"; });
      if (g.director.playing === "liftCome") {
        mark("lift: coming");
        await during(10, (dt) => { turn(lift.mouth(), dt, 0.12); return g.director.playing === "liftCome" && (!G.eth || G.eth.state === "nest" || G.eth.state === "away"); });
        mark("lift: open", { ethan: G.eth?.state });
      } else mark("lift: did not come");
      await fleeLobby();
    }
    // He waits at the mouth of the lobby, on the far side of you, and will not move for you: out by the other side of
    // it, clear of his hands, and home to be rid of him before the long walk to the restroom.
    const a = window.__anderson(), his = G.and.state !== "away" && a && !a.hidden ? uv(a.anim.root.pos) : null;
    const out = his && Math.abs(his[1] - 18.68) < 2.6 ? (his[1] >= 18.68 ? 17.7 : 19.65) : 18.68;
    if (his) mark("anderson is at the mouth", { his: his.map(r2), out });
    if (uv()[0] > 5.4) {                                      // (not already out: the lift's doors may have sent you)
      await walkTo(6.9, 17.9, { quiet: true });               // (wide of Ethan's corner, whichever side of the mouth is next)
      await walkTo(6.3, out, { quiet: true }); await walkTo(4.62, his ? out - Math.sign(his[1] - out) * 0.4 : out, { quiet: true });
    }
    mark("out of the lobby", { ethan: G.eth?.state, woken: G.eth?.woken });
    if (G.and.state !== "away") { await walkTo(4.62, 6.5, { quiet: true }); await ritual(); await walkTo(4.62, 5.28, { quiet: true }); }
    // ---- the restroom
    await walkTo(4.9, 34.27, { quiet: true });
    await finale();
  }
  // the door of the restroom to your bed: the same on every night
  async function finale() {
    await use(at.door); mark("in: the restroom", { inside: !!X.inside });
    letGo(); await during(2.2);
    hold("KeyE"); await during(T.peeTime + 5, () => !X.peed); hold(); mark("peed", { peed: X.peed });
    await during(1.2); await press("KeyE"); mark("flush", { flushed: X.flushed, bill: G.bill.state });
    await during(1.5); await press("KeyE"); mark("tap on");
    await during(T.washTime + 1.5, () => !X.washed); mark("washed", { washed: X.washed, feet: r2(E.stall.feet) });
    // you turn back to the door, and watch the light under it
    const doorIn = () => window.__stall.room.localToWorld(new V3(0, 0.25, -2.0));
    await during(12, (dt) => { turn(doorIn(), dt, 0.2); return E.stall.feet < 0.99; }); mark("his feet are in the light", { feet: r2(E.stall.feet), words: E.dom.read.innerText });
    await look(doorIn(), 1.6, 0.2);
    // ---- out, under his cut, past him, home
    letGo(); hold("KeyS"); mark("leaving");
    await during(1.0, () => !!X.inside);
    await during(7, () => !(G.bill.misses >= 1)); mark("he missed", { misses: G.bill.misses, swings: G.bill.swings });
    await sleep(0.25); hold();                               // (a person sees the blade hit the floor, then goes)
    await walkTo(4.62, 8, { run: true, near: 0.6, max: 40 }); mark("past him", { passes: G.bill.passes, blocks: G.bill.blocks });
    await walkTo(4.62, 5.28, { run: true }); await walkTo(2.6, 5.3, { run: true }); await walkTo(-0.2, 4.75);
    // (he stands at your door a while: "not while he is out there." Lie down when he has gone.)
    mark("at the bed", { bill: G.bill.state });
    for (let i = 0; i < 60 && playing(); i++) {
      if (G.and.state === "door") { mark("anderson: at the door again"); await stareOff(); }       // "not with him at the door."
      await use(at.bed); if (!playing()) break; await look(at.bed, 1.2);
    }
    mark("bed", { mode: G.mode });
  }

  // ---- a later night (errands.js CHAINS), played the way selftest.js `laterNight` plays it: every leg up the corridor is
  // begun with Anderson gone, given up if he appears ahead of you while you are short of the far end, and begun again
  // from your door once he has been sent off; the way home is always yours.
  async function later() {
    await begin();
    const out = () => G.and.state !== "away", hisV = () => uv(window.__anderson().anim.root.pos)[1], lim = () => (X.carrying ? 0.72 : 0.6);      // (with the bag: under 0.8, because a hiss from the lobby adds a fifth to the line)
    const W = (u, v) => walkTo(u, v, { quiet: true, limit: lim() });
    const leaveLobby = async () => {
      if (uv()[0] < 5.4) return;
      const h = out() ? hisV() : null, side = h !== null && Math.abs(h - 18.68) < 2.7 ? (h >= 18.68 ? 17.7 : 19.65) : 18.68;
      if (uv()[0] > 7.3) await W(6.9, 17.9);                   // (wide of Ethan's corner)
      await W(6.3, side); await W(4.62, h !== null && side !== 18.68 ? side - Math.sign(h - side) * 0.4 : side);
    };
    const home = async () => { mark("home, to be rid of him"); await leaveLobby(); await W(4.62, 5.28); await W(2.6, 5.3); if (playing() && out()) await stareOff(); };
    const leg = async (u, v) => {                          // false = given up: he is out, and ahead of you
      const p = point(u, v), t0 = performance.now();
      for (;;) {
        const dt = await tick(); alive();
        const [pu, pv] = uv();
        if (Math.hypot(u - pu, v - pv) < 0.2) { hold(); return true; }
        if (out() && pv < 27.4 && hisV() > pv) { hold(); return false; }
        if (performance.now() - t0 > 120000) { hold(); mark("gave up a leg", { to: [u, v] }); return false; }
        if (G.noise > lim()) { await quiet(); continue; }
        hold(...(turn(p, dt, 0.07) < 0.5 ? ["KeyW"] : []));
      }
    };
    const up = async (u, v, lobby = false) => {
      for (let n = 0; n < 6 && playing(); n++) {
        const [pu, pv] = uv(), there = lobby ? pu > 5.4 : pv > 27.4 && pu > 3.9;
        if (out() && !there) await home();
        if (uv()[0] < 3.9) await W(4.62, 5.28);
        const legs = lobby ? (uv()[0] > 5.4 ? [[u, v]] : [...IN, [u, v]]) : [[4.62, v], [u, v]];
        let all = true; for (const [a, b] of legs) if (!(await leg(a, b))) { all = false; break; }
        if (all) return true;
        mark("turned back: he is ahead");
      }
      return false;
    };
    const down = async (u, v) => { await leaveLobby(); await W(4.62, v); await W(u, v); };
    const toLift = async () => { if (uv()[1] > 20) { await down(...IN[0]); await W(...IN[1]); await W(at.liftStand[0], at.liftStand[1]); } else await up(at.liftStand[0], at.liftStand[1], true); };
    mark("the night", { kind: X.night, level: g.level });
    await look(point(0.15, 6.05, 1.2), 2.5);
    await walkTo(2.6, 5.3); await use(at.note, { click: true }); mark("note", { known: X.knowTrash }); await during(2.2);
    await use(X.bagAt); mark("bag", { carrying: X.carrying });
    await ritual();
    // ---- the trash, wherever it goes tonight
    if (X.night === 2) {
      await up(4.9, 29.0); await use(at.closed); mark("closed: read", { knows: X.knowClosed }); await during(2.5);
      await down(...IN[0]); await W(...IN[1]); await W(at.liftStand[0], at.liftStand[1]); await quiet(0.2);
      await use(at.liftBagAim); mark("bag left by the lift", { done: X.trashDone, ethan: G.eth?.state }); await fleeLobby();      // (put down in his lobby: he hears it)
    } else { await up(4.9, 29.63); await use(at.trash); mark("trash", { done: X.trashDone }); await during(1.5); }
    // ---- the chain, a step at a time, from what the night says is next
    for (let guard = 0; guard < 30 && playing() && X.step !== "pee" && X.step !== "bed"; guard++) {
      const step = X.step;
      if (step === "go") { await up(4.9, 34.27); await use(at.door); mark("locked", { step: X.step }); await during(2.5); }
      else if (step === "board") { await up(4.9, 34.27); await during(9, (dt) => { turn(at.board, dt); return X.step === "board"; }); mark("board read", { step: X.step }); }
      else if (step === "part2") { await down(4.9, 29.0); await use(at.closed); mark("closed: read again", { step: X.step }); await during(2.5); }
      else if (step === "lift") {
        await toLift(); await quiet(0.2); await use(at.lift); mark("lift: called", { busy: X.liftBusy });
        await during(T.liftWait + 4, (dt) => { turn(at.liftSlip, dt, 0.25); return !X.liftOpen; }); mark("lift: open", { open: X.liftOpen });
        await use(at.liftSlip); mark("lift: the slip", { step: X.step, ethan: G.eth?.state }); await fleeLobby();      // (its doors woke him: the slip, and out)
      }
      else if (step === "ra") {
        await up(5.0, 36.4); await quiet(0.01);
        for (let i = 0; i < 3; i++) { await use(at.ra); mark("knock " + (i + 1)); await look(at.ra, 1.0); }
        await during(5, (dt) => { turn(at.ra, dt); return !X.slipOut; }); await use(at.slip); mark("slip", { step: X.step }); await during(2.5);
      }
      else if (step === "code") {
        await quiet(); if (uv()[1] > 30 && uv()[0] > 3.9 && uv()[0] < 5.4) await W(4.9, 34.27); else await up(4.9, 34.27);
        await use(at.door); mark("in: no paper", { inside: !!X.inside }); letGo(); await during(14, () => !!X.inside); mark("out: no paper", { step: X.step });
      }
      else if (step === "tp") { if (uv()[1] > 20) { await down(...IN[0]); await W(...IN[1]); await W(9.3, 17.0); } else await up(9.3, 17.0, true); await use(at.roll); mark("roll", { has: X.hasRoll }); await during(1.5); }
      else if (step === "home") { await down(4.62, 5.28); await W(2.6, 5.3); await walkTo(0.95, 5.75); await use(at.deskRoll); mark("roll from the desk", { has: X.hasRoll }); await walkTo(2.6, 5.3); if (out()) await stareOff(); }
      else { mark("a step this player does not know", { step }); break; }
    }
    await up(4.9, 34.27);
    await finale();
  }

  (async () => {
    let end = "finished";
    try { await (o.level ? later() : night()); } catch (e) { end = e instanceof Over ? e.message : "threw: " + String(e && e.stack || e).slice(0, 400); }
    hold(); letGo();
    if (fake) { padRest(); R.pad = { ...(R.pad ?? {}), rumbles: fake.rumbles, sent: window.__iface?.pad?.state?.sent?.length ?? null }; try { window.__iface?.setDevice?.("keys"); } catch { /* fine */ } await frame(); await frame(); delete navigator.getGamepads; }
    mark("the night is over", { end, mode: G.mode, cause: G.cause });
    await sleep(o.tail ?? 7);                              // the card, and whatever the night's end sounds like
    const P = window.__perf, sum = (a) => a.reduce((x, y) => x + y, 0);
    if (P) {
      const pct = (a, from) => +(100 * sum(a.slice(from)) / Math.max(1, sum(a))).toFixed(3);
      R.perf = { edges: P.edges, moving: P.moving.slice(), still: P.still.slice(), movingFrames: sum(P.moving), stillFrames: sum(P.still),
        movingOver12ms: pct(P.moving, 4), movingOver25ms: pct(P.moving, 6), stillOver25ms: pct(P.still, 6), worst: P.worst.slice(-40), film: window.__film?.stats?.() ?? null, size: [innerWidth, innerHeight] };
    }
    R.result = { end, mode: G.mode, cause: G.cause, nightSeconds: r2(G.t), realSeconds: r2(now()), step: X.step, peed: X.peed, washed: X.washed, billMisses: G.bill.misses, billPasses: G.bill.passes, hidden: document.hidden };
    let wav = null;
    if (tap) {
      const cap = tap.stop(), half = cap.rate >= 44100, n = half ? cap.samples.length >> 1 : cap.samples.length, rate = half ? cap.rate / 2 : cap.rate;
      const pcm = new Int16Array(n); let peak = 0, clipped = 0;
      for (let i = 0; i < n; i++) { const x = half ? (cap.samples[2 * i] + cap.samples[2 * i + 1]) * 0.5 : cap.samples[i]; const a = Math.abs(x); if (a > peak) peak = a; if (a > 0.985) clipped++; pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x * 32767))); }
      const head = new DataView(new ArrayBuffer(44)), str = (at_, s) => { for (let i = 0; i < s.length; i++) head.setUint8(at_ + i, s.charCodeAt(i)); };
      str(0, "RIFF"); head.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
      head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); str(36, "data"); head.setUint32(40, n * 2, true);
      wav = new Blob([head, pcm], { type: "audio/wav" });
      R.sound = { ...R.sound, seconds: r2(n / rate), rate, peak: +peak.toFixed(3), clippedSamples: clipped };
    }
    if (o.upload) {
      try {
        const name = o.name ?? "night";
        if (wav) R.sound.saved = await (await fetch("/__capture/" + name + ".wav", { method: "POST", body: wav })).json();
        R.saved = await (await fetch("/__capture/" + name + ".json", { method: "POST", body: JSON.stringify({ log: R.log, result: R.result, perf: R.perf, sound: R.sound }, null, 1) })).json();
      } catch (e) { R.uploadError = String(e).slice(0, 200); }
    }
    R.done = true;
  })();
  return R;
}
