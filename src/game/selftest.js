// The game, played by a script. Runs in the page (it needs the real creatures), without drawing:
//
//   (await import("/src/game/selftest.js?" + Date.now())).run()            // every scenario
//   (await import("/src/game/selftest.js?" + Date.now())).run("ritual")    // one
//
// Each scenario starts a fresh night, drives the player with the same keys and camera a person
// uses, steps the world at 60 Hz through window.__tick, and reports what happened. The rules come
// first (the watcher, the sword, noise, the errands); after them the story's voice, the menus and
// the options, which have rules of their own (a line is said once a night; a menu takes every key);
// then what your body and hands do, the scene of being taken, and the credits; then the floor's own
// moments (src/game/director.js), what is kept between sessions (records.js) and the harder nights
// after a win. Nothing a test does is recorded: the player's own records come out of it untouched.
// It leaves the game wherever the last scenario ended, and it never leaves an option changed.
import { loadOptions } from "./front.js";
import { twistAngle, Y } from "../creatures/rig.js";
const DT = 1 / 60;

export function run(only) {
  const g = window.__game, G = g.G, T = g.TUNE, cam = window.__camera, keys = window.__keys, room = window.__room;
  g.scripted = true; g.setLevel(0);                     // (a script is driving: nothing is recorded, and it starts from a first night)
  const and = () => window.__anderson(), bill = () => window.__bill();
  const uv = () => window.__uv();
  const place = (u, v) => cam.position.fromArray(room(u, v, 1.52));
  const face = (u, v, y = 1.52) => cam.lookAt(...room(u, v, y));
  const hold = (...codes) => { keys.clear(); for (const c of codes) keys.add(c); };
  const lookAtHim = () => { const e = and().eyeWorld(); cam.lookAt(e.x, e.y, e.z); };
  let clock = 0;
  // step up to `seconds`; each(t) runs before every tick and may return false to stop. Stops when the night ends.
  const step = (seconds, each) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      if (each && each(t) === false) return t;
      window.__tick(DT); clock += DT;
      if (G.mode !== "play") { for (let i = 0; i < 300 && (G.mode === "caught" || G.mode === "struck"); i++) window.__tick(DT); return t; }
    }
    return seconds;
  };
  const walkTo = (u, v, o = {}) => {
    const t = step(o.max ?? 60, () => {
      const [pu, pv] = uv();
      if (Math.hypot(u - pu, v - pv) < 0.15) return false;
      face(u, v); hold("KeyW", ...(o.run ? ["ShiftLeft"] : []));
    });
    hold();
    return t;
  };
  const fresh = () => { window.__free(false); hold(); g.startPlay(); clock = 0; };
  const r2 = (x) => +x.toFixed(2);
  // the errands: look at a thing, press E
  const E = g.errands, X = E.X, at = E.at;
  const aim = (p) => cam.lookAt(p.x, p.y, p.z);
  const use = (p) => { aim(p); step(DT * 2, () => aim(p)); const had = X.spot?.id ?? (X.inside ? "inside" : null); g.onKey("KeyE"); step(DT * 2, () => aim(p)); return had; };
  const quiet = (below = 0.05) => step(10, () => G.noise > below);
  // Ethan's floor (the lift lobby and its mouth): he hears a footstep, so the careful players creep there while he lies
  // still. Their way in keeps to the lifts' side of it, wide of his corner (IN). When something has woken him while
  // they are in there (the lift's doors, the bag put down) they do not creep: they walk out, at once, by whichever side
  // of the mouth the watcher is not standing at.
  const IN = [[4.62, 17.8], [6.6, 17.6]];
  const lying = () => G.eth.state === "nest" || G.eth.state === "return" || G.eth.state === "away";      // (not after you: lying still, or on his way back to)
  // (On their way in they creep from wherever he would hear a walk: with the bag in hand that is well out in the
  // corridor. Walking past his lobby, not going in, they walk: he hears the bag, hisses, and cannot reach them.)
  const earshot = () => { const h = window.__ethan().headWorld(); return Math.hypot(h.x - cam.position.x, h.z - cam.position.z) < T.ethHearWalk * (X.carrying ? T.ethHearBag : 1) + 0.4; };
  const feet = (u, ...codes) => hold(...codes, ...(lying() && (uv()[0] > 5.2 || (u > 5.2 && earshot())) ? ["Space"] : []));
  // ...and they do not step onto his floor while he is up, or still on his way back: they wait in the corridor until he lies still
  const letHimLie = (u) => { if (u > 5.2 && uv()[0] <= 5.25 && G.eth.state !== "nest" && G.eth.state !== "away") { hold(); step(40, () => G.eth.state !== "nest"); } };
  const fleeLobby = () => {
    if (uv()[0] < 5.2 || lying()) return false;
    const a = G.and.state !== "away" ? window.__uv(and().anim.root.pos)[1] : null, side = a !== null && Math.abs(a - 18.68) < 2.7 ? (a >= 18.68 ? 17.7 : 19.65) : 17.75;
    walkTo(6.3, side); walkTo(4.62, a !== null && Math.abs(a - 18.68) < 2.7 ? side - Math.sign(a - side) * 0.4 : 17.9);
    return true;
  };
  // walk there the careful way: stop and let it go quiet whenever the line is getting long
  const walkQuiet = (u, v, limit = 0.6) => {
    for (let k = 0; k < 60 && G.mode === "play"; k++) {
      letHimLie(u);
      step(120, () => { const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15 || G.noise > limit) return false; face(u, v); feet(u, "KeyW"); });
      hold();
      const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15) return true;
      quiet();
    }
    return false;
  };
  const noAnderson = () => { G.and.state = "away"; G.and.back = 1e9; and().setVisible(false); };
  // the door ritual, from wherever you are in the corridor near your door
  const doRitual = () => {
    walkQuiet(4.62, 5.28); walkQuiet(2.6, 5.3);
    step(60, () => { face(0, 5.3); return and().anim.peeking !== "hold"; });
    const t = step(8, () => { lookAtHim(); return G.and.state === "door"; });
    step(3, () => face(0, 5.3));
    return r2(t);
  };
  // A later night (CHAINS[1] or [2] in errands.js), played to the bed. What it knows that the first night's script does
  // not need to: he comes back ahead of you whenever you are short of the far end and his time is up, and then the way
  // on is his. So every leg up the corridor is begun with him gone, is given up if he appears ahead, and is begun again
  // from your door once he has been sent off.
  const laterNight = (level) => {
    window.__free(false); hold(); g.startPlay(level); clock = 0;
    const log = { rituals: 0, turnedBack: 0, did: [] }, t = {}, ok = () => G.mode === "play";
    const out = () => G.and.state !== "away", hisV = () => window.__uv(and().anim.root.pos)[1];
    const lim = () => (X.carrying ? 0.72 : 0.6), did = (what) => { log.did.push(what); t[what] = r2(G.t); };
    const ritual = () => { step(60, () => { face(0, 5.3); return and().anim.peeking !== "hold"; }); step(8, () => { lookAtHim(); return G.and.state === "door"; }); step(2, () => face(0, 5.3)); log.rituals++; };
    // out of the lobby by whichever side of its mouth he is not standing at
    const leaveLobby = () => {
      if (uv()[0] < 5.4) return;
      const h = out() ? hisV() : null, side = h !== null && Math.abs(h - 18.68) < 2.7 ? (h >= 18.68 ? 17.7 : 19.65) : 18.68;
      if (uv()[0] > 7.3) walkQuiet(6.9, 17.9, lim());      // (wide of Ethan's corner, whichever side of the mouth is next)
      walkQuiet(6.3, side, lim()); walkQuiet(4.62, h !== null && side !== 18.68 ? side - Math.sign(h - side) * 0.4 : side, lim());
    };
    const home = () => { leaveLobby(); walkQuiet(4.62, 5.28, lim()); walkQuiet(2.6, 5.3, lim()); if (ok() && out()) ritual(); };
    // one leg, given up (false) if he is out and ahead of you while you are still short of the far end
    const leg = (u, v) => {
      for (let k = 0; k < 80 && ok(); k++) {
        let blocked = false; letHimLie(u);
        step(120, () => { const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15 || G.noise > lim()) return false; if (out() && pv < 27.4 && hisV() > pv) { blocked = true; return false; } face(u, v); feet(u, "KeyW"); });
        hold(); if (blocked) return false;
        const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15) return true;
        quiet();
      }
      return false;
    };
    const up = (u, v, lobby = false) => {
      for (let n = 0; n < 6 && ok(); n++) {
        const [pu, pv] = uv(), there = lobby ? pu > 5.4 : pv > 27.4 && pu > 3.9;      // already past where he can come back in front of you
        if (out() && !there) home();
        if (uv()[0] < 3.9) walkQuiet(4.62, 5.28, lim());
        const legs = lobby ? (uv()[0] > 5.4 ? [[u, v]] : [...IN, [u, v]]) : [[4.62, v], [u, v]];
        if (legs.every(([a, b]) => leg(a, b))) return true;
        log.turnedBack++;
      }
      return false;
    };
    const down = (u, v) => { leaveLobby(); walkQuiet(4.62, v, lim()); walkQuiet(u, v, lim()); };      // toward home: that way is always yours
    const knocks = () => { quiet(0.01); for (let i = 0; i < 3; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(1.2, () => aim(at.ra)); } step(4, () => { aim(at.ra); return !X.slipOut; }); use(at.slip); };
    // ---- your room: the note, the bag, and him at the door
    place(2.6, 5.3); use(at.note); use(X.bagAt); doRitual(); log.rituals++; did("bag");      // (out into the corridor and back, so that he has seen you: then he comes to the door at once)
    // ---- the trash, wherever it goes tonight
    if (E.night === 2) {
      up(4.9, 29.0); use(at.closed); did("closed read");
      down(...IN[0]); walkQuiet(...IN[1], lim()); walkQuiet(at.liftStand[0], at.liftStand[1], lim()); quiet(0.2);
      use(at.liftBagAim); log.wokenByTheBag = G.eth.state !== "nest"; fleeLobby(); did("bag by the lift");      // (put down in his lobby: he hears that)
    } else { up(4.9, 29.63); use(at.trash); did("trash"); }
    // ---- the chain, a step at a time, from what the night says is next
    for (let guard = 0; guard < 30 && ok() && X.step !== "pee" && X.step !== "bed"; guard++) {
      const s = X.step;
      if (s === "go") { up(4.9, 34.27); use(at.door); }
      else if (s === "board") { up(4.9, 34.27); step(9, () => { aim(at.board); return X.step === "board"; }); }
      else if (s === "part2") { down(4.9, 29.0); use(at.closed); }
      else if (s === "lift") {
        if (uv()[1] > 20) { down(...IN[0]); walkQuiet(...IN[1]); walkQuiet(at.liftStand[0], at.liftStand[1]); } else up(at.liftStand[0], at.liftStand[1], true);
        quiet(0.2); use(at.lift); step(T.liftWait + 3, () => { aim(at.liftSlip); return !X.liftOpen; }); use(at.liftSlip);
        log.wokenByTheLift = G.eth.state !== "nest"; fleeLobby();      // (its doors are in his lobby: the slip, and out)
      }
      else if (s === "ra") { up(5.0, 36.4); knocks(); }
      else if (s === "code") { quiet(); if (uv()[1] > 30 && uv()[0] > 3.9 && uv()[0] < 5.4) walkQuiet(4.9, 34.27); else up(4.9, 34.27); use(at.door); step(14, () => E.inside); }
      else if (s === "tp") { if (uv()[1] > 20) { down(...IN[0]); walkQuiet(...IN[1]); walkQuiet(9.3, 17.0); } else up(9.3, 17.0, true); use(at.roll); }
      else if (s === "home") { down(4.62, 5.28); walkQuiet(2.6, 5.3); walkTo(0.95, 5.75); use(at.deskRoll); walkTo(2.6, 5.3); if (out()) ritual(); }
      did(s + " -> " + X.step);
    }
    // ---- the pee, the flush, and him
    up(4.9, 34.27); use(at.door); log.inside = E.inside;
    step(T.peeTime + 4, () => { hold("KeyE"); return !X.peed; }); hold();
    g.onKey("KeyE"); step(0.1); log.billAfterFlush = G.bill.state; did("flush");
    hold("KeyS"); step(0.2); hold();
    const him = () => window.__uv(bill().anim.root.pos);
    step(40, () => { const b = bill(), [hu, hv] = him(); face(hu, hv, 1.4); if (b.swinging === "windup" && b.anim.sw.t > 0.3) hold("KeyS", "ShiftLeft"); if (G.bill.misses) { hold(); return false; } });
    log.missed = G.bill.misses;
    step(30, () => { const [pu, pv] = uv(); if (pv < 6) return false; face(4.62, 5.28); hold("KeyW", "ShiftLeft"); });
    walkTo(4.62, 5.28, { run: true }); walkTo(2.6, 5.3, { run: true }); hold();
    log.homeAlive = G.mode; log.shouldered = G.bill.passes; did("home");
    step(90, () => { face(0, 5.3); return G.bill.state !== "away"; });
    walkTo(-0.2, 4.75);
    if (G.and.state === "door") { step(40, () => { face(0, 5.3); return and().anim.peeking !== "hold"; }); step(8, () => { lookAtHim(); return G.and.state === "door"; }); }
    log.bed = use(at.bed);
    const card = (G.endData ? [G.endData.title, ...G.endData.lines].join(" ") : "").toLowerCase();
    const res = { pass: G.mode === "won" && E.night === (level % 2 ? 1 : 2) && log.missed >= 1 && log.shouldered >= 1 && log.billAfterFlush === "hunt" && X.trashDone && X.peed
        && (E.night === 1 ? X.liftCalls >= 1 && X.knockTotal >= 3 : X.knowClosed && card.includes("by the lift")),
      night: E.night, minutes: r2(G.t / 60), rituals: log.rituals, turnedBack: log.turnedBack, liftCalls: X.liftCalls, knocks: X.knockTotal, did: log.did, times: t,
      mode: G.mode, cause: G.cause, step: X.step, at: uv().map(r2), ethan: { woken: G.eth.woken, byTheLift: log.wokenByTheLift, byTheBag: log.wokenByTheBag } };
    fresh();
    return res;
  };
  const state = () => ({ mode: G.mode, cause: G.cause, t: r2(G.t), noise: r2(G.noise), stare: r2(G.stare), anderson: G.and.state, bill: G.bill.state, at: uv().map(r2) });

  const tests = {
    // stand in the corridor and hold his gaze: he gets you after about stareFill seconds
    stare() {
      fresh(); place(4.62, 6.0);
      const t = step(15, lookAtHim);
      return { pass: G.mode === "dead" && G.cause === "anderson-stare" && t > T.stareFill - 0.5 && t < T.stareFill + 2.5, seconds: r2(t), ...state() };
    },
    // look at him, look away, look back: the meter lets go in between
    glance() {
      fresh(); place(4.62, 6.0);
      step(2, lookAtHim); const up = G.stare;
      step(4, () => face(4.62, 0)); const down = G.stare;
      return { pass: G.mode === "play" && up > 0.25 && down < 0.05, after2s: r2(up), after4sAway: r2(down), ...state() };
    },
    // walk into him
    close() {
      fresh(); place(4.62, 6.0);
      const t = step(20, () => { face(4.62, 0); hold("KeyS"); });     // backwards, so it is not the stare that does it
      hold();
      return { pass: G.mode === "dead" && G.cause === "anderson-close", seconds: r2(t), ...state() };
    },
    // the door: step out so he knows, go back in, let him lean, meet his eyes for three seconds
    ritual() {
      fresh(); place(2.5, 5.3);
      walkTo(4.62, 5.28);
      const aware = G.and.aware;
      walkTo(2.6, 5.3);
      const wait = step(40, () => { face(0, 5.3); return and().anim.peeking !== "hold"; });
      const leaned = and().anim.peeking === "hold", amount = r2(and().peekAmount);
      const past = r2(g.PLACES.door.v[1] - window.__uv(and().eyeWorld())[1]);        // how far his eyes are past the jamb, into the opening
      const t = step(8, () => { lookAtHim(); return G.and.state === "door"; });
      const left = G.and.state;
      step(8, () => { face(0, 5.3); return G.and.state !== "away"; });
      return { pass: aware && leaned && G.mode === "play" && t > T.ritualTime - 0.2 && t < T.ritualTime + 1 && G.and.state === "away" && G.and.back > T.andersonAway - 10,
        aware, secondsToLean: r2(wait), leaned, amount, eyesPastJamb: past, contactSeconds: r2(t), then: left, backIn: r2(G.and.back), ...state() };
    },
    // at the door, not looking: nothing happens, and the corridor stare cannot fill
    doorIgnore() {
      fresh(); place(2.5, 5.3); walkTo(4.62, 5.28); walkTo(2.6, 5.3);
      step(40, () => { face(0, 5.3); return and().anim.peeking !== "hold"; });
      step(6, () => face(0, 5.3));
      return { pass: G.mode === "play" && G.and.state === "door" && G.stare === 0 && G.ritual === 0, ...state() };
    },
    // run: Bill comes; get to your room; he stands at the door and goes
    billEscape() {
      fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
      place(4.62, 9);
      const tRun = step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
      const emerged = G.bill.state === "hunt", from = bill() ? window.__uv(bill().anim.root.pos).map(r2) : null, dist0 = bill() ? r2(bill().anim.root.pos.distanceTo(cam.position)) : null;
      walkTo(4.62, 5.28, { run: true }); walkTo(2.6, 5.3, { run: true });
      const safeAt = r2(clock);
      const tWait = step(60, () => { face(0, 5.3); return G.bill.state === "hunt"; });
      const gaveUp = G.bill.state, doorAt = bill() ? window.__uv(bill().anim.root.pos).map(r2) : null;
      step(60, () => G.bill.state !== "away");
      return { pass: emerged && G.mode === "play" && gaveUp === "leave" && G.bill.state === "away" && G.noise < 0.05,
        runSecondsToEmerge: r2(tRun), from, dist0, safeAt, waitedInRoom: r2(tWait), billStoodAt: doorAt, andersonBackIn: r2(G.and.back), ...state() };
    },
    // run and then stand there: he comes, he cuts, and the blade (not a distance check) is what ends it
    billCatch() {
      fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
      place(4.62, 9);
      step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
      hold();
      let gap = null, camMoved = 0, p0 = null;
      const t = step(60, () => { face(4.62, 30); if (bill().swinging === "windup" && gap === null) gap = r2(Math.hypot(bill().anim.root.pos.x - cam.position.x, bill().anim.root.pos.z - cam.position.z)); if (bill().swinging === "windup") { p0 = p0 ?? cam.position.clone(); camMoved = Math.max(camMoved, Math.hypot(cam.position.x - p0.x, cam.position.z - p0.z)); } });
      const log = G.log.map((l) => l[1]);
      return { pass: G.mode === "dead" && G.cause === "bill" && log.includes("bill swings") && log.includes("struck") && G.bill.misses === 0 && camMoved < 0.05,
        seconds: r2(t), camMovedBeforeTheBlade: r2(camMoved), log: log.slice(-4), swungFrom: gap, swings: G.bill.swings, misses: G.bill.misses, closestBlade: r2(G.bill.near ?? 9), ...state() };
    },
    // stand still at several distances and a little off his nose: every cut must land
    billReach() {
      const out = [];
      for (const [d, off] of [[0.7, 0], [1.0, 0.25], [1.25, -0.25], [1.45, 0], [1.45, 0.28]]) {
        fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
        place(4.62, 11);
        step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });   // he is called...
        hold(); place(4.62, 12); face(4.62, 30); window.__velocity?.set(0, 0, 0);
        const b = bill(), yaw = Math.atan2(cam.position.x - room(4.62, 12 + d, 0)[0], cam.position.z - room(4.62, 12 + d, 0)[2]);
        b.anim.teleport(new (cam.position.constructor)(...room(4.62, 12 + d, -0.07)), yaw + off);   // ...and put right in front of you
        step(8, () => face(4.62, 30));
        out.push({ dist: d, off, dead: G.mode === "dead" && G.cause === "bill", swings: G.bill.swings, misses: G.bill.misses, closestBlade: r2(G.bill.near ?? 9) });
      }
      return { pass: out.every((o) => o.dead && o.misses === 0 && o.swings === 1), cuts: out, ...state() };
    },
    // the dodge: when the blade goes back, get out. He misses, gathers himself, comes on; the room still saves you.
    billDodge() {
      const attempt = (keysBack, react) => {
        fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
        place(4.62, 12);
        step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
        hold();
        const him = () => window.__uv(bill().anim.root.pos);
        // face him; a third of a second after the wind-up starts, go backwards; stop when he is spent
        step(60, () => {
          const b = bill(), [hu, hv] = him(); face(hu, hv, 1.4);
          if (b.swinging === "windup" && b.anim.sw.t > react) hold(...keysBack);
          if (b.swinging === "recover" || G.bill.misses) { hold(); return false; }
        });
        hold(); step(0.05);
        return { alive: G.mode === "play", misses: G.bill.misses, closestBlade: r2(G.bill.near ?? 9), margin: (G.log.map((l) => l[1]).find((l) => l.startsWith("bill misses")) ?? "hit").replace("bill misses by ", "") };
      };
      const walk = attempt(["KeyS"], 0.3);                         // reported, not required: it is close
      const run = attempt(["KeyS", "ShiftLeft"], 0.3);
      if (!run.alive) return { pass: false, walkBack: walk, runBack: run, ...state() };
      // he is spent: for about a second he does not move
      const v0 = window.__uv(bill().anim.root.pos)[1];
      step(0.8, () => face(4.62, 30)); const stillSpent = !!bill().swinging;
      const spent = 0.8 + step(3, () => { face(4.62, 30); return !!bill().swinging; }), v1 = window.__uv(bill().anim.root.pos)[1];
      // then he comes on again
      step(1.1, () => face(4.62, 30)); const v2 = window.__uv(bill().anim.root.pos)[1], hunting = G.bill.state === "hunt";
      // and the room still works
      walkTo(4.62, 5.28, { run: true }); walkTo(2.6, 5.3, { run: true });
      step(60, () => { face(0, 5.3); return G.bill.state === "hunt"; });
      step(60, () => G.bill.state !== "away");
      return { pass: run.misses >= 1 && stillSpent && Math.abs(v1 - v0) < 0.05 && hunting && Math.abs(v2 - v1) > 0.2 && G.mode === "play" && G.bill.state === "away",
        walkBack: walk, runBack: run, spentFor08s: stillSpent, openingSeconds: r2(spent), movedWhileSpent: r2(Math.abs(v1 - v0)), cameOn: r2(Math.abs(v2 - v1)), ...state() };
    },
    // His body. Walk or run straight at him while he hunts, from any distance and down either wall (the last two: he is
    // put hard against one wall and you go down the other): you stop against him, and the blade is what ends it. You are
    // never on the far side of him.
    billSolid() {
      const out = [];
      for (const [gap, run, off, hug] of [[6, 1, 0], [3, 1, 0], [2.2, 1, 0], [4, 0, 0], [4, 1, 0.4], [4, 1, -0.4], [3, 0, 0.4], [3, 1, 0.43, 4.22], [3, 1, -0.43, 5.02]]) {
        fresh(); noAnderson();
        place(4.62, 9);
        step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
        hold();
        const him = () => window.__uv(bill().anim.root.pos);
        step(60, () => { face(4.62, 30); return Math.abs(him()[1] - uv()[1]) > gap; });
        const side = Math.sign(uv()[1] - him()[1]); let least = 9;
        if (hug) { const a = bill().anim, [, hv] = him(), [, pv] = uv(); a.teleport(new (cam.position.constructor)(...room(hug, hv, -0.07)), a.root.yaw); place(4.62 + off, pv); window.__velocity?.set(0, 0, 0); }
        step(8, () => { const [, pv] = uv(); face(4.62 + off, pv - side * 3); hold("KeyW", ...(run ? ["ShiftLeft"] : [])); least = Math.min(least, (pv - him()[1]) * side); });
        hold();
        out.push({ fromMetres: gap, running: !!run, aimedOff: off, ...(hug ? { heIsAgainstTheWallAt: hug } : {}), through: least <= 0, nearestToHisMiddle: r2(least), dead: G.mode === "dead" && G.cause === "bill", stoppedByHim: G.bill.blocks, passes: G.bill.passes });
      }
      return { pass: out.every((o) => !o.through && o.nearestToHisMiddle > 0.15 && o.dead && o.stoppedByHim >= 1 && o.passes === 0), tries: out, ...state() };
    },
    // ...except while he is spent. Get out from under the cut and go at him at once: you shoulder past him, slower than
    // you run, round his body and not through it, and come out the far side alive. Leave it too long and he is in the way again.
    // Against him in the corridor, a sidestep timed to each wind-up used to beat every cut: the first one dodged the
    // ordinary way, then up against him, a step toward his sword hand, and across to his free hand as each blade went
    // up. It missed by a hand's width every time, mouse untouched, for as long as the rhythm was kept (and that was so
    // before he ever came into the lobby). At his elbow he follows you round now; stepping back out of reach is still
    // the way out of a cut (billPast, below, is that).
    elbow() {
      fresh(); noAnderson(); place(4.62, 12);
      step(12, () => { G.noise = 1.05; face(4.62, 40); return G.bill.state !== "hunt"; });
      let ph = 0, up = null, spent = null, was = null, cuts = 0;
      const t = step(150, () => {
        const b = bill(), sw = b.swinging, p = b.anim.root.pos, d = Math.hypot(p.x - cam.position.x, p.z - cam.position.z);
        face(4.62, 40);                                                            // eyes along the corridor, at him: the mouse is not touched
        if (sw && !was) { cuts++; up = G.t; spent = null; }
        if (was && was !== "recover" && (sw === "recover" || !sw)) spent = G.t;
        was = sw;
        if (ph === 0) { if (!sw) { hold(); return; } ph = 1; }
        if (ph === 1) { if (spent === null) { hold("KeyS", "ShiftLeft"); return; } ph = 2; }       // the first cut: back out of it
        if (ph === 2) { if (d > 0.62) { hold("KeyW", "ShiftLeft"); return; } ph = 3; }                 // then up against him
        const across = up !== null && G.t - up >= 0.4 && (spent === null || G.t - spent < 0.4);       // 0.4 s after a blade goes up, until 0.4 s after it is spent
        if (across) hold("KeyD", "ShiftLeft"); else hold("KeyA");
      });
      hold();
      return { pass: G.mode === "dead" && G.cause === "bill" && t < 60 && cuts >= 2, cutsBegun: cuts, missed: G.bill.misses, lasted: r2(t), ...state() };
    },
    // The same cut reaches the same way at any frame rate. You stand still on his free-hand side, just out of it (1.6 m
    // off at 45 degrees, and 1.2 m at 60); the cut is made at 30 frames a second, at 60 and at 240, and how near the
    // blade came is compared. (The end of the stroke's live stretch went unswept, a frame's worth of it: on that side
    // the cut fell 6 cm short of its reach at 240 frames a second and 23 cm short at 30.)
    reach() {
      const V3 = cam.position.constructor;
      const nearAt = (dist, deg, dt) => {
        fresh(); noAnderson(); place(4.62, 12); face(4.62, 40);
        step(12, () => { G.noise = 1.05; return G.bill.state !== "hunt"; });
        const b = bill(), me = cam.position, at = new V3(...room(4.62, 12 + dist, b.anim.root.pos.y));
        b.anim.teleport(at, Math.atan2(me.x - at.x, me.z - at.z) - deg * Math.PI / 180);      // you are that far round to his left
        G.bill.restT = 99; b.swing(null);                                                       // a cut straight down his own nose: nothing to follow
        G.bill.near = 9;
        for (let t = 0; t < 3.2 && G.mode === "play"; t += dt) { hold(); window.__tick(dt); }
        return G.mode === "play" ? G.bill.near : 0;
      };
      const a = [1 / 30, 1 / 60, 1 / 240].map((dt) => nearAt(1.6, 45, dt)), c = [1 / 30, 1 / 60, 1 / 240].map((dt) => nearAt(1.2, 60, dt));
      const spread = (x) => Math.max(...x) - Math.min(...x);
      fresh();
      return { pass: Math.min(...a, ...c) > T.billBladeHit && spread(a) < 0.04 && spread(c) < 0.04,
        bladeCameWithin_at30_60_240: { "1.6 m, 45 degrees": a.map(r2).join(" "), "1.2 m, 60 degrees": c.map(r2).join(" ") }, aHitIsWithin: T.billBladeHit, ...state() };
    },
    billPast() {
      const go = (late) => {
        fresh(); noAnderson();
        place(4.62, 12);
        step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
        hold();
        const him = () => window.__uv(bill().anim.root.pos);
        step(60, () => {
          const b = bill(), [hu, hv] = him(); face(hu, hv, 1.4);
          if (b.swinging === "windup" && b.anim.sw.t > 0.3) hold("KeyS", "ShiftLeft");
          if (G.bill.misses) { hold(); return false; }
        });
        const side = Math.sign(uv()[1] - him()[1]);
        if (late) step(late, () => { const [hu, hv] = him(); face(hu, hv, 1.4); });
        let inHim = 0, biggest = 0, last = uv(), outside = 0, closest = 9; const t0 = clock;
        step(6, () => {
          const [pu, pv] = uv(), [hu, hv] = him(); face(pu, pv - side * 5); hold("KeyW", "ShiftLeft");
          biggest = Math.max(biggest, Math.hypot(pu - last[0], pv - last[1])); last = [pu, pv]; closest = Math.min(closest, Math.hypot(pu - hu, pv - hv));
          if (G.bill.passing) inHim += DT;
          if (pu < 4.17 - 1e-6 || pu > 5.07 + 1e-6) outside++;
          if ((pv - hv) * side < -1.2) return false;
        });
        hold();
        return { waited: late, alive: G.mode === "play", metresBeyondHim: r2(-(uv()[1] - him()[1]) * side), seconds: r2(clock - t0), secondsShouldering: r2(inHim), nearestToHisMiddle: r2(closest), biggestStep: +biggest.toFixed(4),
          framesOffTheFloor: outside, shouldered: G.bill.passes, stoppedByHim: G.bill.blocks, cuts: G.bill.swings, past: !!G.dir.past, cause: G.cause };
      };
      const clean = go(0), human = go(0.6), slow = go(1.7);      // at once; after a person's half second of realising; far too late
      const open = 2 * T.billPassReach / T.runSpeed;                 // what the same ground takes at a run
      return { pass: clean.alive && clean.metresBeyondHim > 1 && clean.shouldered === 1 && clean.past && clean.framesOffTheFloor === 0 && clean.biggestStep <= T.runSpeed * DT * 1.02
          && clean.secondsShouldering > open * 1.2 && clean.nearestToHisMiddle > 0.3 && clean.cuts === 1
          && human.alive && human.metresBeyondHim > 1 && human.shouldered === 1
          && !(slow.alive && slow.metresBeyondHim > 0) && slow.shouldered === 0,
        atOnce: clean, afterHalfASecond: human, afterWaiting: slow, sameGroundAtARun: r2(open), ...state() };
    },
    // lean on him. He cannot cut (the test holds his arm), you push into him for four seconds: straight, into each wall,
    // and scrubbing from side to side. You stay on your side of him, on the floor, and once you have come to rest you do not move at all.
    billLean() {
      const out = [];
      for (const [name, off, strafe] of [["straight", 0, null], ["into the left wall", -2, null], ["into the right wall", 2, null], ["scrubbing", 0, ["KeyA", "KeyD"]]]) {
        fresh(); noAnderson();
        place(4.62, 9);
        step(6, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); return G.bill.state !== "hunt"; });
        hold();
        const him = () => window.__uv(bill().anim.root.pos);
        step(60, () => { face(4.62, 30); G.bill.restT = 9; return Math.abs(him()[1] - uv()[1]) > 2.5; });
        const side = Math.sign(uv()[1] - him()[1]);
        let least = 9, outside = 0, rest = 0, biggest = 0, last = uv(), rels = [], shake = 0;
        const t = step(4.5, (t) => {
          G.bill.restT = 9;                                          // (he stands there: this is about his body, not his blade)
          const [pu, pv] = uv(), [hu, hv] = him();
          face(pu + off, pv - side * 3); hold("KeyW", "ShiftLeft", ...(strafe ? [strafe[Math.floor(t / 0.35) % 2]] : []));
          least = Math.min(least, (pv - hv) * side);
          if (pu < 4.17 - 1e-6 || pu > 5.07 + 1e-6) outside++;
          biggest = Math.max(biggest, Math.hypot(pu - last[0], pv - last[1]));
          // against him: your distance from him along the corridor must not buzz (go one way and back from frame to frame). Sliding round him
          // is smooth, so it is the change in the change that is measured; and when you only push, you must come to rest.
          rels = G.bill.touching ? [...rels.slice(-2), (pv - hv) * side] : [];
          if (rels.length === 3 && t > 1.5) { shake = Math.max(shake, Math.abs(rels[2] - 2 * rels[1] + rels[0])); if (!strafe && t > 2.5) rest = Math.max(rest, Math.hypot(pu - last[0], pv - last[1])); }
          last = [pu, pv];
        });
        hold();
        out.push({ how: name, seconds: r2(t), alive: G.mode === "play", through: least <= 0, nearestToHisMiddle: r2(least), framesOffTheFloor: outside, biggestStep: +biggest.toFixed(4), buzzAgainstHim: +shake.toFixed(5), driftAtRest: +rest.toFixed(5), cuts: G.bill.swings });
      }
      return { pass: out.every((o) => o.alive && !o.through && o.nearestToHisMiddle > 0.15 && o.framesOffTheFloor === 0 && o.biggestStep <= T.runSpeed * DT * 1.02 && o.buzzAgainstHim < 0.002 && o.driftAtRest < 0.002 && o.cuts === 0), leans: out, ...state() };
    },
    // and when he is not in the world his body changes nothing: the same walk with it and without it, step for step
    billAbsent() {
      const route = [[4.62, 5.28, 0], [4.62, 8, 0], [4.3, 9.5, 1], [5.0, 11.5, 0], [4.5, 13, 1], [4.62, 10, 0], [4.9, 8.6, 1], [4.62, 5.28, 0], [2.8, 5.3, 0]];   // (u, v, run): short runs, and a wait after each leg
      const walk = () => {
        fresh(); noAnderson(); place(2.6, 5.3);
        const path = []; let billSeen = false;
        for (const [u, v, run] of route) {
          step(20, () => { const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15) return false; face(u, v); hold("KeyW", ...(run ? ["ShiftLeft"] : [])); path.push(cam.position.x, cam.position.z); if (G.bill.state !== "away") billSeen = true; });
          hold(); step(12, () => { path.push(cam.position.x, cam.position.z); return G.noise > 0.05; });      // (and a stop until the floor is quiet: he must not come)
        }
        return { path, billSeen, mode: G.mode };
      };
      const keep = g.collide;
      const a = walk(); g.collide = null;
      let b; try { b = walk(); } finally { g.collide = keep; }
      let worst = 0; for (let i = 0; i < Math.max(a.path.length, b.path.length); i++) worst = Math.max(worst, Math.abs((a.path[i] ?? 1e9) - (b.path[i] ?? 1e9)));
      return { pass: worst <= 1e-6 && a.path.length > 600 && !a.billSeen && !b.billSeen && a.mode === "play" && typeof keep === "function", steps: a.path.length / 2, worstDifference: worst, billSeen: a.billSeen || b.billSeen, ...state() };
    },
    // walking never brings him if you stop now and then; walking without stopping for long enough does
    noise() {
      fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
      place(4.62, 6);
      walkTo(4.62, 30); const afterWalk = G.noise;
      step(T.noiseDrain + 0.5); const afterRest = G.noise;
      return { pass: G.mode === "play" && afterWalk > 0.2 && afterWalk < 0.7 && afterRest === 0 && G.bill.state === "away", afterWalk24m: r2(afterWalk), afterRest: r2(afterRest), ...state() };
    },
    // space: half the speed, and the line runs down instead of up (with the trash it still creeps up)
    sneak() {
      fresh(); noAnderson(); place(4.62, 8);
      step(8, () => { face(4.62, 30); hold("KeyW"); }); const walked = G.noise, v0 = uv()[1];
      step(4, () => { face(4.62, 30); hold("KeyW", "Space"); }); const sneaked = G.noise, went = uv()[1] - v0;
      hold("KeyW", "Space", "ShiftLeft"); step(0.6, () => face(4.62, 30)); const ran = G.noise;      // shift wins: you cannot sneak at a run
      fresh(); noAnderson(); place(2.6, 5.3); use(X.bagAt);
      place(4.62, 8); G.noise = 0.2; step(4, () => { face(4.62, 30); hold("KeyW", "Space"); }); hold(); const bag = G.noise;
      return { pass: G.mode === "play" && walked > 0.15 && sneaked < walked - 0.15 && went > 1.6 && went < 2.6 && ran > sneaked + 0.2 && X.carrying && bag > 0.2 && bag < 0.35,
        noiseAfter8sWalking: r2(walked), thenAfter4sSneaking: r2(sneaked), metresIn4s: r2(went), thenRunning: r2(ran), sneaking4sWithTheBag: r2(bag), ...state() };
    },
    // the creep: still while you meet his eyes, a slow patter while he is merely in view, dashes when he is not; and he does not stop
    creep() {
      const hv = () => window.__uv(and().anim.root.pos)[1];
      fresh(); place(4.62, 6.0);
      const beside = () => { const e = and().eyeWorld(); cam.lookAt(e.x, e.y - 0.1, e.z); cam.rotateY(0.45); };   // he is in view, off to one side
      step(0.3, lookAtHim); const v0 = hv();
      step(1.5, lookAtHim); const held = v0 - hv();                                   // eyes on his: he does not move
      const v1 = hv(); step(3, beside); const crept = v1 - hv(), watchSeen = G.and.watch;
      let still = 0, moving = 0, top = 0; const v2 = hv();
      step(4, () => { face(4.62, 0); const s = and().anim.speed; if (s < 0.02) still++; else moving++; top = Math.max(top, s); });   // back turned
      const dashed = v2 - hv(), gapBefore = hv() - uv()[1], alive = G.mode;
      const logged0 = G.log.filter((l) => l[1].startsWith("closer")).length;
      step(0.3, beside); const startled = G.log.filter((l) => l[1].startsWith("closer")).length > logged0;
      const loom = r2(and().anim.loom);
      const t = step(30, () => face(4.62, 0));                                        // and if you never look again
      return { pass: Math.abs(held) < 0.02 && crept > 0.6 && crept < 1.3 && watchSeen === "seen" && alive === "play" && dashed > 0.6 && dashed < 2.6 && still > 60 && moving > 20 && top > 0.9 && startled && G.mode === "dead" && G.cause === "anderson-close" && t > 2 && t < 14,
        movedWhileEyesMet: r2(held), creptIn3sInView: r2(crept), dashedIn4sUnseen: r2(dashed), ticksStill: still, ticksMoving: moving, topSpeed: r2(top), gapWhenYouLookedBack: r2(gapBefore), startled, loom, thenCaughtAfter: r2(t), ...state() };
    },
    // Esc: nothing moves and no clock runs until you come back
    pause() {
      fresh(); place(4.62, 6.0);
      step(1.5, lookAtHim);                                   // some stare on the meter, so there is something to hold still
      const before = { t: G.t, stare: G.stare, noise: G.noise, him: and().anim.root.pos.toArray().join(), cam: cam.position.toArray().join() };
      g.pause(); const held = G.paused;
      hold("KeyW", "ShiftLeft"); for (let i = 0; i < 180; i++) window.__tick(DT); hold();
      const same = G.t === before.t && G.stare === before.stare && G.noise === before.noise && and().anim.root.pos.toArray().join() === before.him && cam.position.toArray().join() === before.cam;
      g.resume(); step(0.5, lookAtHim);
      return { pass: held && same && !G.paused && G.mode === "play" && G.t > before.t && G.stare > before.stare, frozen: same, ...state() };
    },
    // your body is only ever on the drawn camera: a night with it and a night without it are the same night
    body() {
      const night = (bob) => {
        T.bob = bob; fresh(); G.and.state = "away"; G.and.back = 1e9; and().setVisible(false);
        place(4.62, 6); walkTo(4.62, 12, { run: true }); walkTo(4.62, 9);
        return { at: cam.position.toArray().map((x) => +x.toFixed(6)).join(), q: cam.quaternion.toArray().map((x) => +x.toFixed(6)).join(), noise: +G.noise.toFixed(6), t: +G.t.toFixed(4) };
      };
      const a = night(true), moved = Math.abs(g.body.off.y) + Math.abs(g.body.roll) > 0 || g.body.phase > 3, b = night(false);
      T.bob = true;
      return { pass: a.at === b.at && a.q === b.q && a.noise === b.noise && a.t === b.t && moved && Math.abs(cam.position.y - 1.52) < 1e-9, steps: +g.body.phase.toFixed(1), ...state() };
    },
    // ignore him at your door long enough and he stops waiting; he is back in the corridor soon after
    doorBored() {
      fresh(); place(2.5, 5.3); walkTo(4.62, 5.28); walkTo(2.6, 5.3);
      step(40, () => { face(0, 5.3); return and().anim.peeking !== "hold"; });
      const t = step(T.leanPatience + 6, () => { face(0, 5.3); return G.and.state === "door"; });
      const then = G.and.state, back = G.and.back;
      step(T.sulkAway + 8, () => { face(0, 5.3); return G.and.state !== "block" && G.and.state !== "trail" && G.and.state !== "door"; });
      return { pass: G.mode === "play" && (then === "flee" || then === "away") && back <= T.sulkAway + 0.1 && t > T.leanPatience - 1.5 && ["block", "trail", "door"].includes(G.and.state),
        leanedFor: r2(t), then, awayFor: r2(back), ...state() };
    },
    // at the far end there is nowhere beyond you for him to be: he waits, and is behind you once you head back
    andersonEnd() {
      fresh(); G.and.state = "away"; G.and.back = 0.5; and().setVisible(false);
      place(4.62, 34.2); step(4, () => face(4.62, 0));
      const atEnd = G.and.state;
      walkTo(4.62, 26);
      step(3, () => face(4.62, 0));
      const him = and().hidden ? null : r2(window.__uv(and().anim.root.pos)[1]);
      return { pass: G.mode === "play" && atEnd === "away" && G.and.state !== "away" && him !== null && him > 30, whileAtTheEnd: atEnd, thenAtV: him, ...state() };
    },
    // the trash: it triples your footsteps, and running drops it
    bag() {
      fresh(); noAnderson();
      place(4.62, 8); step(5, () => { face(4.62, 30); hold("KeyW"); }); hold(); const bare = G.noise;
      fresh(); noAnderson();
      place(2.6, 5.3); const spot = use(X.bagAt), took = X.carrying;
      place(4.62, 8); G.noise = 0; step(5, () => { face(4.62, 30); hold("KeyW"); }); hold(); const loaded = G.noise;
      quiet(); step(1.2, () => { face(4.62, 30); hold("KeyW", "ShiftLeft"); }); hold();
      const first = { mode: G.mode, carrying: X.carrying, drops: X.drops, noise: G.noise };
      // dropped as you go through the restroom door (the bag is still in the air when your hands go): it lands all the
      // same. It used to be nowhere for the rest of the night, and the bed kept saying "the trash first".
      fresh(); noAnderson(); E.skipTo("pee", { knowTrash: true }); place(2.6, 5.3); use(X.bagAt); const took2 = X.carrying;
      place(4.9, 33.0); G.noise = 0; step(1.5, () => { face(4.9, 37); hold("KeyW", "ShiftLeft"); return X.carrying; }); hold();
      const droppedAt = uv().map(r2); use(at.door); const wentIn = !!E.inside, midAir = !E.props.bag.on; step(1.5);
      const landed = [took2, !X.carrying, wentIn, E.props.bag.on, r2(E.props.bag.mesh.position.distanceTo(X.bagAt))].join();
      fresh();
      return { pass: first.mode === "play" && spot === "bag" && took && loaded > bare * (T.bagNoise - 0.4) && !first.carrying && first.drops === 1 && first.noise >= T.dropNoise - 0.05 && landed === "true,true,true,true,0",
        noiseIn5sBare: r2(bare), noiseIn5sWithBag: r2(loaded), droppedByRunning: !first.carrying, drops: first.drops, noiseAfterDrop: r2(first.noise),
        droppedGoingThroughTheRestroomDoor: landed, wasStillInTheAirAsYouWentIn: midAir, droppedAt, ...state() };
    },
    // the RA: three knocks close together wake him; spaced out they do not; hurried, they wake Bill instead
    knock() {
      const knocks = (n, every) => { for (let i = 0; i < n; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(every, () => aim(at.ra)); } };
      fresh(); noAnderson(); E.skipTo("ra"); place(5.0, 36.4);
      knocks(1, 2.6); const lapsed = X.knocks;                                   // one knock and a long wait: he drifts off
      quiet(0.01);
      knocks(3, 1.2); const peak = G.noise;
      step(4, () => { aim(at.ra); return !X.slipOut; });
      const slip = X.slipOut, billA = G.bill.state, got = use(at.slip), stepA = X.step;
      fresh(); noAnderson(); E.skipTo("ra"); place(5.0, 36.4); G.noise = 0.35;      // you walked here without stopping
      knocks(3, 0.85); step(0.2);
      const billB = G.bill.state;
      return { pass: lapsed === 0 && slip && billA === "away" && got === "slip" && stepA === "code" && billB === "hunt",
        afterOneKnockAndAWait: lapsed, noiseAfterThreePaced: r2(peak), slipCame: slip, billWhenPaced: billA, picked: got, stepThen: stepA, billWhenHurried: billB, ...state() };
    },
    // the restroom is a place (src/game/stall.js), and the way in and out of it is under black: the room is never up before
    // the picture has gone dark, it is up by the time the dark lifts, and the moment you leave it is the corridor again,
    // under black. Whoever stands at the door afterwards stands in its light; someone trying the handle breaks it. At the tap
    // the room is told so (it turns you to the basin and the glass: that part is drawing, and is looked at, not tested).
    stallPlace() {
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(4.9, 34.27);
      use(at.door);
      const v = E.stall, veil = () => +E.dom.stall.style.opacity;
      let early = 0, upAt = null, darkest = 0, clear = null;
      step(3, (t) => {
        darkest = Math.max(darkest, veil());
        if (v.on && upAt === null) { upAt = t; if (veil() < 0.99) early++; }
        if (upAt !== null && clear === null && veil() < 0.02) clear = t;
      });
      const inThere = v.on && veil() === 0, quietDoor = v.feet === 0 && v.gap === 1 && v.knock === 0;
      const tried = g.director.fire("stallKnock"); step(0.2); const broke = v.gap < 1 && v.knock === 1; step(2); const mended = v.gap === 1 && v.knock === 0;
      step(T.peeTime + 3, () => { hold("KeyE"); return !X.peed; }); hold();
      g.onKey("KeyE"); step(0.1); const shook = v.flush > 0;
      // he comes to the door: stay in (washing), and his feet are in the light before you are out
      let feet = 0, tap = 0; const before = v.wash; g.onKey("KeyE"); step(T.washTime - 0.2, () => { feet = Math.max(feet, v.feet); tap = Math.max(tap, v.wash); });
      const stillIn = E.inside; step(6, () => { feet = Math.max(feet, v.feet); return feet < 0.99; });      // you stay; he arrives
      const said = E.dom.read.innerText.toLowerCase().includes("not the ra"), waited = E.inside && X.inside.sub === "done";
      hold("KeyS"); step(1, () => E.inside); hold();
      const out = !E.inside && !v.on, blackOut = veil() > 0.9, cutsAtOnce = !!bill().swinging; step(T.billDoorRest - 0.1); const held = !bill().swinging;
      step(1.5); const corridor = veil() === 0 && !v.on;
      return { pass: early === 0 && upAt !== null && upAt < 1.3 && darkest >= 0.99 && clear !== null && clear < 2.4 && inThere && quietDoor && !!tried && broke && mended && shook && before < 0 && tap > T.washTime - 1 && stillIn && feet >= 0.99 && said && waited && out && blackOut && !cutsAtOnce && held && corridor,
        roomUpAfter: r2(upAt ?? -1), upBeforeTheDark: early, darkLiftedAfter: r2(clear ?? -1), handleTried: broke, lightMended: mended, flushShook: shook, secondsAtTheTap: r2(tap), hisFeetInTheLight: r2(feet), saidSo: said, stayedUntilYouChose: waited, noCutUnderBlack: !cutsAtOnce && held, outUnderBlack: blackOut, corridorAgain: corridor, ...state() };
    },
    // the pee, the flush (Bill, every time), the hands
    flush() {
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(4.9, 34.27);
      const spot = use(at.door), inside = E.inside, walked = (() => { const a = uv(); step(0.5, () => hold("KeyW")); hold(); const b = uv(); return Math.hypot(a[0] - b[0], a[1] - b[1]); })();
      step(3, () => hold()); const idle = X.peed;                                  // not holding E: nothing happens
      const held = step(T.peeTime + 3, () => { hold("KeyE"); return !X.peed; }); hold();
      const billBefore = G.bill.state;
      g.onKey("KeyE"); step(0.1); const flushed = X.flushed, billAfter = G.bill.state, from = bill() ? r2(window.__uv(bill().anim.root.pos)[1]) : null;
      g.onKey("KeyE"); step(T.washTime + 0.3); const stays = E.inside && X.washed;      // washed, and still in there: nothing puts you out
      hold("KeyS"); step(0.2); hold();
      return { pass: G.mode === "play" && spot === "door" && inside && walked < 0.01 && !idle && X.peed && flushed && billBefore === "away" && billAfter === "hunt" && X.washed && stays && !E.inside && X.step === "bed",
        wentIn: inside, movedWhileInside: r2(walked), secondsHeld: r2(held), billBefore, billAfter, billCameFromV: from, washed: X.washed, stepThen: X.step, ...state() };
    },
    // bed ends the night, and only when everything is done
    bed() {
      fresh(); noAnderson(); place(-0.2, 4.75);
      const spot = use(at.bed), early = G.mode;
      E.skipTo("bed", { peed: true, flushed: true }); use(at.bed); const noTrash = G.mode;
      E.skipTo("bed", { trashDone: true }); use(at.bed);
      const card = (G.endData ? [G.endData.title, G.endData.sub, ...G.endData.lines].join(" ") : "").toLowerCase();
      return { pass: spot === "bed" && early === "play" && noTrash === "play" && G.mode === "won" && card.includes("back in bed") && card.includes("hands"),
        beforePeeing: early, withTheTrashStillThere: noTrash, card: card.replace(/\s+/g, " ").slice(0, 160), ...state() };
    },
    // the old ending is gone: standing at the restroom door wins nothing
    win() {
      fresh(); noAnderson(); place(4.9, 34.27); step(3, () => face(6.0, 34.27));
      const atDoor = G.mode;
      E.skipTo("bed", { trashDone: true, peed: true, flushed: true, washed: true });
      place(4.62, 5.28); walkTo(2.6, 5.3); walkTo(-0.2, 4.75); use(at.bed);
      return { pass: atDoor === "play" && G.mode === "won", atTheRestroomDoor: atDoor, ...state() };
    },
    // the whole night, played carefully by a script: every errand, both rituals, the cut dodged, bed
    chain() {
      fresh(); const log = {}, t = {};
      place(2.6, 5.3);
      log.note = use(at.note); log.bag = use(X.bagAt);
      t.ritual1 = doRitual(); log.gone1 = G.and.state;
      walkQuiet(4.62, 5.28); walkQuiet(4.9, 29.63); log.trash = use(at.trash); t.trash = r2(G.t);
      walkQuiet(4.9, 34.27); log.locked = use(at.door); log.afterDoor = X.step;
      step(8, () => { aim(at.board); return X.step === "board"; }); log.afterBoard = X.step;
      walkQuiet(5.0, 36.4); quiet(0.01);
      for (let i = 0; i < 3; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(1.2, () => aim(at.ra)); }
      step(4, () => { aim(at.ra); return !X.slipOut; });
      log.slip = use(at.slip); log.afterSlip = X.step; t.code = r2(G.t);
      quiet(); walkQuiet(4.9, 34.27); log.codeDoor = use(at.door); step(12, () => E.inside); log.afterNoPaper = X.step;
      const woken0 = G.eth.woken; log.heardTheBag = woken0;      // (the bag rustled past his lobby on the way up: he was up for that, and has lain down since)
      walkQuiet(...IN[0]); walkQuiet(...IN[1]); walkQuiet(9.3, 17.0); log.roll = use(at.roll); log.afterRoll = X.step; t.roll = r2(G.t);
      const stillThere = [G.eth.state, G.eth.woken - woken0].join();      // (at the tree, the roll in hand: he has not stirred)
      walkQuiet(...IN[1]); walkQuiet(...IN[0]); log.ethan = stillThere; log.wokenOnTheWayOut = G.eth.woken - woken0;      // (the lift may come on its own as you leave, and its doors wake him: out at a walk)
      log.andersonAfterTree = G.and.state;
      if (G.and.state !== "away") { walkQuiet(4.62, 6.5); t.ritual2 = doRitual(); log.gone2 = G.and.state; }
      walkQuiet(4.62, 5.28); walkQuiet(4.9, 34.27); t.backAtRestroom = r2(G.t);
      log.peeDoor = use(at.door);
      step(T.peeTime + 4, () => { hold("KeyE"); return !X.peed; }); hold();
      g.onKey("KeyE"); step(0.1); log.billAfterFlush = G.bill.state;
      hold("KeyS"); step(0.2); hold(); log.outside = !E.inside; t.flushed = r2(G.t);
      // Bill is between you and bed, and he is solid. Let him come, get out from under the cut, and shoulder past him while he gathers himself.
      const him = () => window.__uv(bill().anim.root.pos);
      step(40, () => {
        const b = bill(), [hu, hv] = him(); face(hu, hv, 1.4);
        if (b.swinging === "windup" && b.anim.sw.t > 0.3) hold("KeyS", "ShiftLeft");
        if (G.bill.misses) { hold(); return false; }
      });
      log.missed = G.bill.misses; t.dodged = r2(G.t);
      step(30, () => { const [pu, pv] = uv(); if (pv < 6) return false; face(4.62, 5.28); hold("KeyW", "ShiftLeft"); });
      walkTo(4.62, 5.28, { run: true }); walkTo(2.6, 5.3, { run: true }); hold();
      log.homeAlive = G.mode; t.home = r2(G.t); log.shouldered = G.bill.passes; log.stoppedByHim = G.bill.blocks;
      step(90, () => { face(0, 5.3); return G.bill.state !== "away"; });
      walkTo(-0.2, 4.75);
      // if he has come back and is at your door, send him off first
      if (G.and.state === "door") { step(40, () => { face(0, 5.3); return and().anim.peeking !== "hold"; }); step(8, () => { lookAtHim(); return G.and.state === "door"; }); }
      log.bed = use(at.bed);
      const want = { note: "note", bag: "bag", trash: "trash", locked: "door", afterDoor: "board", afterBoard: "ra", slip: "slip", afterSlip: "code", codeDoor: "door", afterNoPaper: "tp", roll: "roll", afterRoll: "pee", peeDoor: "door", billAfterFlush: "hunt", outside: true, homeAlive: "play", bed: "bed", ethan: "nest,0", heardTheBag: 1 };
      const wrong = Object.keys(want).filter((k) => log[k] !== want[k]);
      return { pass: G.mode === "won" && !wrong.length && log.missed >= 1 && log.shouldered >= 1, wrong, minutes: r2(G.t / 60), times: t, log, ...state() };
    },
    // ---- later nights (src/game/errands.js CHAINS). The first night is the first chain and nothing else; after it the two
    // others take turns; each puts its own things in the world and its own list on the phone.
    nightKinds() {
      const see = (level) => { window.__free(false); hold(); g.startPlay(level); return { kind: E.night, chain: E.chain.join(" "), code: X.code, deskRoll: E.props.deskRoll.on, closedNotice: E.props.closed.on }; };
      const n = [0, 1, 2, 3, 4].map(see);
      fresh(); const back = { kind: E.night, chain: E.chain.join(" "), deskRoll: E.props.deskRoll.on, closedNotice: E.props.closed.on };
      const first = "go board ra code tp pee bed";
      return { pass: n[0].kind === 0 && n[0].chain === first && n[0].code === "0420" && !n[0].deskRoll && !n[0].closedNotice
          && n[1].kind === 1 && n[1].chain === "go lift ra code home pee bed" && n[1].code === "0421" && n[1].deskRoll && !n[1].closedNotice
          && n[2].kind === 2 && n[2].chain === "go board part2 ra code tp pee bed" && n[2].code === "0420" && !n[2].deskRoll && n[2].closedNotice
          && n[3].kind === 1 && n[4].kind === 2 && back.kind === 0 && back.chain === first && !back.deskRoll && !back.closedNotice,
        nights: n.map((x) => x.kind), second: n[1], third: n[2], firstAgain: back, ...state() };
    },
    // the next night: the code is in the lift. It comes when it is called and not before, it is loud, it does not wait
    // for ever (but it comes again), the slip wants the RA's initials, and the paper is on your desk, not on the tree.
    nightLift() {
      const begin = () => { window.__free(false); hold(); g.startPlay(1); clock = 0; noAnderson(); };
      const read = () => E.dom.read.innerText.toLowerCase(), phone = () => E.dom.phone.innerText.toLowerCase();
      begin(); E.skipTo("go", { knowTrash: true, trashDone: true }); place(4.9, 34.27);
      const door = use(at.door), afterDoor = X.step, notice = read().includes("lift"); step(0.3); const listed = phone().includes("lift");
      use(at.door); const stillLocked = X.step === "lift" && !E.inside;
      place(at.liftStand[0], at.liftStand[1]); quiet(0.01);
      const call = use(at.lift), busy = X.liftBusy, noise0 = G.noise;
      step(T.liftWait - 0.4, () => aim(at.lift)); const early = X.liftOpen;
      let peak = 0; step(1, () => { aim(at.liftSlip); peak = Math.max(peak, G.noise); }); const here = X.liftOpen, slipThere = E.props.slip.on, louder = peak > noise0 + T.liftNoise * 0.5, doors = window.__lift.target === 1;
      step(T.liftStay + 0.6, () => aim(at.lift)); const went = !X.liftOpen && !X.liftBusy && !E.props.slip.on && X.step === "lift", shut = window.__lift.target === 0;
      const again = use(at.lift); step(T.liftWait + 0.4, () => aim(at.liftSlip));
      const slip = use(at.liftSlip), afterSlip = X.step, paper = read().includes("initialled"); step(3.6); const leftAfter = !X.liftOpen;
      // the RA: the same three knocks, and what comes back
      place(5.0, 36.4); quiet(0.01);
      for (let i = 0; i < 3; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(1.2, () => aim(at.ra)); }
      step(4, () => { aim(at.ra); return !X.slipOut; }); const back = use(at.slip), afterBack = X.step, initials = read().includes("initialled");
      // the code, no paper, and where the paper is
      quiet(); place(4.9, 34.27); aim(at.door); step(DT * 3, () => aim(at.door)); const label = E.dom.prompt.innerText.toLowerCase();
      use(at.door); const inNoPaper = E.inside && X.inside.kind === "notp"; step(4.6); const desk = read().includes("desk"); step(12, () => E.inside);
      const afterNoPaper = X.step; use(at.door); const notYet = !E.inside;
      place(9.3, 17.0); aim(at.roll); step(DT * 3, () => aim(at.roll)); const treeOffered = X.spot?.id === "roll";
      place(0.95, 5.75); const roll = use(at.deskRoll), afterRoll = X.step, has = X.hasRoll, deskBare = !E.props.deskRoll.on;
      // ...and if you took it before you were sent for it, the door lets you straight in
      begin(); place(0.95, 5.75); const early2 = use(at.deskRoll), kept = X.hasRoll && X.step === "go";
      E.skipTo("code", { knowTrash: true, trashDone: true, hasRoll: true }); place(4.9, 34.27); use(at.door); step(1.5);
      const straightIn = E.inside && X.inside.kind === "pee" && X.step === "pee";
      fresh();
      return { pass: door === "door" && afterDoor === "lift" && notice && listed && stillLocked && call === "lift" && busy && !early && here && slipThere && louder && doors && went && shut
          && again === "lift" && slip === "liftSlip" && afterSlip === "ra" && paper && leftAfter && back === "slip" && afterBack === "code" && initials && label.includes("0421")
          && inNoPaper && desk && afterNoPaper === "home" && notYet && !treeOffered && roll === "deskRoll" && afterRoll === "pee" && has && deskBare
          && early2 === "deskRoll" && kept && straightIn,
        afterDoor, openedEarly: early, openedOnTime: here, slipOnItsFloor: slipThere, louder, wentWithoutYou: went, afterSlip, afterInitials: afterBack, label, afterNoPaper, treeOffered, afterRoll, tookItEarly: kept, straightIn, ...state() };
    },
    // the night after that: the trash room is shut. You find that out at the trash room; the bag goes by the lift; and the code
    // is passed from the board to that same notice to the RA, in whichever order you come to them.
    nightClosed() {
      const begin = () => { window.__free(false); hold(); g.startPlay(2); clock = 0; noAnderson(); };
      const read = () => E.dom.read.innerText.toLowerCase(), phone = () => E.dom.phone.innerText.toLowerCase();
      begin(); place(2.6, 5.3); use(at.note); use(X.bagAt); const carrying = X.carrying;
      place(4.9, 29.63); aim(at.trash); step(DT * 3, () => aim(at.trash)); const canThrow = X.spot?.id === "trash";
      place(4.9, 29.0); const notice = use(at.closed), known = X.knowClosed, text = read().includes("by the lift"), still = X.carrying && !X.trashDone; step(0.3); const listed = phone().includes("by the lift");
      place(-0.2, 4.75); use(at.bed); const noBed = G.mode === "play";
      place(at.liftStand[0], at.liftStand[1]); const left = use(at.liftBagAim), done = X.trashDone && !X.carrying; step(1); const bagThere = E.props.bag.on && E.props.bag.mesh.position.distanceTo(at.liftBag) < 0.05;
      // the code: the door, the board (which sends you to the notice you have already read), the RA
      place(4.9, 34.27); use(at.door); const afterDoor = X.step;
      step(8, () => { aim(at.board); return X.step === "board"; }); const afterBoard = X.step, board = read().includes("trash room");
      // ...and in the other order: the board first, then the notice
      begin(); E.skipTo("board", { knowTrash: true }); place(4.9, 34.27);
      step(8, () => { aim(at.board); return X.step === "board"; }); const afterBoard2 = X.step; use(at.door); const locked = !E.inside && X.step === "part2";
      place(4.9, 29.0); const notice2 = use(at.closed), afterNotice = X.step;
      place(5.0, 36.4); quiet(0.01);
      for (let i = 0; i < 3; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(1.2, () => aim(at.ra)); }
      step(4, () => { aim(at.ra); return !X.slipOut; }); use(at.slip); const afterSlip = X.step, same = read().includes("same code");
      quiet(); place(4.9, 34.27); use(at.door); step(12, () => E.inside); const afterNoPaper = X.step;
      place(9.3, 17.0); const roll = use(at.roll), afterRoll = X.step;
      fresh();
      return { pass: carrying && !canThrow && notice === "closed" && known && text && still && listed && noBed && left === "liftBag" && done && bagThere && afterDoor === "board" && afterBoard === "ra" && board
          && afterBoard2 === "part2" && locked && notice2 === "closed" && afterNotice === "ra" && afterSlip === "code" && same && afterNoPaper === "tp" && roll === "roll" && afterRoll === "pee",
        canThrowItIn: canThrow, readAtTheTrashRoom: known, stillHoldingIt: still, bedRefused: noBed, leftByTheLift: done, bagThere, afterBoardHavingReadIt: afterBoard, afterBoardNotHavingReadIt: afterBoard2, afterNotice, afterSlip, afterNoPaper, afterRoll, ...state() };
    },
    // Each of them, played from the couch to the bed by a careful script with the two who can hurt you in the world: the
    // door ritual whenever he is back and the way on is his, the lift waited for, the cut got out from under, bed.
    nightTwo() { return laterNight(1); },
    nightThree() { return laterNight(2); },
    // the story: lines are said once a night and come back the next; the night turns in chapters; things are read as what they are
    story() {
      G.runs = 0; fresh(); step(DT * 2);      // ("and i have to pee." is asked for in the night's first tick, and until it has been said)
      const woke = g.voice.text, next = g.voice.queue.map((q) => q.text);
      const once = [g.think("loud"), g.think("loud")];
      g.voice.clear();      // (the waking lines are still up at t = 0: nobody is in the corridor that soon, and three may wait)
      place(4.62, 6.0); step(0.4, () => face(4.62, 0)); const hall = !!g.voice.said.hall;
      step(1.2, lookAtHim); const eyes = !!g.voice.said.eyes, gaze = !!g.voice.said.gaze;
      noAnderson(); g.voice.clear(); place(4.9, 34.27); const spot = use(at.door); step(0.3);
      const chap = g.ui.chapter.innerText.toLowerCase().replace(/\s+/g, " "), kind = E.dom.read.dataset.kind, sheet = E.dom.read.innerText.toLowerCase(), phoneUp = E.dom.phone.classList.contains("up");
      const listed = E.dom.phone.innerText.toLowerCase().includes("locked"), thought = !!g.voice.said.lockedAfter;
      fresh(); const woke2 = g.voice.text, onceAgain = g.think("loud");
      return { pass: woke.startsWith("4:07. i fell asleep") && next.some((t) => t.includes("pee")) && once[0] === true && once[1] === false && hall && eyes && gaze && spot === "door" && chap.includes("res life") && kind === "print" && sheet.includes("code changed") && phoneUp && listed && thought && woke2 === "4:07. again." && onceAgain === true,
        woke, next, saidOnceThenNot: once, hall, eyes, gaze, chapter: chap, readAs: kind, phoneUp, listed, secondNight: woke2, ruleLineAgainNextNight: onceAgain, ...state() };
    },
    // ---- the voice: one line at a time, and a rule that was asked for is read. (A line's once-a-night key used to be
    // spent when it was asked for: an urgent line then wiped it before it was drawn, and that had been its one telling.)
    voice() {
      const v = g.voice, LINES_BILL = "metal, dragging", q = () => v.queue.map((x) => x.once ?? x.text).join();
      fresh(); noAnderson(); v.clear(); v.said = {};
      // a rule showing and a rule waiting, then something urgent: both rules are still to come, in order
      v.say("rule one.", 4, "r1", 1); v.say("rule two.", 4, "r2", 1); v.say("now!", 2, "n1", 2);
      const afterUrgent = [v.text, q(), !!v.said.r1, !!v.said.r2].join("|");
      // ...a remark that was waiting is dropped, and may be asked for again; so may an urgent line cut off unread
      v.clear(); v.said = {}; v.say("rule one.", 4, "r1", 1); v.say("a remark.", 3, "m1", 0); v.say("now!", 2, "n1", 2); v.say("now, again!", 2, "n2", 2);
      const dropped = [v.text, q(), !!v.said.m1, !!v.said.n1, !!v.said.n2].join("|"), remarkAgain = v.say("a remark.", 3, "m1", 0);
      // a rule goes in front of the remarks that are waiting; a fourth line takes the place of the least of three
      v.clear(); v.said = {}; v.say("showing.", 4, "s", 1); v.say("remark a.", 3, "ma", 0); v.say("remark b.", 3, "mb", 0); v.say("a rule.", 3, "ru", 1);
      const order = q(); v.say("another rule.", 3, "ru2", 1); const full = [q(), !!v.said.mb, !!v.said.ma].join("|");
      // a line that is waiting can be hurried: it is on the screen now, and what it cut off waits
      v.clear(); v.said = {}; v.say("showing.", 4, "s", 1); v.say("urgent later.", 3, "u", 1); const hurried = [v.hurry("u"), v.text, q(), v.hurry("u")].join("|");
      // something you did does not talk over an unread line about one of them: it is next. And a line still waiting can be taken back.
      v.clear(); v.said = {}; v.say("the sword.", 4, "d", 3); v.say("you did that.", 3, "y", 2); v.say("stale.", 3, "st", 1);
      const danger = [v.text, q(), v.drop("st"), q(), !!v.said.st].join("|");
      // a line that waited is not said once it is no longer so; nor is one on the screen left up; and a "now" that had to wait too long is about nothing
      v.clear(); v.said = {}; let so = true; v.say("showing.", 2.4, "s", 1); v.say("only while so.", 3, "ok1", 1, null, () => so); so = false; for (let i = 0; i < 200; i++) v.update(DT);
      const notSaid = [v.text, !!v.said.ok1].join("|"); so = true; v.say("only while so.", 3, "ok1", 1, null, () => so); const up = v.text; so = false; v.update(DT); const takenDown = [up, v.text, !!v.said.ok1].join("|");
      v.clear(); v.said = {}; v.say("the sword.", 5, "d", 3); v.say("you did that.", 3, "y", 2); v.say("no, this.", 3, "y2", 2); const oneNow = q(); for (let i = 0; i < 60 * 5.2; i++) v.update(DT); const staleNow = [v.text, !!v.said.y2, !!v.said.y].join("|");
      // read to the end, a line is spent for the night
      v.clear(); v.said = {}; v.say("read me.", 2.4, "rd", 1); for (let i = 0; i < 200; i++) v.update(DT); const spent = [v.text, v.say("read me.", 2.4, "rd", 1)].join("|");
      // the shorter second form of a line only once its first has been drawn, this run of tries
      v.clear(); v.said = {}; v.met = {}; const runs = G.runs; G.runs = 3;
      g.hint("floor", null, null, 2); const first = v.text; g.hint("floor", null, null, 2); const second = v.text; G.runs = runs;
      // and in the game: three knocks close together fill the line. What is on the screen is the sword coming, and the
      // line that says where he does not follow is waiting behind it, not gone.
      window.__free(false); hold(); g.startPlay(0); clock = 0; noAnderson(); E.skipTo("ra", { knowTrash: true, trashDone: true }); place(5.0, 36.4); quiet(0.01); v.clear();
      for (let i = 0; i < 3; i++) { aim(at.ra); step(DT * 2, () => aim(at.ra)); g.onKey("KeyE"); step(0.86, () => aim(at.ra)); }
      const billCame = G.bill.state, onScreen = v.text, roomWaits = v.queue.some((x) => x.once === "room") || v.text.startsWith("my room");
      v.met = {}; step(12, () => aim(at.ra)); const roomRead = !!v.met.room, slipRead = !!v.met.slipOut, loudAfterHim = !!v.met.loud;
      fresh();
      return { pass: afterUrgent === "now!|r1,r2|true|true" && dropped === "now, again!|r1|false|true|true" && remarkAgain === true && order === "ru,ma,mb" && full === "ru,ru2,ma,mb|true|true"
          && notSaid === "|false" && takenDown === "only while so.||false" && oneNow === "y2" && staleNow === "|false|false"
          && hurried === "true|urgent later.|s|false" && danger === "the sword.|y,st|true|y|false" && spent === "|false" && first.includes("too many elbows") && second.includes("again")
          && billCame === "hunt" && onScreen.startsWith(LINES_BILL) && roomWaits && roomRead && slipRead && !loudAfterHim,
        afterUrgent, dropped, remarkAgain, order, full, hurried, spent, first: first.slice(0, 40), second: second.slice(0, 40), notSaid, takenDown, oneNow, staleNow, danger, threeKnocks: { billCame, onScreen: onScreen.slice(0, 50), roomWaits, roomRead, slipRead, tooLoudSaidAfterHeCame: loudAfterHim }, ...state() };
    },
    // the front end: every screen is reachable by keys, a menu swallows the game's keys, and an ending leads somewhere
    menus() {
      g.showTitle(); const title = [G.mode, g.front.screen, G.runs].join(), lines = g.front.state.items.map((i) => i.label()).join();
      g.onKey("ArrowDown"); g.onKey("Enter"); const how = g.front.screen; g.onKey("Escape"); const backFromHow = g.front.screen;
      const rBlocked = g.onKey("KeyR");                                          // under a menu the lights key is the menu's, and does nothing
      g.onKey("ArrowUp"); g.onKey("Enter"); const begun = [G.mode, g.front.open, G.runs].join();
      for (let i = 0; i < 60 * 12 && G.mode === "intro"; i++) window.__tick(DT);
      const playing = G.mode;
      g.onKey("Escape"); const paused = [G.paused, g.front.screen].join(), t0 = G.t;
      for (let i = 0; i < 30; i++) window.__tick(DT);
      g.onKey("Tab"); g.onKey("KeyM"); const frozen = G.t === t0 && g.front.screen === "pause";     // keys that are the game's do nothing under a menu
      g.onKey("Escape"); const resumed = [G.paused, g.front.open].join();
      place(4.62, 6.0); step(15, lookAtHim);                                     // die
      for (let i = 0; i < 70; i++) window.__tick(DT);
      const dead = [G.mode, g.front.screen].join(), card = g.front.text().toLowerCase().replace(/\s+/g, " ");
      g.front.state.guard = 0; g.onKey("Enter"); const again = [G.mode, G.runs].join();
      for (let i = 0; i < 60 * 12 && G.mode === "intro"; i++) window.__tick(DT);
      g.pause(); g.onKey("ArrowUp"); g.onKey("Enter"); const gaveUp = [G.mode, g.front.screen, G.paused, G.runs].join();
      return { pass: title === "title,title,0" && lines === "begin,how to play,options,free roam,records,credits" && how === "how" && backFromHow === "title" && rBlocked === true && begun === "intro,false,1" && playing === "play" && paused === "true,pause" && frozen && resumed === "false,false"
          && dead === "dead,dead" && card.includes("night 1") && card.includes("he saw you see him") && card.includes("wake up again") && again === "intro,2" && gaveUp === "title,title,false,0",
        title, titleLines: lines, how, backFromHow, begun, playing, paused, frozenWhilePaused: frozen, resumed, dead, card: card.slice(0, 120), again, gaveUp };
    },
    // the options: changed from the menu, they take effect at once and are still there after a reload (and this puts them back)
    options() {
      const KEY = "gottap.options.v1"; let kept = null; try { kept = localStorage.getItem(KEY); } catch { /* no storage */ }
      const was = { ...g.opts };
      g.showTitle(); g.front.show("options");
      g.onKey("Enter"); const sound = g.opts.sound;                              // sound: toggled
      g.onKey("ArrowDown"); g.onKey("Enter"); const bob = [g.opts.bob, T.bob].join();
      g.onKey("ArrowDown"); g.onKey("ArrowRight"); g.onKey("ArrowRight"); const sens = g.opts.sens;
      g.onKey("ArrowDown"); g.onKey("ArrowRight"); const quality = g.opts.quality;         // the picture: auto -> low
      const stored = loadOptions();
      g.onKey("ArrowLeft"); g.onKey("ArrowUp");
      // put everything back, through the same door
      g.onKey("ArrowLeft"); g.onKey("ArrowLeft"); g.onKey("ArrowUp"); g.onKey("Enter"); g.onKey("ArrowUp"); g.onKey("Enter");
      const back = g.opts.sound === was.sound && g.opts.bob === was.bob && Math.abs(g.opts.sens - was.sens) < 1e-6 && T.bob === was.bob && g.opts.quality === was.quality;
      try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); } catch { /* no storage */ }
      g.front.show("title");
      return { pass: sound === !was.sound && bob === [!was.bob, !was.bob].join() && sens > was.sens + 0.3 && quality !== was.quality && stored.sound === sound && stored.bob === !was.bob && Math.abs(stored.sens - sens) < 0.01 && stored.quality === quality && back,
        soundAfterToggle: sound, bobAfterToggle: bob, sensAfterTwoSteps: r2(sens), pictureAfterOneStep: quality, stored, putBack: back };
    },
    // a held key is held, not pressed again and again: holding E through the pee must not flush for you
    heldKey() {
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(4.9, 34.27); use(at.door);
      step(T.peeTime + 3, () => { hold("KeyE"); return !X.peed; });
      const press = (repeat) => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", key: "e", repeat, bubbles: true }));
      press(true); press(true); step(0.1, () => hold("KeyE")); const afterHolding = X.flushed;
      hold(); press(false); step(0.1); const afterPressing = X.flushed;
      hold();
      return { pass: X.peed && afterHolding === false && afterPressing === true, peed: X.peed, flushedByHolding: afterHolding, flushedByPressing: afterPressing, ...state() };
    },
    // what you carry is in your hands (in the picture only): it comes up when you take it, swings as you walk, settles, and leaves when it is thrown
    hands() {
      const H = g.hands, bagIt = H.items.bag;
      fresh(); noAnderson(); place(2.6, 5.3);
      const before = H.holding("bag");
      use(X.bagAt); const flying0 = H.flights.length; step(0.8); const held = H.holding("bag"), worldGone = !E.props.bag.on;
      place(4.62, 8); let swing = 0; step(3, () => { face(4.62, 30); hold("KeyW"); swing = Math.max(swing, Math.abs(bagIt.ax)); }); hold();
      step(4); const settled = Math.abs(bagIt.ax) + Math.abs(bagIt.vx) * 0.2;
      const eye = cam.position.y;                                                  // the rules' camera never knows any of it
      place(4.9, 29.63); const spot = use(at.trash), flying = H.flights.length, doneAtOnce = X.trashDone;
      // (on the tick it lands it is the one on the floor, not also one more at your lowered hand)
      let inHandAsItLands = null; step(1.0, () => { if (inHandAsItLands === null && flying === 1 && H.flights.length === 0) inHandAsItLands = bagIt.prop.on; });
      const landed = E.props.bag.on && E.props.bag.mesh.position.distanceTo(at.trashIn) < 0.01 && !H.holding("bag") && H.flights.length === 0;
      E.skipTo("tp", { trashDone: true }); place(9.3, 17.0); use(at.roll); step(0.8); const roll = H.holding("roll") && !E.props.roll1.on;
      X.peed = true; step(0.6); const rollGone = !H.holding("roll");
      return { pass: !before && flying0 === 1 && held && worldGone && swing > 0.03 && settled < 0.06 && Math.abs(eye - 1.52) < 1e-9 && spot === "trash" && flying === 1 && doneAtOnce && landed && inHandAsItLands === false && roll && rollGone,
        heldAfterTaking: held, stillDrawnInYourHandAsItLands: inHandAsItLands, swungTo: r2(swing), settledTo: r2(settled), thrown: flying === 1, landedInTheTrashRoom: landed, rollInHand: roll, rollGoneAfterPee: rollGone, ...state() };
    },
    // the left button is E: it uses what you look at, it can be held, and under a menu it is the menu's
    click() {
      fresh(); noAnderson(); place(2.6, 5.3);
      aim(X.bagAt); step(DT * 2, () => aim(X.bagAt)); const had = X.spot?.id;
      const took = g.onKey("Mouse0") === true && X.carrying;
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(4.9, 34.27);
      aim(at.door); step(DT * 2, () => aim(at.door)); g.onKey("Mouse0"); const inside = E.inside;
      const heldFor = step(T.peeTime + 3, () => { hold("Mouse0"); return !X.peed; }); hold();
      g.pause(); g.onKey("Mouse0"); const menuAte = !X.flushed && G.paused; g.resume();
      return { pass: had === "bag" && took && inside && X.peed && heldFor > T.peeTime - 0.5 && menuAte, lookedAt: had, took, wentIn: inside, peedByHolding: X.peed, underAMenuItDoesNothing: menuAte, ...state() };
    },
    // being taken is a scene with a beginning and an end: you are turned, drawn in, the picture closes, and it is over in its own fixed time
    caught() {
      fresh(); const fov = cam.fov; place(4.62, 6.0);
      let n = 0; while (G.mode === "play" && n++ < 600) { lookAtHim(); window.__tick(DT); }
      const began = G.mode, p0 = cam.position.clone(); let ticks = 0, minFov = cam.fov, moved = 0, bars = 0, glow = 1;
      while (G.mode === "caught" && ticks < 900) { window.__tick(DT); ticks++; minFov = Math.min(minFov, cam.fov); moved = Math.max(moved, cam.position.distanceTo(p0)); bars = Math.max(bars, parseFloat(g.ui.bars[0].style.height) || 0); glow = Math.max(glow, and().eyeGlow); }
      const secs = ticks * DT, after = G.mode, fovBack = cam.fov, flare = G.dir.flare ?? 0, flood = G.dir.white;      // only his eyes come up: the lens flares on them, his own glow (which lights his skin) never moves
      for (let i = 0; i < 70; i++) window.__tick(DT);
      return { pass: began === "caught" && Math.abs(secs - T.caughtBeat) < 0.06 && after === "dead" && minFov < fov - 12 && fovBack === fov && moved > 0.04 && moved < 0.45 && bars > 5 && glow === 1 && flare > 0.45 && flood && and().eyeGlow === 1 && g.front.screen === "dead" && (parseFloat(g.ui.bars[0].style.height) || 0) === 0,
        began, seconds: r2(secs), then: after, fovNarrowedTo: r2(minFov), fovPutBack: fovBack === fov, drawnIn: r2(moved), barsPct: r2(bars), hisOwnGlowStayedAt: r2(glow), lensFlareOnHisEyesTo: r2(flare), thenTheFrame: flood, card: g.front.screen, ...state() };
    },
    // after bed: the card, then the credits, one card at a time, and they end at the title (or at any key)
    credits() {
      const toEnd = () => { fresh(); noAnderson(); E.skipTo("bed", { trashDone: true, peed: true, flushed: true }); place(-0.2, 4.75); use(at.bed); for (let i = 0; i < 60 * 5; i++) window.__tick(DT); g.front.state.guard = 0; };
      toEnd(); const end = [G.mode, g.front.screen].join(), items = g.front.text().toLowerCase().includes("go on");
      g.onKey("Enter"); const rolling = g.front.screen, first = g.front.text().toLowerCase();
      const cards = new Set(); let n = 0, audio = false;
      while (g.front.screen === "credits" && n++ < 60 * 90) { window.__tick(DT); cards.add(g.front.state.card); if (g.front.text().toLowerCase().includes("bigsoundbank")) audio = true; }
      const secs = n * DT, after = [G.mode, g.front.screen, G.runs].join();
      toEnd(); g.onKey("Enter"); window.__tick(DT); g.onKey("Space"); const skipped = [G.mode, g.front.screen].join();
      return { pass: end === "won,end" && items && rolling === "credits" && /got\s*2\s*pee/.test(first) && cards.size >= 4 && audio && secs > 8 && secs < 45 && after === "title,title,0" && skipped === "title,title",
        end, rolling, cards: cards.size, namesTheSounds: audio, seconds: r2(secs), after, skippedWithAKey: skipped };
    },
    // the floor's own moments: each can be started by name, once a night, one at a time, and does nothing to you;
    // left to itself the director waits at the top of a night and keeps them apart
    director() {
      const D = g.director, S = D.D, ids = D.EVENTS.filter((id) => id !== "stallKnock"), per = {};
      fresh(); noAnderson(); place(4.62, 20); face(4.62, 30); step(0.2);
      const before = { at: uv().map(r2).join(), step: X.step };
      let once = true, oneAtATime = true, harmless = true, lightsBack = true, ended = true;
      for (const id of ids) {
        const other = ids.find((x) => x !== id && !S.done[x]);
        const a = D.fire(id), busy = other ? D.fire(other) : false, mid = D.playing;      // a second while the first plays: refused, and not used up
        if (other && S.done[other]) oneAtATime = false;
        step(15, () => D.playing !== null);
        const over = D.playing === null, b = D.fire(id);                                 // and never twice in a night
        per[id] = a && mid === id && !busy && over && !b;
        if (!a || b) once = false; if (busy) oneAtATime = false; if (!over) ended = false;
        if (G.mode !== "play" || G.bill.state !== "away" || X.step !== before.step || uv().map(r2).join() !== before.at) harmless = false;
        if (S.lights.m1 !== 1 || S.lights.m2 !== 1 || S.lights.tree !== 1) lightsBack = false;
      }
      const noiseAfter = r2(G.noise), stray = E.props.strayRoll.on;
      // inside the restroom: the handle
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(4.9, 34.27); use(at.door);
      step(5.2, () => hold("KeyE")); const prog = X.inside ? r2(X.inside.prog) : -1;
      const knock = D.fire("stallKnock"), gap = X.gapDim > 0, words = E.dom.read.innerText.toLowerCase().includes("occupied"); step(2.5, () => hold("KeyE")); hold();
      const stallOk = knock && gap && words && G.mode === "play" && E.inside;
      // left alone (a later night, which has the pipes): nothing at the top of the night; then one; then a gap before the next
      g.startPlay(1); noAnderson(); place(4.62, 20); face(4.62, 30);
      step(D.COOL[0] - 5, () => hold()); const early = S.fired.length;
      const t1 = step(20, () => !S.done.pipesWalk), pipes = !!S.done.pipesWalk;
      step(8, () => D.playing !== null); const cool = r2(S.cool);
      E.skipTo("code", { slipOut: true }); S.on.add("knockBack"); if (!S.order.includes("knockBack")) S.order.unshift("knockBack");       // its window is wide open from here on
      step(Math.max(0, cool - 2)); const held = !S.done.knockBack;
      step(6, () => !S.done.knockBack); const then = !!S.done.knockBack;
      return { pass: Object.values(per).every(Boolean) && once && oneAtATime && harmless && lightsBack && ended && noiseAfter === 0 && stray && stallOk && early === 0 && pipes && cool >= D.COOL[0] - 0.1 && cool <= D.COOL[1] + 0.1 && held && then,
        each: per, onceANight: once, oneAtATime, harmless, lightsBack, strayRollLeft: stray, stall: { knock, gapBroken: gap, words, peeProgress: prog },
        firedInTheFirstSeconds: early, pipesAfterStandingStill: pipes, cooldownAfter: cool, heldDuringIt: held, firedOnceItPassed: then, ...state() };
    },
    // The lift that comes for nobody (director.js liftCome; its doors are a piece of the capture that slides: main.js `lift`).
    // With the roll in your hand it follows straight on, without waiting out the gap the floor keeps between its other
    // moments: the motor; the doors open, stand open, and shut. It does nothing to you: the same walk about the lobby,
    // in front of it and across it, ends in the same place with it and without it. A night that ends with the doors open
    // finds them shut. (The doors are moved by the picture's frame, not the rules' tick: this test moves them itself.)
    lift() {
      const D = g.director, S = D.D, L = window.__lift, Q = D.LIFT, heard = () => ["lift_come", "lift_open", "lift_close"].map((n) => g.sound.asked[n] ?? 0);
      const walk = (withIt) => {
        fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); if (!withIt) S.done.liftCome = true;
        place(9.2, 17.7); face(7.2, 18.7);
        const log = { began: null, firstOpen: null, wide: null, startedShut: null, shut: null, over: null, most: 0, coolWhenItBegan: null }, h0 = heard();
        step(Q.over + 4, (t) => {
          L.update(DT);
          // toward the mouth, as you would go; back to stand in front of it; across it; and out
          const leg = t < 3 ? [7.4, 18.7] : t < 7.5 ? [8.2, 17.2] : t < 10.5 ? [9.3, 17.4] : [7.6, 18.6];
          const [pu, pv] = uv(); if (Math.hypot(leg[0] - pu, leg[1] - pv) > 0.15) { face(leg[0], leg[1]); hold("KeyW"); } else hold();
          const k = L.amount, on = D.playing === "liftCome";
          if (on && log.began === null) { log.began = t; log.coolWhenItBegan = r2(S.cool); }
          if (k > 0.001 && log.firstOpen === null) log.firstOpen = t;
          if (k > 0.99 && log.wide === null) log.wide = t;
          if (log.wide !== null && k < 0.99 && log.startedShut === null) log.startedShut = t;
          if (log.startedShut !== null && k === 0 && log.shut === null) log.shut = t;
          if (log.began !== null && !on && log.over === null) log.over = t;
          log.most = Math.max(log.most, k);
        });
        hold();
        const h1 = heard();
        return { ...log, at: uv(), heardEach: h1.map((n, i) => n - h0[i]).join(), step: X.step, mode: G.mode, bill: G.bill.state, doorsAfter: L.amount };
      };
      const a = walk(true), b = walk(false);
      const same = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 1e-9;
      const rel = (x) => (x === null || a.began === null ? null : r2(x - a.began));
      // a night that ends in the middle of it
      fresh(); noAnderson(); E.skipTo("pee", { trashDone: true }); place(7.4, 18.2);      // (on your way out: it does not come while you are still at the tree)
      step(Q.open + 6, () => { L.update(DT); return L.amount < 0.9; }); const openThen = r2(L.amount), playing = D.playing;
      g.showTitle(); const shutAtOnce = L.amount === 0 && !L.moving && D.playing === null;
      fresh();
      const timing = a.began !== null && a.began < 2 && a.coolWhenItBegan > 5 && rel(a.firstOpen) >= Q.open - 0.05 && rel(a.firstOpen) < Q.open + 0.3 && rel(a.wide) < Q.open + 3.2
        && rel(a.startedShut) >= Q.shut - 0.05 && rel(a.startedShut) < Q.shut + 0.4 && a.shut !== null && rel(a.shut) < Q.over + 0.6 && rel(a.over) >= Q.over - 0.05 && rel(a.over) < Q.over + 0.2;
      return { pass: timing && a.most === 1 && a.doorsAfter === 0 && a.heardEach === "1,1,1" && b.heardEach === "0,0,0" && b.most === 0 && same && a.step === "pee" && a.mode === "play" && a.bill === "away"
          && openThen >= 0.9 && playing === "liftCome" && shutAtOnce && D.FIRST_NIGHT.includes("liftCome"),
        beganAfter: a.began === null ? null : r2(a.began), gapStillToRunWhenItBegan: a.coolWhenItBegan, secondsIntoIt: { doorsMove: rel(a.firstOpen), wideOpen: rel(a.wide), startToShut: rel(a.startedShut), shut: rel(a.shut), over: rel(a.over) },
        heard: a.heardEach, walkEndsInTheSamePlace: same, endedAt: a.at.map(r2), withoutIt: { heard: b.heardEach, doorsMoved: b.most }, nightEndedWithThemOpen: { openThen, shutAtOnce }, ...state() };
    },
    // what is kept between sessions: written, read back by a second reader, judged-but-not-kept when asked; a scripted night never touches the real ones
    records() {
      const R = g.Records, key = "gottap.records.selftest"; let had = null;
      try { had = localStorage.getItem(key); localStorage.removeItem(key); } catch { /* no storage: the test says so below */ }
      const live0 = JSON.stringify(g.records), raw0 = (() => { try { return localStorage.getItem(R.KEY); } catch { return null; } })();
      const night = { seconds: 251.4, tries: 2, washed: true, knocks: 3, drops: 0, ran: 0, stareMax: 0.05, calls: 0, misses: 1, level: 0 };
      const a = R.create(key); a.started(); a.started(); a.died("bill");
      const w = a.won(night), names = w.earned.map((x) => x.id);
      const b = R.create(key).data;                                               // as after a reload: a new reader of the same store
      const dry = R.create(key).won({ ...night, seconds: 120 }, { save: false }), c = R.create(key).data;
      // the game open twice: each tab adds to what is stored, not to what it read when it loaded
      const k2 = key + ".two"; let twoTabs = null;
      try { localStorage.removeItem(k2); const t1 = R.create(k2), t2 = R.create(k2); t1.started(); t2.started(); t1.died("bill"); t2.won(night); t1.started(); const d = R.create(k2).data; twoTabs = [d.nights, d.deaths.bill, d.survived, d.earned.length > 0].join(); localStorage.removeItem(k2); } catch { /* no storage */ }
      try { localStorage.removeItem(key); if (had !== null) localStorage.setItem(key, had); } catch { /* nothing to restore */ }
      // a scripted night, won: the end card knows what it would have earned, and nothing real moved
      fresh(); noAnderson(); E.skipTo("bed", { trashDone: true, peed: true, flushed: true, washed: true }); place(-0.2, 4.75); use(at.bed);
      const card = G.endData, live1 = JSON.stringify(g.records), raw1 = (() => { try { return localStorage.getItem(R.KEY); } catch { return null; } })();
      const shape = g.records;
      return { pass: b.nights === 2 && b.survived === 1 && b.best === 251.4 && b.bestText === "4:11" && b.deaths.bill === 1 && b.washed === 1 && w.best === true
          && ["clean", "walker", "eyesDown", "silent"].every((id) => names.includes(id)) && !names.includes("first") && b.earned.length === names.length
          && dry.best === true && dry.earned.length === 0 && c.best === 251.4 && c.survived === 1 && twoTabs === "3,1,1,true"
          && G.mode === "won" && !!card && Array.isArray(card.earned) && card.foot.includes("best") && live0 === live1 && raw0 === raw1
          && typeof shape.nights === "number" && Array.isArray(shape.earned) && shape.total === R.ACHIEVEMENTS.length,
        stored: b, earnedIds: names, twoTabsAddUp: twoTabs, notKeptWhenAskedNotTo: { best: c.best, survived: c.survived }, endCardFoot: card ? card.foot.replace(/&nbsp;|&middot;/g, " ").replace(/\s+/g, " ") : null,
        realRecordsUntouched: live0 === live1 && raw0 === raw1, ...state() };
    },
    // after a win the next night is a notch harder, up to a cap; the first night is the numbers as written; giving up starts over
    later() {
      const snap = () => ({ andersonAway: T.andersonAway, noiseWalk: T.noiseWalk, stareFill: T.stareFill, billHuntSpeed: T.billHuntSpeed, creepRest: T.creepRest.join() });
      const same = (a, o) => Object.keys(o).every((k) => String(a[k]) === String(Array.isArray(o[k]) ? o[k].join() : o[k]));
      const L = g.LATER, D = g.director;
      fresh(); const first = snap(), set0 = [...D.D.on].sort().join();
      g.startPlay(1); const second = snap(), set1 = [...D.D.on];
      g.startPlay(2); const third = snap();
      g.startPlay(9); const capped = snap();
      fresh(); const back = snap();
      // the real way up: win, and the night after is the next one
      noAnderson(); E.skipTo("bed", { trashDone: true, peed: true, flushed: true }); place(-0.2, 4.75); use(at.bed);
      for (let i = 0; i < 60 * 5; i++) window.__tick(DT); const afterWin = g.level;
      g.front.state.guard = 0; g.begin(true); for (let i = 0; i < 60 * 9 && G.mode === "intro"; i++) window.__tick(DT);
      const nextNight = snap(), nextMode = G.mode, counted = G.runs;
      g.showTitle(); const gaveUp = g.level;
      fresh();
      const caps = capped.andersonAway >= 38 && capped.noiseWalk >= 30 && capped.stareFill >= 3.4 && capped.billHuntSpeed <= 1.35 && capped.billHuntSpeed < T.runSpeed && capped.billHuntSpeed > T.walkSpeed;
      return { pass: same(first, { andersonAway: 55, noiseWalk: 40, stareFill: 4, billHuntSpeed: 1.25, creepRest: [1, 1.8] }) && same(second, L[0]) && same(third, L[1]) && same(capped, L[2]) && same(back, first) && caps
          && set0 === D.FIRST_NIGHT.slice().sort().join() && set1.length === 7 && ["rollIn", "trashSettle", "pipesWalk"].every((id) => set1.includes(id))
          && afterWin === 1 && nextMode === "play" && same(nextNight, L[0]) && counted === 1 && gaveUp === 0 && same(snap(), first),
        first, second, capped, firstNightAgain: same(back, first), withinCaps: caps, eventsOnTheFirstNight: set0, eventsOnTheSecond: set1.join(), levelAfterAWin: afterWin, thatNight: nextNight, levelAfterGivingUp: gaveUp, ...state() };
    },
    // The lift lobby is not a way round either of them. Anderson waits at its mouth: out by the far corner of it, a
    // metre and a bit from him, used to put you past him for the rest of the night (now he has you; the near side is
    // still yours). Bill used to turn back at the mouth whoever was in there: now he comes in.
    // ---- Ethan: the one on the floor of the lift lobby. He lies still until he hears you; he hisses before he comes; a
    // walk straight out leaves him behind and nothing else does; he does not leave his floor.
    ethan() {
      const et = () => window.__ethan(), hissed = () => g.sound.asked.eth_hiss ?? 0, headU = () => window.__uv(et().headWorld())[0];
      const begin = (u, v, level = 0) => { window.__free(false); hold(); g.startPlay(level); clock = 0; noAnderson(); place(u, v); face(u + 1, v); };
      const creep = (u, v) => step(40, () => { const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.15) return false; face(u, v); hold("KeyW", "Space"); });
      const wakeBy = (u, v) => step(6, () => { if (G.eth.state !== "nest") return false; face(u, v); hold("KeyW"); });      // a step at a walk
      // 1. crept past: to the tree, a while there, and back. He has not moved.
      begin(...IN[0]); const first = [G.eth.state, et().hidden].join();
      creep(...IN[1]); creep(9.3, 17.0); hold(); step(3); creep(...IN[1]); creep(...IN[0]); hold();
      const crept = [G.mode, G.eth.state, G.eth.woken].join();
      // 2. walked in on. The hiss comes first (and the one who listens hears it: the line jumps); then he does. Stand, and he has you.
      begin(4.62, 18.68); const h0 = hissed();
      wakeBy(7.4, 18.5); const wokeAt = r2(uv()[0]), jump = r2(G.noise), wokeT = G.t;
      let cameT = null; step(3, () => { face(7.4, 18.5); hold("KeyW"); if (G.eth.state === "crawl") { cameT = G.t; return false; } });
      const warning = cameT === null ? null : r2(cameT - wokeT), h1 = hissed() - h0;
      walkTo(6.7, 18.5); hold(); step(8);
      const stood = [G.mode, G.cause].join(), card = (G.endData ? [G.endData.title, ...G.endData.lines].join(" ") : "").toLowerCase(), goneAfter = et().hidden;
      // 3. walked in on, and walked straight out: he comes to the edge of his floor and no further, waits, goes back, lies down
      begin(4.62, 18.68); wakeBy(7.4, 18.5);
      let furthest = 99; const watch = () => { if (G.eth.state !== "nest") furthest = Math.min(furthest, headU()); };
      step(10, () => { watch(); const [pu, pv] = uv(); if (Math.hypot(4.62 - pu, 18.68 - pv) < 0.15) return false; face(4.62, 18.68); hold("KeyW"); }); hold();
      const waited = step(T.ethWait + 14, () => { watch(); return G.eth.state !== "nest"; });
      const walkedOut = [G.mode, G.eth.state, G.eth.woken].join(), headGotTo = r2(furthest);
      // ...and standing in the corridor right at the mouth, with him up and at the edge, is out of his reach
      begin(4.62, 18.68); wakeBy(7.4, 18.5); walkTo(5.02, 18.68); hold(); let near = 9;
      step(3.5, () => { const h = et().headWorld(); near = Math.min(near, Math.hypot(h.x - cam.position.x, h.z - cam.position.z)); });
      const atTheWall = [G.mode, G.eth.state].join(), nearWall = r2(near);
      // ...and a step further in, in the mouth, is not: he has you there, against either jamb too
      const inTheMouth = [[5.85, 18.68], [6.15, 17.4], [6.15, 19.93]].map(([u, v]) => { begin(4.62, 18.68); wakeBy(7.4, 18.5); walkTo(u, v, { max: 6 }); hold(); step(9); return [G.mode, G.cause].join(); }).join(" ");
      // nowhere on his floor to stand: backed into the corner the wall makes beside the mouth (the floor's clamp leaves you on the
      // wall's own face, and the test for a wall between took that for the far side of it); against the jamb with him coming from
      // beside the mouth (he used to stop at the corner); and holding a run into the jamb (he went for where the wall would not let you be)
      const corner = (() => { begin(7.75, 16.74); wakeBy(7.2, 16.5); step(14, () => { face(5.9, 15.6); hold("KeyW"); G.noise = 0; }); hold(); return [G.mode, G.cause].join(); })();      // (from by the lift: "away from him" leads there)
      const fromBeside = (() => { begin(9.3, 17.0); wakeBy(8.7, 17.25); hold(); step(0.5); walkTo(5.8, 17.45, { max: 8 }); hold(); step(12); return [G.mode, G.cause].join(); })();
      const runAtTheJamb = (() => { begin(4.62, 18.68); wakeBy(7.4, 18.5); walkTo(5.85, 17.5, { max: 5 }); step(12, () => { face(5.85, 16.0); hold("KeyW", "ShiftLeft"); G.noise = 0; }); hold(); return [G.mode, G.cause].join(); })();
      // (the test under that first one, asked directly: on the wall's lobby face to the last bit, you are in the lobby with him;
      // and the wall is still a wall to someone in the corridor)
      const V3e = cam.position.constructor, at3 = (u, v) => new V3e(...room(u, v, 0.4));
      place(6.42 - 1e-12, 16.5); const onTheFace = g.sees ? [g.sees(at3(7.5, 17.0)), g.sees(at3(4.5, 18.9))].join() : "no sees";
      place(6.0, 18.6); const inThePassage = g.sees ? [g.sees(at3(7.5, 18.4)), g.sees(at3(6.6, 16.4))].join() : "no sees";
      // ...and in the first step of the mouth, out of his reach, he gives you up and lies down again: he does not stand there hissing for ever
      begin(4.62, 18.68); wakeBy(7.4, 18.5); walkTo(5.4, 18.68, { max: 5 }); hold(); const hd = hissed(); step(30);
      const firstStep = [G.mode, G.eth.state, hissed() - hd <= 3].join();
      // the lift's things cannot be done through the wall from the mouth (where he cannot come): the bag, on the night it goes by the lift
      begin(5.42, 17.42, 2); X.carrying = true; X.knowClosed = true; aim(at.liftBagAim); step(DT * 3, () => aim(at.liftBagAim)); const fromTheMouth = X.spot?.id ?? null;
      place(at.liftStand[0], at.liftStand[1]); aim(at.liftBagAim); step(DT * 3, () => aim(at.liftBagAim)); const fromTheStand = X.spot?.id ?? null; X.carrying = false;
      // 4. woken while you are at the tree (the nearest you ever have to be to him): walk out at once and you live...
      begin(9.3, 17.0); wakeBy(8.7, 17.25); const gap = (() => { const h = et().headWorld(); return r2(Math.hypot(h.x - cam.position.x, h.z - cam.position.z)); })();
      walkTo(6.3, 17.75); walkTo(4.62, 17.9);
      const walked = G.mode, sprang = G.eth.lunges;
      // ...creep out and you do not; stand and you do not
      begin(9.3, 17.0); wakeBy(8.7, 17.25); creep(6.3, 17.75); creep(4.62, 17.9); hold();
      const creptOut = [G.mode, G.cause].join();
      begin(9.3, 17.0); wakeBy(8.7, 17.25); hold(); step(6);
      const stoodAtTree = [G.mode, G.cause].join();
      // 5. running wakes him from the corridor (he cannot reach you there)
      begin(4.62, 15.0); step(0.6, () => { face(4.62, 22); hold("KeyW", "ShiftLeft"); }); hold();
      const ranPast = G.eth.state !== "nest";
      // 6. the lift's doors are in his lobby: he hears them, wherever you are standing
      begin(at.liftStand ? at.liftStand[0] : 7.73, 16.86, 1); E.skipTo("lift", { knowTrash: true, trashDone: true }); quiet(0.01);
      use(at.lift); step(T.liftWait - 0.3, () => aim(at.liftSlip)); const beforeDoors = G.eth.state;
      step(0.6, () => aim(at.liftSlip)); const afterDoors = G.eth.state;
      // 7. with the sword in there, the floor is the sword's: he goes back to his corner
      begin(4.62, 18.68); wakeBy(7.4, 18.5); walkTo(4.62, 18.68); step(T.ethStir + 0.3);
      const upThen = G.eth.state; { const b = bill(); b.anim.teleport(cam.position.clone().fromArray(room(7.2, 18.2, and().anim.root.pos.y)), 0); b.setVisible(true); G.bill.state = "hunt"; }
      step(0.1); const withBill = G.eth.state;
      // ...and hears nothing while it is: running past used to have him up and down and hissing every three quarters of a second
      // (one second of it: by a second and a half the sword has walked out of the lobby after you, and then he hears again)
      const hb = hissed(); step(1.0, () => { face(4.62, 24); hold("KeyW", "ShiftLeft"); G.noise = 0; }); hold(); const hissesWithBill = hissed() - hb, stateWithBill = G.eth.state;
      // 8. a night begun without him has none
      g.noEthan = true; fresh(); const without = [G.eth.state, et().hidden].join(); g.noEthan = false;
      fresh();
      return { pass: first === "nest,false" && crept === "play,nest,0" && wokeAt > 5.2 && wokeAt < 6.0 && jump >= T.ethHissNoise - 0.01 && h1 === 1 && warning !== null && warning >= T.ethStir - 0.1 && warning <= T.ethStir + 0.3
          && stood === "dead,ethan" && card.includes("on the floor") && card.includes("away from him") && goneAfter
          && walkedOut === "play,nest,1" && waited < T.ethWait + 14 && headGotTo > 5.9 && atTheWall === "play,crawl" && nearWall > T.ethCatch + 0.1
          && walked === "play" && creptOut === "dead,ethan" && stoodAtTree === "dead,ethan" && ranPast && beforeDoors === "nest" && afterDoors === "stir" && upThen === "crawl" && withBill === "return" && hissesWithBill === 0 && (stateWithBill === "return" || stateWithBill === "nest") && without === "away,true"
          && inTheMouth === "dead,ethan dead,ethan dead,ethan" && fromTheMouth !== "liftBag" && fromTheStand === "liftBag"
          && corner === "dead,ethan" && fromBeside === "dead,ethan" && runAtTheJamb === "dead,ethan" && firstStep === "play,nest,true" && onTheFace === "true,false" && inThePassage === "true,false",
        first, crept, wokeAtU: wokeAt, noiseAfterHiss: jump, hisses: h1, secondsOfWarning: warning, stood, card: card.slice(0, 60), walkedOut, backInHisCornerAfter: r2(waited), headGotToU: headGotTo, atTheWall, nearestAtTheWall: nearWall,
        atTheTree: { gap, walked, sprang, creptOut, stood: stoodAtTree }, ranPast, lift: [beforeDoors, afterDoors].join(" -> "), withBill: [upThen, withBill, stateWithBill].join(" -> "), hissesWithBill, inTheMouth, corner, fromBeside, runAtTheJamb, firstStep, onTheFace, inThePassage, bagPrompt: { fromTheMouth, fromTheStand }, without, ...state() };
    },
    lobbyHoles() {
      const V3 = cam.position.constructor, floor = and().anim.root.pos.y;
      const wait = () => {      // you are low in the lobby, by the lifts; he has come down the corridor to the mouth and waits there
        fresh(); place(8.0, 17.0); face(9.4, 17.0);
        const a = and(); a.setVisible(true); a.anim.teleport(new V3(...room(4.45, 18.94, floor)), Math.atan2(...(() => { const d = new V3(...room(4.45, 10, floor)).sub(new V3(...room(4.45, 18.94, floor))); return [d.x, d.z]; })()));
        G.and.state = "trail"; G.and.aware = true; G.and.back = 0;
        step(1.0, () => face(9.4, 17.0));
        return [G.and.state, r2(window.__uv(a.anim.root.pos)[1])].join();
      };
      const to = (u, v) => step(20, () => { const [pu, pv] = uv(); if (Math.hypot(u - pu, v - pv) < 0.12) return false; face(u, v); hold("KeyW"); });
      // out by the far corner, past him
      const waiting = wait(); to(6.5, 19.85); to(5.02, 19.9); const reached = uv().map(r2); to(4.62, 23); hold();
      const past = [G.mode, G.cause].join(), pastAt = reached;
      // out by the near side, toward home: that way is still yours
      wait(); to(6.5, 17.6); to(5.0, 17.5); to(4.62, 15.5); hold();
      const home = [G.mode, G.and.state].join();
      // the wall between the lobby and the corridor is a wall: round its corner his eyes cannot be met (the stare filled
      // on nobody); through the mouth they can
      const stareAt = (pu, pv, hv) => {
        fresh(); place(pu, pv);
        const a = and(), p = new V3(...room(4.45, hv, floor)), me = cam.position.clone(), d = me.clone().sub(p);
        a.setVisible(true); a.anim.teleport(p, Math.atan2(d.x, d.z)); G.and.state = "trail"; G.and.aware = true; G.and.back = 0;
        step(2.5, lookAtHim); return [G.mode, r2(G.stare)];
      };
      const hidden = stareAt(8.0, 19.5, 21.7), shown = stareAt(8.0, 18.2, 20.4);
      // Bill, with you standing by the tree
      fresh(); noAnderson(); place(9.0, 17.3); face(5, 18.7);
      step(12, () => { G.noise = 1.05; face(5, 18.7); return G.bill.state !== "hunt"; });      // (a full line, however it got full: the tick takes a little off before it looks)
      const called = G.bill.state; let deepest = 0;
      const t = step(60, () => { face(5, 18.7); if (bill() && !bill().hidden) deepest = Math.max(deepest, window.__uv(bill().anim.root.pos)[0]); });
      const end = [G.mode, G.cause].join();
      // ...and the ways round him in there that were found afterwards. Stepping from one side of the lobby to the other
      // each time he came level with you in the corridor (he shuttled along it for ever): he comes in.
      const callBill = (u, v) => { fresh(); noAnderson(); place(u, v); face(5, 18.7); step(12, () => { G.noise = 1.05; return G.bill.state !== "hunt"; }); };
      const him = () => window.__uv(bill().anim.root.pos), inWall = (u, v) => u > 5.12 && u < 6.37 && (v < 17.365 || v > 19.965);
      // (standing at one side until he is level with you there, then across to the other, and so on)
      callBill(8.0, 17.9); let goV = 17.9, walled = 0;
      const tSide = step(60, () => { const [bu, bv] = him(), [, pv] = uv(); if (inWall(bu, bv)) walled++; if (bu < 5.4 && Math.abs(bv - pv) < 0.6 && Math.abs(pv - goV) < 0.13) goV = goV === 17.9 ? 19.4 : 17.9; if (Math.abs(pv - goV) > 0.12) { face(8.0, goV); hold("KeyW"); } else hold(); });
      hold(); const sidestep = [G.mode, G.cause, tSide < 40].join();
      // just inside the lobby, back out of his first cut, then off to the tree while he gathers himself (he stopped
      // short of a point he was only passing through, and stood there): he comes on.
      callBill(7.0, 17.9); let ph = 0;
      const tDodge = step(60, () => {
        const b = bill(), [bu, bv] = him(); if (inWall(bu, bv)) walled++;
        if (ph === 0 && b.swinging) ph = 1;
        if (ph === 1) { const p = b.anim.root.pos; cam.lookAt(p.x, 1.4, p.z); hold("KeyS", "ShiftLeft"); if (!b.swinging || b.swinging === "recover") ph = 2; }
        else if (ph === 2) { const [pu, pv] = uv(); if (Math.hypot(9.0 - pu, 16.9 - pv) > 0.12) { face(9.0, 16.9); hold("KeyW"); } else hold(); }
      });
      hold(); const dodged = [G.mode, G.cause, tDodge < 45, G.bill.misses >= 1].join();
      // against the lobby's side of the wall, below the mouth: he comes round through the mouth, and the cut does not
      // begin from inside the wall
      // (Pressed INTO it, walking at the corner so the floor's clamp holds you exactly on the wall's face: 15 cm off it
      // was never the trouble. On the face no wall was "between" you and him, and he came straight through.)
      callBill(6.6, 16.3); let cutFrom = null;
      step(45, () => { const [bu, bv] = him(); if (inWall(bu, bv)) walled++; if (bill().swinging && !cutFrom) cutFrom = [bu, bv]; face(5.5, 15.2); hold("KeyW"); });
      hold(); const wall = [G.mode, G.cause, !!cutFrom && !inWall(cutFrom[0], cutFrom[1]), walled].join();
      // the same against the corridor's side of that wall, at the RA's door (where every night's knocking leaves you):
      // he comes from the lobby, out through its mouth and up the corridor, not along the inside of the wall
      callBill(4.9, 36.0); let raWalled = 0;
      const tRa = step(60, () => { const [bu, bv] = him(); if (inWall(bu, bv)) raWalled++; face(5.17, 37.5); hold("KeyW"); });
      hold(); const raDoor = [G.mode, G.cause, tRa < 40, raWalled].join();
      // ...and anywhere along it: pressed to that wall in the corridor he cuts from where he always did, not only once
      // he has walked into you (the wall test saw a wall at your own shoulder in about half of such approaches; this
      // one approach is a check that it works, not a proof that it could not fail)
      callBill(4.9, 12.0); let wallCut = null;
      step(45, () => { const p = bill().anim.root.pos; if (bill().swinging && wallCut === null) wallCut = Math.hypot(p.x - cam.position.x, p.z - cam.position.z); face(6.5, 12.0); hold("KeyW"); });      // (how far off along the floor he was as the cut began)
      hold(); const corridorWall = [G.mode, G.cause, wallCut !== null && wallCut > 0.9].join();
      // back out of his first cut, then a stroll round him at arm's length, always away from his nose (he turned too
      // slowly to ever get another cut in): he rounds on you
      callBill(8.0, 18.4); let op = 0;
      const tOrbit = step(75, () => {
        const b = bill(), p = b.anim.root.pos, dx = cam.position.x - p.x, dz = cam.position.z - p.z, r = Math.hypot(dx, dz) || 1;
        if (op === 0 && b.swinging) op = 1;
        if (op === 0) { hold(); return; }
        if (op === 1) { cam.lookAt(p.x, 1.4, p.z); hold("KeyS", "ShiftLeft"); if (b.swinging === "recover" || !b.swinging) op = 2; return; }
        const sd = Math.sign(Math.sin(Math.atan2(dx, dz) - b.anim.root.yaw)) || 1, k = (0.75 - r) * 2.5;
        cam.lookAt(cam.position.x + (dz / r) * sd + (dx / r) * k, 1.52, cam.position.z + (-dx / r) * sd + (dz / r) * k); hold("KeyW");
      });
      hold(); const orbit = [G.mode, G.cause, tOrbit < 60].join();
      // ...nor is a run into him and round him, his own body holding you half a metre off (every cut fell behind you)
      callBill(8.0, 18.4);
      const tHug = step(75, () => { const b = bill(), p = b.anim.root.pos, d = Math.hypot(p.x - cam.position.x, p.z - cam.position.z); if (d > 2.2 || him()[0] < 6.0) { hold(); return; } cam.lookAt(p.x, 1.4, p.z); hold("KeyW", "ShiftLeft", "KeyD"); });
      hold(); const hug = [G.mode, G.cause, tHug < 40].join();
      // Anderson's side again: a sidestep in your own entry hall, with him parked in front of your door, is not going
      // round him (it was a catch from 1.3 m)
      fresh(); place(3.2, 5.0); face(0, 5.3);
      { const a = and(), p = new V3(...room(4.45, 5.52, floor)); a.setVisible(true); a.anim.teleport(p, Math.atan2(-1, 0)); G.and.state = "trail"; G.and.aware = true; G.and.back = 0; }
      step(0.6, () => face(0, 5.0)); step(3, () => { const [, pv] = uv(); if (pv < 5.5) { face(3.2, 5.6); hold("KeyW"); } else { hold(); face(0, 5.6); } }); hold();
      const doorway = [G.mode, G.cause ?? "", r2(uv()[1])].join();
      fresh();
      // ...nor at the mouth, where he stops a step short of "out of the corridor": a metre inside it, eyes on him, a
      // walk in and to the right (his cuts all fell behind you, for as long as you kept walking)
      callBill(5.9, 18.7);
      const tMouth = step(90, () => { const b = bill(), p = b.anim.root.pos, d = Math.hypot(p.x - cam.position.x, p.z - cam.position.z); if (d > 2.2) { hold(); return; } cam.lookAt(p.x, 1.4, p.z); hold("KeyW", "KeyD"); });
      hold(); const mouthCircle = [G.mode, G.cause, tMouth < 60].join();
      // ...nor pinned in a lobby corner with him hard against you, nearer than his own body lets you stand: inside his
      // elbow the sweep went round you, every time
      fresh(); noAnderson(); place(9.3, 20.05); step(0.6, () => { face(10.5, 21.3); hold("KeyW"); }); hold();
      step(12, () => { G.noise = 1.05; return G.bill.state !== "hunt"; });
      { const b = bill(), me = cam.position, at = new V3(...room(uv()[0] - 0.21, uv()[1] - 0.21, floor)); b.anim.teleport(at, Math.atan2(me.x - at.x, me.z - at.z)); }
      const pinnedAt = r2(Math.hypot(bill().anim.root.pos.x - cam.position.x, bill().anim.root.pos.z - cam.position.z));
      const tPin = step(40, () => { hold(); });
      const pinned = [G.mode, G.cause, tPin < 30].join();
      // ...and a cut in there can still be got out of: stand in open floor, and 0.3 s after it begins run straight back
      callBill(8.0, 18.2); let c0 = null, away = null;
      step(40, () => {
        const b = bill(), p = b.anim.root.pos; if (G.bill.misses > 0) return false;
        if (c0 === null) { cam.lookAt(p.x, 1.4, p.z); hold(); if (b.swinging) c0 = G.t; return; }
        if (G.t - c0 < 0.3) return;
        away ??= [cam.position.x - p.x, cam.position.z - p.z]; cam.lookAt(cam.position.x + away[0], 1.52, cam.position.z + away[1]); hold("KeyW", "ShiftLeft");
      });
      hold(); const dodgeable = [G.mode, G.bill.misses].join();
      return { pass: sidestep === "dead,bill,true" && dodged === "dead,bill,true,true" && wall === "dead,bill,true,0" && raDoor === "dead,bill,true,0" && corridorWall === "dead,bill,true" && orbit === "dead,bill,true" && hug === "dead,bill,true" && mouthCircle === "dead,bill,true" && pinned === "dead,bill,true" && dodgeable === "play,1" && doorway.startsWith("play,,5.") && waiting.startsWith("trail,18.9") && past === "dead,anderson-close" && home === "play,trail" && called === "hunt" && deepest > 7 && end === "dead,bill" && t < 45 && hidden[0] === "play" && hidden[1] < 0.02 && shown[1] > 0.3,
        heWaitsAtTheMouth: waiting, outByTheFarCorner: past, youWereAt: pastAt, outByTheNearSide: home, sidesteppingAcrossTheLobby: sidestep, dodgedThenStoodInACorner: dodged, pressedIntoTheLobbysCorner: wall, pressedToTheWallAtTheRAsDoor: raDoor, pressedToTheCorridorWall: corridorWall + " (cut began at " + (wallCut === null ? "never" : r2(wallCut) + " m") + ")", strollingRoundHim: orbit, runningIntoHimAndRound: hug, walkingRoundHimAtTheMouth: mouthCircle, pinnedInACornerInsideHisElbow: pinned + " (he was " + pinnedAt + " m off)", aStepBackStillDodges: dodgeable, sidestepInYourOwnDoorway: doorway, stareRoundTheCorner: hidden.join(), stareThroughTheMouth: shown.join(), billCalled: called, billCameInAsFarAs: r2(deepest), andThen: end, after: r2(t), ...state() };
    },
    // How they move. Nothing of either of them is somewhere else on the next frame: his head comes round when you cross
    // behind him (it went from one shoulder to the other in a frame, 179 degrees); Bill's feet stay under him when he
    // stops mid-stride or begins a cut (they jumped up to 63 cm).
    motion() {
      fresh();
      const A = and().anim, B = bill().anim, V3 = cam.position.constructor, wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      const headMost = (x, dist, sign) => {
        A.teleport(new V3(0, 0, 0), 0); A.want.look = new V3(x, 1.52, dist); A.want.speed = 0;
        for (let i = 0; i < 180; i++) A.update(DT);
        A.want.speed = A.P.leaveSpeed; A.want.yaw = Math.PI * sign;                 // he runs from you: you are behind him now
        let most = 0, prev = null;
        for (let i = 0; i < 204; i++) { A.update(DT); const h = A.root.yaw + twistAngle(A.b.head.wq, Y); if (prev !== null) most = Math.max(most, Math.abs(wrapA(h - prev)) * 180 / Math.PI); prev = h; }
        return most;
      };
      const head = Math.max(headMost(0.17, 3, 1), headMost(0.17, 3, -1), headMost(-0.75, 1.6, 1), headMost(0.6, 3, -1));
      // he still looks at you when you are in front of him (within what a neck does): the head is on its line, not behind it
      A.teleport(new V3(0, 0, 0), 0); A.want.speed = 0; const look = A.want.look = new V3(0, 1.52, 2.5); let off = 0;
      for (let i = 0; i < 360; i++) { const w = 1.2 / 2.5 * i * DT; look.set(2.5 * Math.sin(w), 1.52, 2.5 * Math.cos(w)); A.update(DT); if (i > 120 && Math.abs(A.gy) < 60) off = Math.max(off, Math.abs(wrapA(twistAngle(A.b.head.wq, Y) - A.gy * Math.PI / 180)) * 180 / Math.PI); }
      const feetMost = (mode, at, pace = B.P.walkSpeed) => {
        B.teleport(new V3(0, 0, 0), 0); B.want.speed = pace;
        let t = 0, prev = null, worst = 0, cut = false;
        while (t < at + 3) {
          if (mode === "stop" && t >= at) B.want.speed = 0;
          if (mode === "cut" && t >= at && !cut) { cut = true; B.swing(B.root.pos.clone().add(new V3(0, 1.5, 1.4))); }
          if (cut) B.want.speed = 0;
          B.update(DT);
          const cur = B.feet.map((f) => B.toWorld(f.foot.wp.clone()));
          if (prev && t > 1) cur.forEach((c, i) => { worst = Math.max(worst, c.distanceTo(prev[i])); });
          prev = cur; t += DT;
        }
        return worst;
      };
      let stop = 0, cut = 0, walk = 0;
      for (const at of [3.0, 3.15, 3.3, 3.45, 3.6, 3.75, 3.9]) { stop = Math.max(stop, feetMost("stop", at)); cut = Math.max(cut, feetMost("cut", at)); }
      walk = feetMost("walk", 2);
      // (at the pace of a later night's hunt as well: a limit that goes with his speed let 15 cm by on the frame a cut began)
      let cutHunt = 0; for (let at = 3.0; at < 4.6; at += 0.1) cutHunt = Math.max(cutHunt, feetMost("cut", at, 1.35));
      // ...and what is not a jump is left alone: hunting at a later night's pace, after you as you drift from wall to
      // wall, at 60 and at 30 frames a second, the filter never engages (a limit set for his walk caught this stride,
      // stopped the foot for a frame and hurried it after), and each footfall is sent with the foot there
      const chase = (hunt, dt) => {
        B.teleport(new V3(0, 0, 0), 0); const you = new V3(0, 1.5, 6); let fix = 0, late = 0, falls = 0;
        for (let t = 0; t < 20; t += dt) {
          you.set(0.7 * Math.sin(t * 2 * Math.PI / 3.1), 1.5, 6 + 1.05 * t);
          const p = B.root.pos, yaw = Math.atan2(you.x - p.x, you.z - p.z), off = Math.abs(wrapA(yaw - B.root.yaw));
          B.want.yaw = yaw; B.want.speed = off > 0.45 ? 0 : hunt;
          B.events.length = 0; B.update(dt);
          for (const f of B.feet) fix = Math.max(fix, Math.hypot(f.fix.x, f.fix.z));
          for (const e of B.events) if (e.type === "footfall") { falls++; const f = B.feet.find((x) => x.s === e.side); if (Math.hypot(f.fix.x, f.fix.z) > 0.05 || f.height > 0.03) late++; }
        }
        return { fix, late, falls };
      };
      const hunts = [chase(1.35, DT), chase(1.35, 1 / 30), chase(1.25, 1 / 30)], touched = Math.max(...hunts.map((h) => h.fix)), lateFalls = hunts.reduce((n, h) => n + h.late, 0), heard = hunts.reduce((n, h) => n + h.falls, 0);
      // a cut begun mid-stride: the step that is heard is the foot you see arriving
      // (...and none is lost, and none is kept waiting long: every landing the working-out makes is counted, and the
      // step that answers it timed)
      B.teleport(new V3(0, 0, 0), 0); B.want.speed = B.P.walkSpeed; let cutLate = 0, landings = 0, sent = 0, latest = 0;
      const land0 = B.landFoot; B.landFoot = function (f, s) { landings++; f.landedAt = this.t ?? 0; return land0.call(this, f, s); };
      for (let t = 0, done = false; t < 9; t += DT) {
        if (t >= 3.72 && !done) { done = true; B.swing(B.root.pos.clone().add(new V3(0, 1.5, 1.4))); }
        B.want.speed = done && t < 7 ? 0 : B.P.walkSpeed;                     // (he walks, cuts, stands, and walks off again)
        B.events.length = 0; B.update(DT);
        for (const e of B.events) if (e.type === "footfall") { sent++; const f = B.feet.find((x) => x.s === e.side); cutLate = Math.max(cutLate, Math.hypot(f.fix.x, f.fix.z)); latest = Math.max(latest, (B.t ?? 0) - (f.landedAt ?? 0)); }
      }
      B.landFoot = land0; B.events.length = 0;
      A.want.look = null; fresh();
      return { pass: head < 15 && off < 1 && stop < 0.13 && cut < 0.13 && cutHunt < 0.125 && walk > 0.03 && walk < 0.08 && touched < 1e-6 && lateFalls === 0 && heard > 60 && cutLate < 0.05 && landings > 6 && sent === landings && latest < 0.45 && [head, off, stop, cut, walk].every(Number.isFinite),
        hisHeadMostInAFrameDeg: r2(head), offItsLineInFrontDeg: r2(off), billsAnkleMostInAFrame: { stopping: r2(stop), cutting: r2(cut), cuttingFromAHunt: +cutHunt.toFixed(3), walking: r2(walk) },
        huntingStrideTouchedByTheFilter: r2(touched), footfallsHeardBeforeTheFoot: lateFalls + " of " + heard, footShortOfItsFootfallInACut: r2(cutLate), landingsAndFootfallsSent: landings + " / " + sent, latestFootfallAfterItsLanding: r2(latest), ...state() };
    },
    // and after any ending, a new night starts clean
    restart() {
      fresh(); place(4.62, 6.0); step(15, lookAtHim);
      const dead = G.mode;
      g.begin(true); step(0); for (let i = 0; i < 60 * 8 && G.mode === "intro"; i++) window.__tick(DT);
      return { pass: dead === "dead" && G.mode === "play" && G.stare === 0 && G.noise === 0 && G.and.state === "block" && G.bill.state === "away" && X.step === "go" && !X.carrying && !X.trashDone, after: dead, ...state() };
    },
  };

  // (three cases are about the lift and about the other two in the lobby, and walk about in it as if it were empty:
  // the nights they begin leave Ethan out. His own case is `ethan`.)
  const NO_ETHAN = new Set(["nightLift", "lift", "lobbyHoles"]);
  const out = {};
  for (const [name, fn] of Object.entries(tests)) {
    if (only && name !== only) continue;
    g.noEthan = NO_ETHAN.has(name);
    try { out[name] = fn(); } catch (e) { out[name] = { pass: false, error: String(e && e.stack || e).slice(0, 300) }; }
  }
  g.noEthan = false;
  hold(); g.scripted = false;
  out.allPass = Object.values(out).every((r) => r.pass);
  return out;
}
