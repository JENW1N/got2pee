// A soak: somebody who does not know what they are doing plays the game for hours.
//
//   const s = await import("/src/game/soaktest.js?" + Date.now());
//   s.start({ minutes: 60, seed: 1 });      // simulated minutes; runs in slices so the page stays alive
//   s.start({ minutes: 300, careful: 0.7, later: 1 });      // every night a later one (other errands: src/game/errands.js CHAINS), most of them handed to the careful player
//   window.__soak                           // { done, minutes, nights, ends, anomalies: [...] } while it runs and after
//
// The scripted cases in selftest.js each check one thing that is meant to happen. This checks the opposite: that
// nothing happens which never should, whatever is done. A player made of a random number generator walks, runs,
// sneaks, stares, looks away, presses E at everything, stands in doorways, pushes into walls and into Bill, starts
// nights part-way through the errands, and is killed a great many times. Every tick is checked:
//
//   - nothing throws; every number that matters is a number (you, him, the other one, the noise line, the picture)
//   - you are somewhere in the building, and you do not move while you are in the restroom
//   - the night is in a state it knows, and does not sit in "being caught" for ever
//   - the restroom is drawn only while you are in it; you are in it only while the night is being played
//   - Bill is in the world exactly when the rules say he is, and you are never standing inside him
//   - the noise line and the stare stay between nothing and full; the night's clock only goes forward
//   - the restroom door is open only while you are in there, and the black you pass through is gone once you are out
//   - nothing on the screen ever reads "undefined" or "NaN"
//   - there is one trash bag: in your hand or in the world, never both
//   - Bill's middle is on the building's floor, not inside the wall between the corridor and the lift lobby
//   - neither of them is somewhere else on the next tick: Bill's feet do not jump (they did, 63 cm, when he stopped
//     mid-stride or began a cut), Anderson's head does not go from one shoulder to the other (it did, 179 degrees,
//     when you crossed behind him). Being put somewhere by the rules is not a jump; what he does from there is.
//   - Esc at any moment (mid-cut, mid-flush, being caught) holds the night exactly where it was: no time passes, nothing
//     moves, a click on the menu is not a click on the world; and it goes on from there
//
// And one thing that is about the whole night, not a tick: no mess can be made that a careful player could not
// finish from. On half the nights the random player is stopped part-way, the two who can hurt you are taken out of
// the world, and a player who knows every errand takes over from wherever things were left (the bag wherever it was
// dropped, the door half tried, the knocks half made). If that player cannot get back into bed, it is a softlock.
//
// It steps the world at 60 Hz through window.__tick without drawing, like selftest.js, and like it records nothing.
import { twistAngle, Y } from "../creatures/rig.js";
const DT = 1 / 60;

export function start(o = {}) {
  const g = window.__game, G = g.G, T = g.TUNE, cam = window.__camera, keys = window.__keys, room = window.__room, E = g.errands, X = E.X, at = E.at;
  const uv = (p = cam.position) => window.__uv(p);
  let seed = (o.seed ?? 1) >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pickOf = (a) => a[Math.floor(rnd() * a.length)], between = (a, b) => a + (b - a) * rnd();
  const S = window.__soak = { done: false, seconds: 0, minutes: 0, nights: 0, ends: {}, steps: {}, inside: 0, flushes: 0, billMet: 0, anomalies: [], kinds: {}, footMost: 0, headMost: 0, want: (o.minutes ?? 30) * 60, seed: o.seed ?? 1, started: performance.now() };
  const recent = [];
  const anomaly = (kind, detail = {}) => {
    S.kinds[kind] = (S.kinds[kind] ?? 0) + 1;
    if (S.kinds[kind] > 3 || S.anomalies.length >= 40) return;                 // the first few of each are the useful ones
    let where = null; try { where = uv().map((x) => +x.toFixed(2)); } catch { /* that is the anomaly */ }
    S.anomalies.push({ kind, night: S.nights, t: +G.t.toFixed(2), mode: G.mode, step: X.step, inside: X.inside ? X.inside.sub : null, at: where, bill: G.bill.state, and: G.and.state, ...detail, lately: recent.slice(-6) });
  };
  const fin = (...xs) => xs.every((x) => Number.isFinite(x));

  // where things are, for somebody trying to do the errands badly
  const P = {
    bed: [0.6, 4.6], desk: [1.0, 6.2], roomDoor: [3.3, 5.25], hallHome: [4.62, 5.3], hallA: [4.62, 11], lobbyMouth: [4.62, 18.7], lobby: [8.4, 18.4], tree: [9.3, 17.1],
    hallB: [4.62, 26], trash: [4.9, 29.6], rest: [4.9, 34.27], board: [4.45, 35.2], ra: [4.7, 37.2], end: [4.62, 38.5], wallA: [3.2, 20], wallB: [6.6, 30],
  };
  const GOAL = { go: "rest", board: "board", ra: "ra", code: "rest", tp: "tree", pee: "rest", bed: "bed", lift: "liftFront", home: "deskSide", part2: "trashWall" };
  const AIM = { rest: "door", board: "board", ra: "ra", tree: "roll", bed: "bed", trash: "trash", roomDoor: "note", desk: "bag", liftFront: "lift", deskSide: "deskRoll", trashWall: "closed" };
  if (at.liftStand) Object.assign(P, { liftFront: at.liftStand.slice(), deskSide: [0.95, 5.75], trashWall: [4.9, 29.0] });      // (places only later nights use: src/game/errands.js CHAINS)
  const face = (u, v, y = 1.4) => cam.lookAt(...room(u, v, y));
  const aim = (p) => cam.lookAt(p.x, p.y, p.z);
  const hold = (...c) => { keys.clear(); for (const k of c) keys.add(k); };
  const pace = () => (rnd() < 0.25 ? ["ShiftLeft"] : rnd() < 0.25 ? ["Space"] : []);

  // one thing to do, for a while: returns a function called every tick, which returns false when it is over
  function decide() {
    const r = rnd(), [pu, pv] = uv(), goal = GOAL[X.step] ?? "rest";
    if (X.inside) {
      // in the restroom: hold E, tap E, try to walk, try to leave, look about, do nothing
      const what = pickOf(["hold", "hold", "tap", "walk", "leave", "look", "wait"]), n = Math.floor(between(20, 600));
      recent.push("in:" + what);
      let i = 0;
      return () => {
        if (what === "hold") hold("KeyE"); else if (what === "walk") hold(pickOf(["KeyW", "KeyA", "KeyD"])); else if (what === "leave" && X.inside && X.inside.sub !== "go" && X.inside.sub !== "in") hold("KeyS"); else hold();
        if (what === "tap" && i % 30 === 0) g.onKey("KeyE");
        if (what === "look") cam.rotateY(0.02);
        return ++i < n;
      };
    }
    if (r < 0.5) {
      // go where the errand is, by a straight line and with whatever gait comes to mind; press E at it on arrival
      const name = rnd() < 0.8 ? goal : pickOf(Object.keys(P)), [tu, tv] = P[name], gait = pace(), n = Math.floor(between(120, 1500)), target = at[AIM[name]];
      recent.push("go:" + name + (gait[0] ? "/" + gait[0] : ""));
      let i = 0, pressed = 0;
      return () => {
        const [u, v] = uv(), d = Math.hypot(tu - u, tv - v);
        if (d < 0.45) {
          hold(); if (target) aim(target);
          if (pressed < 4 && i % 25 === 0) { g.onKey("KeyE"); pressed++; }
          if (name === "board") hold();                                   // (the board is read by standing at it)
          return ++i < n && pressed < 4;
        }
        // the corridor is a strip: line up with it before going along it, the way legs do
        const inHall = u > 4.0 && u < 5.3, wantHall = tu > 4.0 && tu < 5.3;
        if (!inHall && wantHall && Math.abs(v - 5.25) > 0.5 && u < 4.0) face(P.roomDoor[0] + 1.2, 5.25); else if (inHall && !wantHall && Math.abs(v - (tu < 4 ? 5.25 : 18.7)) > 0.4) face(4.62, tu < 4 ? 5.25 : 18.7); else face(tu, tv);
        hold("KeyW", ...gait);
        return ++i < n;
      };
    }
    if (r < 0.62) {
      // look at whoever is out there, for too long or not long enough
      const who = rnd() < 0.6 ? window.__anderson() : window.__bill(), n = Math.floor(between(20, 400));
      recent.push("stare");
      let i = 0;
      return () => { try { const p = who && !who.hidden ? (who.eyeWorld ? who.eyeWorld() : who.anim.root.pos) : null; if (p) cam.lookAt(p.x, p.eyeWorld ? p.y : 1.4, p.z); } catch { /* not there */ } hold(...(rnd() < 0.02 ? ["KeyW"] : [])); return ++i < n; };
    }
    if (r < 0.74) {
      // keys, any of them
      const set = [pickOf(["KeyW", "KeyS", "KeyA", "KeyD"]), ...(rnd() < 0.5 ? [pickOf(["KeyW", "KeyS", "KeyA", "KeyD"])] : []), ...(rnd() < 0.15 ? ["Tab"] : []), ...pace()], n = Math.floor(between(10, 300)), turn = between(-0.04, 0.04);
      recent.push("keys:" + set.join("+"));
      let i = 0;
      return () => { hold(...set); cam.rotateY(turn); return ++i < n; };
    }
    if (r < 0.84) {
      // E, at whatever is in front of you, or at nothing
      recent.push("use");
      let i = 0; const n = Math.floor(between(5, 90)), holdIt = rnd() < 0.5;
      return () => { if (holdIt) hold("KeyE"); else hold(); if (i % 12 === 0) g.onKey(rnd() < 0.8 ? "KeyE" : "Mouse0"); return ++i < n; };
    }
    if (r < 0.9) {
      // straight at him
      recent.push("at bill");
      let i = 0; const n = Math.floor(between(60, 500)), gait = pace();
      return () => { const b = window.__bill(); if (!b || b.hidden) return false; const p = b.anim.root.pos; cam.lookAt(p.x, 1.4, p.z); hold(rnd() < 0.9 ? "KeyW" : "KeyS", ...gait); return ++i < n; };
    }
    // nothing at all; or turn round and round
    recent.push("idle");
    let i = 0; const n = Math.floor(between(30, 900)), turn = rnd() < 0.4 ? between(-0.1, 0.1) : 0;
    return () => { hold(); if (turn) cam.rotateY(turn); if (rnd() < 0.002) cam.rotateX(between(-0.5, 0.5)); return ++i < n; };
  }

  // ---- the careful player: knows every errand, and nobody is after them (see `calm`). One tick per yield.
  const calm = () => {
    G.and.state = "away"; G.and.back = 1e9; G.noise = 0; G.stare = 0;
    try { window.__anderson()?.setVisible(false); } catch { /* not loaded */ }
    const b = window.__bill(); if (b && G.bill.state !== "away" && G.mode === "play") { b.setVisible(false); G.bill.state = "away"; }
    const e = window.__ethan?.(); if (e && G.eth.state !== "away" && G.mode === "play") { e.setVisible(false); G.eth.state = "away"; }
  };
  // (the lobby's floor runs from v 16.165: with 16.5 here, a careful player handed the night from its bottom edge took
  // itself to be in the corridor, walked straight at the wall, and was reported as a softlock)
  const region = (u, v) => (u < 3.95 ? "room" : u > 5.35 && v > 16.0 && v < 20.8 ? "lobby" : "hall");
  function* walk(u, v, seconds = 45) {
    let last = uv();
    for (let i = 0; i < seconds * 60 && G.mode === "play" && !X.inside; i++) {
      const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.18) break;
      face(u, v); hold("KeyW"); yield;
      if (i % 60 === 59) {                                                // against something: step aside and come at it again
        const now = uv();
        if (Math.hypot(now[0] - last[0], now[1] - last[1]) < 0.05) { const k = pickOf(["KeyA", "KeyD", "KeyS"]); for (let j = 0; j < 45; j++) { hold(k); yield; } }
        last = now;
      }
    }
    hold();
  }
  function* go(u, v) {
    const here = region(...uv()), there = region(u, v);
    if (here === "room" && there !== "room") { yield* walk(2.6, 5.3); yield* walk(4.62, 5.28); }
    if (here === "lobby" && there !== "lobby") { yield* walk(7.2, 18.68); yield* walk(4.62, 18.68); }
    if (there === "room") { if (region(...uv()) !== "room") { yield* walk(4.62, uv()[1]); yield* walk(4.62, 5.28); yield* walk(2.6, 5.3); } }
    else if (there === "lobby") { if (region(...uv()) !== "lobby") { yield* walk(4.62, uv()[1]); yield* walk(4.62, 18.68); yield* walk(7.2, 18.68); } }
    else { yield* walk(4.62, uv()[1]); yield* walk(4.62, v); }
    yield* walk(u, v);
  }
  function* use(p) { for (let i = 0; i < 3; i++) { aim(p); hold(); yield; } g.onKey("KeyE"); for (let i = 0; i < 3; i++) { aim(p); yield; } }
  function* wait(ticks, each) { for (let i = 0; i < ticks && G.mode === "play"; i++) { if (each && each() === false) break; hold(); yield; } }
  function* careful() {
    for (let turn = 0; turn < 60 && G.mode === "play"; turn++) {
      if (X.inside) {
        while (X.inside && G.mode === "play") {
          const I = X.inside;
          if (I.kind === "notp") hold();
          else if (I.sub === "in" || I.sub === "go") hold("KeyE");
          else if (I.sub === "flush") { hold(); g.onKey("KeyE"); }
          else if (I.sub === "washing") hold();
          else hold("KeyS");
          yield;
        }
        hold(); continue;
      }
      if (!X.trashDone) {
        if (!X.carrying) { const [bu, bv] = uv(X.bagAt); yield* go(bu, bv); yield* use(X.bagAt); }
        else if (X.night === 2) {
          // the night the trash room is closed: that is found out at the trash room, and the bag goes by the lift
          if (!X.knowClosed) { yield* go(4.9, 29.0); yield* use(at.closed); }
          else { yield* go(at.liftStand[0], at.liftStand[1]); yield* use(at.liftBagAim); yield* wait(40); }
        }
        else { yield* go(4.9, 29.63); yield* use(at.trash); yield* wait(60); }
        continue;
      }
      const step = X.step;
      if (step === "go" || step === "code" || step === "pee") { yield* go(4.9, 34.27); yield* use(at.door); yield* wait(20); }
      else if (step === "board") { yield* go(4.9, 34.27); yield* wait(600, () => { aim(at.board); return X.step === "board"; }); }
      else if (step === "part2") { yield* go(4.9, 29.0); yield* use(at.closed); }
      else if (step === "lift") {
        // the next night: call it, wait for it with your eyes on where its floor will be, and take the slip
        yield* go(at.liftStand[0], at.liftStand[1]);
        if (!X.liftBusy) yield* use(at.lift);
        yield* wait((T.liftWait + 2) * 60, () => { aim(at.liftSlip); return !X.liftOpen; });
        if (X.liftOpen) yield* use(at.liftSlip);
      }
      else if (step === "home") { yield* go(0.95, 5.75); yield* use(at.deskRoll); }
      else if (step === "ra") {
        yield* go(5.0, 36.4);
        for (let k = 0; k < 3 && !X.slipOut && X.step === "ra"; k++) { yield* use(at.ra); yield* wait(72, () => { aim(at.ra); }); }
        yield* wait(300, () => { aim(at.ra); return !X.slipOut; });
        yield* use(at.slip);
      }
      else if (step === "tp") { yield* go(9.3, 17.0); yield* use(at.roll); }
      else if (step === "bed") { yield* go(-0.2, 4.75); yield* use(at.bed); yield* wait(30); }
      else yield* wait(30);
    }
  }

  // a night: from the top, or dropped in part-way so the late errands are reached too
  function night() {
    S.nights++; hold(); recent.length = 0;
    try { g.front.show?.("title"); } catch { /* fine */ }
    g.scripted = true; window.__free(false);
    g.startPlay(rnd() < (o.later ?? 0.3) ? Math.floor(between(1, 6)) : 0);      // (later: how many of the nights are later ones, which have other errands)
    S.kindsOfNight = S.kindsOfNight ?? [0, 0, 0]; S.kindsOfNight[E.night]++;
    const has = (step) => E.chain.includes(step);                          // (later nights have other steps)
    const r = rnd();
    if (E.night && r >= 0.2 && r < 0.36 && !has("tp")) { E.skipTo("lift", { knowTrash: true, trashDone: true }); cam.position.fromArray(room(4.62, between(15, 30), 1.52)); recent.push("from:lift"); }
    else if (E.night && r >= 0.36 && r < 0.46 && has("home")) { E.skipTo("home", { knowTrash: true, trashDone: true, toldPaper: true }); cam.position.fromArray(room(4.62, between(8, 33), 1.52)); recent.push("from:home"); }
    else if (E.night === 2 && r >= 0.58 && r < 0.68) { E.skipTo("part2", { knowTrash: true }); cam.position.fromArray(room(4.62, between(27, 36), 1.52)); recent.push("from:part2"); }
    else if (r < 0.2) { E.skipTo("pee", { knowTrash: true, trashDone: true }); cam.position.fromArray(room(4.9, between(31, 34.3), 1.52)); recent.push("from:pee"); }
    else if (r < 0.32 && has("tp")) { E.skipTo("tp", { knowTrash: true, trashDone: true }); cam.position.fromArray(room(4.62, between(15, 22), 1.52)); recent.push("from:tp"); }
    else if (r < 0.42) { E.skipTo("code", { knowTrash: true, trashDone: true }); cam.position.fromArray(room(4.8, between(30, 36), 1.52)); recent.push("from:code"); }
    else if (r < 0.5) { E.skipTo("bed", { knowTrash: true, trashDone: true, peed: true, flushed: true }); cam.position.fromArray(room(4.62, between(8, 33), 1.52)); recent.push("from:bed"); }
    else if (r < 0.58) { E.skipTo("ra", { knowTrash: true }); cam.position.fromArray(room(4.62, between(30, 37), 1.52)); recent.push("from:ra"); }
    else if (r < 0.68 && has("board")) { E.skipTo("board", { knowTrash: true }); cam.position.fromArray(room(4.55, between(33, 36), 1.52)); recent.push("from:board"); }
    else if (r < 0.76) { cam.position.fromArray(room(4.8, between(31, 34.5), 1.52)); recent.push("from:the far end"); }
    window.__velocity.set(0, 0, 0);
  }

  let act = null, mode = null, modeFor = 0, nightFor = 0, heldAt = null, wasInside = false, billNear = false, outFor = 0, n = 0;
  let soberAt = Infinity, sober = null, soberFor = 0;
  let held = null;                                                        // Esc: { ticks left, what the night was when it was pressed }                     // when the careful player takes over tonight (seconds in), and for how long they have had it
  const BAD = /undefined|NaN|\[object|null/, hintEl = document.getElementById("g-hint"), words = () => [hintEl?.textContent, E.dom.prompt.textContent, E.dom.read.textContent, E.dom.phone.textContent].join(" | ");
  function tick() {
    // Esc, at any moment at all
    if (!held && !G.paused && (G.mode === "play" || G.mode === "caught" || G.mode === "struck") && rnd() < 0.0004) {
      g.pause();
      if (G.paused) { S.pauses = (S.pauses ?? 0) + 1; held = { n: Math.floor(between(3, 150)), t: G.t, mode: G.mode, step: X.step, flushed: X.flushed, sub: X.inside ? X.inside.sub : null, at: uv(), poke: rnd() < 0.5 }; }
    }
    if (held) {
      if (held.poke && held.n % 7 === 0) g.onKey("Mouse0");
      window.__tick(DT);
      const [hu, hv] = uv();
      if (G.t !== held.t) anomaly("time passed under the pause", { before: held.t, after: G.t });
      if (Math.hypot(hu - held.at[0], hv - held.at[1]) > 1e-6) anomaly("you moved under the pause");
      if (X.step !== held.step || X.flushed !== held.flushed || (X.inside ? X.inside.sub : null) !== held.sub) anomaly("the menu's click reached the world", { was: [held.step, held.sub, held.flushed], is: [X.step, X.inside ? X.inside.sub : null, X.flushed] });
      if (--held.n <= 0) { g.resume(); if (G.paused) anomaly("it would not come back from the pause"); if (G.mode !== held.mode) anomaly("the pause changed what was happening", { was: held.mode, is: G.mode }); held = null; }
      return true;
    }
    if (G.mode === "play" && nightFor >= soberAt) {
      if (!sober) { sober = careful(); soberFor = 0; S.handed = (S.handed ?? 0) + 1; recent.push("careful from " + X.step + (X.carrying ? " (bag in hand)" : X.trashDone ? "" : " (bag out there)")); }
      calm(); soberFor += DT;
      if (sober.next().done || soberFor > 8 * 60) {
        if (G.mode === "play") { anomaly("a careful player could not finish from here", { seconds: +soberFor.toFixed(0), carrying: X.carrying, trashDone: X.trashDone, bagAt: uv(X.bagAt).map((x) => +x.toFixed(2)), slipOut: X.slipOut, hasRoll: X.hasRoll, peed: X.peed, flushed: X.flushed, knocks: X.knocks }); S.ends.softlock = (S.ends.softlock ?? 0) + 1; return false; }
      }
    } else if (G.mode === "play") { if (!act || act() === false) act = decide(); } else hold();
    const before = G.t;
    window.__tick(DT); S.seconds += DT; nightFor += DT;
    // ---- what must be true after every tick
    const c = cam.position, q = cam.quaternion;
    if (!fin(c.x, c.y, c.z, q.x, q.y, q.z, q.w)) { anomaly("you are not a number"); return false; }
    const [u, v] = uv();
    if (u < -3.5 || u > 13.5 || v < -4.5 || v > 41) anomaly("out of the building", { u: +u.toFixed(2), v: +v.toFixed(2) });
    if (!fin(G.noise, G.stare, G.fear ?? 0, G.heart ?? 0, g.exposure, g.dread ?? 0)) anomaly("a meter is not a number", { noise: G.noise, stare: G.stare, fear: G.fear, heart: G.heart, exposure: g.exposure });
    if (G.noise < -1e-6 || G.noise > 1 + 1e-6) anomaly("noise out of range", { noise: G.noise });
    if (G.stare < -1e-6 || G.stare > 1.2) anomaly("stare out of range", { stare: G.stare });
    if (!["play", "caught", "struck", "dead", "won", "intro"].includes(G.mode)) anomaly("a mode the night does not have", { mode: G.mode });
    if (G.mode === mode) modeFor += DT; else { mode = G.mode; modeFor = 0; }
    if ((G.mode === "caught" || G.mode === "struck" || G.mode === "intro") && modeFor > 12) { anomaly("stuck in " + G.mode, { seconds: +modeFor.toFixed(1) }); return false; }
    if (G.mode === "play" && G.t < before - 1e-9) anomaly("the clock went back", { before, after: G.t });
    const inside = !!X.inside, view = E.stall;
    if (view.on && !inside) anomaly("the restroom is drawn and you are not in it");
    if (inside && G.mode !== "play") anomaly("in the restroom and the night is not being played");
    if (inside && wasInside && heldAt && Math.hypot(u - heldAt[0], v - heldAt[1]) > 1e-4) anomaly("moved while in the restroom", { from: heldAt, to: [u, v] });
    if (inside && !wasInside) { S.inside++; heldAt = [u, v]; }
    wasInside = inside;
    // The two things main.js only moves when it draws (nothing is drawn here): the restroom door's swing, and the restroom
    // itself (src/game/stall.js: where the room is put, the turn to the basin, what stands in its light).
    try {
      window.__door?.update(DT);
      const st = window.__stall;
      if (st) {
        st.update(DT, view, cam, G.t);
        if (st.on !== !!view.on) anomaly("the restroom's room and the restroom disagree", { room: st.on, view: !!view.on });
        if (st.on) {
          const U_ = st.uniforms, nums = [...U_.uFeet.value.toArray(), ...U_.uCold.value.toArray(), ...U_.uLight.value.toArray(), U_.uAdapt.value, ...U_.uMe.value.toArray(), ...st.room.position.toArray(), st.room.rotation.y];
          if (!nums.every(Number.isFinite)) anomaly("the restroom's numbers are not numbers");
          if (U_.uLight.value.x < 0 || U_.uLight.value.x > 4 || U_.uAdapt.value < 0 || U_.uAdapt.value > 1) anomaly("the restroom's light is out of range", { light: U_.uLight.value.x, adapt: U_.uAdapt.value });
          const ql = Math.hypot(cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w);
          if (Math.abs(ql - 1) > 1e-3) anomaly("your head came off its axis", { length: ql });
        }
      }
    } catch (e) { anomaly("the restroom threw", { error: String(e && e.stack || e).slice(0, 400) }); }
    outFor = inside ? 0 : outFor + DT;
    if (outFor > 2 && G.mode === "play") {
      const d = window.__door;
      if (d && (d.target !== 0 || (outFor > 4 && Math.abs(d.angle) > 0.03))) anomaly("the restroom door is open and you are not in there", { target: d.target, angle: +d.angle.toFixed(3) });
      if (+E.dom.stall.style.opacity > 0.01) anomaly("the black of the restroom is still up", { opacity: E.dom.stall.style.opacity });
    }
    if (++n % 20 === 0) { const w = words(); if (BAD.test(w)) anomaly("words that are not words", { words: w.slice(0, 200) }); }
    if (!["away", "watch", "trail", "peek", "post", "leave", "door", "creep", "ahead", "block", "wait", "gone"].includes(G.and.state) && !S._andStates?.has(G.and.state)) { (S._andStates ??= new Set()).add(G.and.state); S.andStates = [...S._andStates]; }
    if (X.flushed && !S._fl) { S._fl = true; S.flushes++; }
    S.steps[X.step] = (S.steps[X.step] ?? 0) + 1;
    const b = window.__bill(), B = G.bill;
    if (b) {
      const p = b.anim.root.pos;
      if (!fin(p.x, p.y, p.z)) anomaly("bill is not a number");
      if (G.mode === "play" && (B.state === "away") !== !!b.hidden) anomaly("bill's state and his body disagree", { state: B.state, hidden: !!b.hidden });
      if (G.mode === "play" && !b.hidden && B.state !== "away") {
        // (his middle, on the floor the building has, with a third of a metre of him allowed over its edges: the corridor,
        // the lobby's mouth, the lobby. He used to come through the wall between them to anyone pressed against it.)
        { const [bu, bv] = uv(p), onFloor = (bu > 3.85 && bu < 5.4 && bv > -2 && bv < 36.8) || (bu > 4.9 && bu < 6.65 && bv > 17.3 && bv < 20.03) || (bu > 6.3 && bu < 9.75 && bv > 15.85 && bv < 20.5);
          if (!onFloor) { S.offFloor = (S.offFloor ?? 0) + 1; if (S.offFloor === 1 || S.offFloor % 600 === 0) anomaly("bill is not on the floor", { bu: +bu.toFixed(2), bv: +bv.toFixed(2), bill: B.state, ticks: S.offFloor }); } }
        const d = Math.hypot(p.x - c.x, p.z - c.z);
        if (d < 2 && !billNear) { billNear = true; S.billMet++; } else if (d > 4) billNear = false;
        if (d < 0.12 && !B.passing && !inside) anomaly("standing inside bill", { d: +d.toFixed(3) });
        const [bu, bv] = uv(p); if (bu < 3.9 || bu > 12 || bv < -1 || bv > 40.5) anomaly("bill is out of the building", { bu: +bu.toFixed(2), bv: +bv.toFixed(2) });
      }
    }
    const a = window.__anderson();
    if (a) { const p = a.anim.root.pos; if (!fin(p.x, p.y, p.z)) anomaly("anderson is not a number"); }
    // ---- Ethan: a number, in the world exactly when the rules say so, and never off his own floor (the lift lobby:
    // the middle of him inside it, his head short of the wall between it and the corridor)
    const et = window.__ethan?.();
    if (et) {
      const p = et.anim.root.pos;
      if (!fin(p.x, p.y, p.z, et.anim.root.yaw)) anomaly("ethan is not a number");
      if (G.mode === "play" && (G.eth.state === "away") !== !!et.hidden) anomaly("ethan's state and his body disagree", { state: G.eth.state, hidden: !!et.hidden });
      if (G.mode === "play" && !et.hidden && G.eth.state !== "away") {
        const [eu, ev] = uv(p), [hu] = uv(et.headWorld());
        const hv = uv(et.headWorld())[1];
        // (his head in the wall beside the mouth: a hand's width of it is the corner he goes round)
        if (hu < 6.25 && (hv < 17.365 || hv > 19.965)) { S.ethWall = (S.ethWall ?? 0) + 1; if (S.ethWall === 30 || S.ethWall % 1200 === 0) anomaly("ethan's head is in the wall", { headU: +hu.toFixed(2), headV: +hv.toFixed(2), state: G.eth.state, ticks: S.ethWall }); }
        if (eu < 6.2 || eu > 9.15 || ev < 16.5 || ev > 19.8 || hu < 5.75) { S.ethOff = (S.ethOff ?? 0) + 1; if (S.ethOff === 1 || S.ethOff % 600 === 0) anomaly("ethan is off his floor", { eu: +eu.toFixed(2), ev: +ev.toFixed(2), headU: +hu.toFixed(2), state: G.eth.state, ticks: S.ethOff }); }
        if (G.eth.state !== "nest") S.ethUp = (S.ethUp ?? 0) + 1;
        if (u < 5.07 && Math.hypot(et.headWorld().x - c.x, et.headWorld().z - c.z) < 0.75) anomaly("ethan's head is on you in the corridor", { u: +u.toFixed(2), v: +v.toFixed(2) });
      }
    }
    // ---- there is one trash bag: it is in your hand or it is in the world (it was both, for the tick it landed)
    try { if (g.hands?.items?.bag?.prop.on && E.props.bag.on) anomaly("the bag is in your hand and in the world at once", { k: +g.hands.items.bag.k.toFixed(2), flights: g.hands.flights.length }); } catch (e) { anomaly("the hands threw", { error: String(e).slice(0, 200) }); }
    // ...and it is always somewhere: not carried, not thrown out, not in the air, it is on a floor (dropped as you went
    // through the restroom door it was nowhere, for the rest of the night)
    if (G.mode === "play" && !X.carrying && !X.trashDone && !g.hands.flights.length && !E.props.bag.on) anomaly("the bag is nowhere", { step: X.step, drops: X.drops });
    // ---- how they move: nothing of either of them jumps between one tick and the next
    // (the tick before this one: some ticks are not looked at here, and two ticks' travel is not a jump)
    const turned = (x, y) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y))), next = (t) => G.t - t > 0 && G.t - t < DT * 1.5;
    if (b && !b.hidden && G.mode === "play") {
      const A = b.anim, r = A.root.pos, feet = A.feet.map((f) => A.toWorld(f.foot.wp.clone())), was = S._bill;
      if (was && next(was.t) && Math.hypot(r.x - was.r.x, r.z - was.r.z) < 0.25 && turned(A.root.yaw, was.yaw) < 0.5) feet.forEach((f, i) => {
        const d = f.distanceTo(was.feet[i]); if (d > S.footMost) S.footMost = +d.toFixed(3);
        if (d > (o.footJump ?? 0.16)) anomaly("bill's foot jumped", { cm: +(d * 100).toFixed(0), foot: i, bill: B.state, swinging: b.swinging || null, rootCm: +(Math.hypot(r.x - was.r.x, r.z - was.r.z) * 100).toFixed(1), turnedDeg: +(turned(A.root.yaw, was.yaw) * 57.3).toFixed(1), walking: A.walking, air: A.feet[i].swinging, fix: A.feet[i].fix ? +Math.hypot(A.feet[i].fix.x, A.feet[i].fix.z).toFixed(3) : null });
      });
      S._bill = { feet, r: r.clone(), yaw: A.root.yaw, t: G.t };
    } else S._bill = null;
    if (a && !a.hidden && G.mode === "play") {
      const A = a.anim, r = A.root.pos, h = A.root.yaw + twistAngle(A.b.head.wq, Y), was = S._and;
      if (was && next(was.t) && Math.hypot(r.x - was.r.x, r.z - was.r.z) < 0.25 && turned(A.root.yaw, was.yaw) < 0.5) {
        const d = turned(h, was.h) * 180 / Math.PI; if (d > S.headMost) S.headMost = +d.toFixed(1);
        if (d > 20) anomaly("anderson's head snapped", { degrees: +d.toFixed(0), his: G.and.state, gy: +A.gy.toFixed(0), peek: A.pk?.state });
      }
      S._and = { h, r: r.clone(), yaw: A.root.yaw, t: G.t };
    } else S._and = null;
    // ---- the night ended, or has gone on long enough
    if (G.mode === "dead" || G.mode === "won") { const k = G.mode === "won" ? (sober ? "finished by the careful player" : "won") : (G.cause ?? "dead"); S.ends[k] = (S.ends[k] ?? 0) + 1; return false; }
    if (nightFor > 15 * 60) { S.ends.unfinished = (S.ends.unfinished ?? 0) + 1; return false; }
    return true;
  }

  night();
  const slice = () => {
    const until = performance.now() + 14;
    try {
      while (performance.now() < until && S.seconds < S.want) {
        let alive;
        try { alive = tick(); } catch (e) { anomaly("it threw", { error: String(e && e.stack || e).slice(0, 500) }); alive = false; }
        if (!alive) { if (G.paused) g.resume(); held = null; S._fl = false; nightFor = 0; mode = null; modeFor = 0; act = null; wasInside = false; billNear = false; sober = null; soberAt = rnd() < (o.careful ?? 0.5) ? between(8, 150) : Infinity; try { night(); } catch (e) { anomaly("a new night threw", { error: String(e && e.stack || e).slice(0, 500) }); S.done = true; return; } }
      }
    } finally { S.minutes = +(S.seconds / 60).toFixed(1); }
    if (S.seconds < S.want && !S.stop) setTimeout(slice, 0); else { S.done = true; hold(); S.took = +((performance.now() - S.started) / 1000).toFixed(0); }
  };
  setTimeout(slice, 0);
  return S;
}
