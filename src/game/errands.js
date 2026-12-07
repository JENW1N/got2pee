// The errands: everything that stands between you and a pee.
//
// The walk to the restroom was too easy (the user: "add some objectives or measly tasks ... it can
// be a little funny weird or a bit egregious"). So the night is a chain of petty dorm business,
// each piece of which costs a trip, a noise or your back turned:
//
//   the trash    a note from your roommate on your door; a bag by it. Carried, it rustles (your
//                steps count several times over) and you cannot run with it: run and you drop it.
//                It goes in the trash room. You may do it whenever you like, but you will not be
//                allowed to sleep until it is done.
//   locked       the restroom door has a notice: code changed, see the board.
//   the board    across the corridor. Reading it takes a few seconds with your back to the hall.
//   the RA       the last door. He only wakes for three knocks close together, and each one is loud.
//   no paper     the code works. There is no toilet paper. The last rolls on the floor are hanging
//                on the Christmas tree in the lift lobby (Ethan's, when he arrives: see ethan()).
//   pee          hold E. Then flush, which is the loudest thing you do all night: Bill, every time.
//                Wash your hands, or do not; it is remembered.
//   bed          the night ends when you lie down, not before.
//
// This file owns the errands' state, the things you can press E on, their props, and how the night's
// paperwork is shown: the phone (Tab: the time and tonight's list), whatever you are reading (held
// up as the thing it is: a note in a hand, a notice in print), and the restroom from the inside.
// What Jensen thinks about any of it is in src/game/story.js. src/game.js owns the creatures and asks
// this file what you are carrying and where you are. Doing any of it has weight: your body moves
// (src/game/body.js gestures), and what you pick up comes into your hand (src/game/hands.js).
// The chain is Claude's invention, not the user's rules; numbers are in TUNE.
//
// Later nights. Get back to bed and the next night is not the same errands again (CHAINS, nightKind):
//
//   the next night         the door's notice says the new code has been sent up in the lift. You call it,
//   (and every other one   in the lobby, and wait for it with your back to the corridor; the slip is on the
//   after)                 floor of the car, and it is not valid until your RA has initialled it: the last
//                          door, three knocks. Then there is no paper again, and the tree is not the answer:
//                          the roll you took last night is on your desk. (It is there from the start of the
//                          night, and you may take it before you are told to.)
//   the night after that   the board sends you to a notice at the trash room; the trash room is closed for
//   (and every other one   cleaning, bags are to be left by the lift, and the code is with your RA after all,
//   after)                 where it turns out to be last night's. Carry the bag to the trash room and you
//                          find that out there, holding it.
//
// Nothing about the first night has changed, and nothing about the two who can hurt you is different on any
// night (their numbers tighten: LATER in src/game.js). Every later night is a longer walk than the first.
import * as THREE from "three";
import { createProps } from "./props.js";

// each night's chain of steps. CHAINS[0] is the first night's.
export const CHAINS = [
  ["go", "board", "ra", "code", "tp", "pee", "bed"],
  ["go", "lift", "ra", "code", "home", "pee", "bed"],
  ["go", "board", "part2", "ra", "code", "tp", "pee", "bed"],
];
// which of them a night gets (level: 0 = the first night, 1 = the one after, ...): after the first they take turns
export const nightKind = (level) => (!(level > 0) ? 0 : level % 2 ? 1 : 2);
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix"];
const LOCKED = { board: "lockedBoard", ra: "lockedRa", lift: "lockedLift", part2: "lockedPart2" };      // what you think when the door will not open yet
const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

// what is written on things. The last line of each is who signed it.
const TEXT = {
  note: { kind: "hand", lines: ["TRASH. TONIGHT.", "it has been three weeks. i can smell it from my bed.", "&mdash; your roommate"] },
  notice: { kind: "print", lines: ["restroom: code changed", "the new code is on the notice board.", "&mdash; res life"] },
  board: { kind: "print", lines: ["floor 4 notices", "movie night is cancelled.", "to whoever microwaves fish at night: we know.", "restroom code: ask your RA. last door. knock like you mean it.", "&mdash; res life"] },
  slip: { kind: "hand", lines: ["it is 4 am.", "0420.", "do not knock on this door again.", "&mdash; d."] },
  // the next night
  notice1: { kind: "print", lines: ["restroom: code changed. again.", "the new code has been sent up in the lift.", "&mdash; res life"] },
  slip1: { kind: "print", lines: ["restroom code: 0421", "not valid until initialled by your RA.", "&mdash; res life"] },
  slip1b: { kind: "hand", lines: ["0421.", "initialled.", "do not bring me paperwork at 4 am.", "&mdash; d."] },
  // the night after that
  board2: { kind: "print", lines: ["floor 4 notices", "movie night is still cancelled.", "the fish. we still know.", "restroom code: posted at the trash room.", "&mdash; res life"] },
  closed: { kind: "print", lines: ["trash room: closed for cleaning", "leave bags by the lift.", "restroom code: ask your RA. last door.", "&mdash; res life"] },
  slip2: { kind: "hand", lines: ["0420.", "it is the same code.", "it was always going to be the same code.", "&mdash; d."] },
};

export function createErrands(env) {
  const { camera, fromRoom, U, V, EYE, HALL_FLOOR, keys, velocity, P, T, G, sound, hint, think, note } = env;
  const props = createProps(env.scene, env.LOOK);
  const ROOM_FLOOR = -0.05, Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const facing = (dir) => new THREE.Quaternion().setFromUnitVectors(Z, dir.clone().normalize());
  const _f = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion();
  const mid = (a) => (a[0] + a[1]) / 2;
  const gesture = (name, o) => env.body?.gesture(name, o);
  const hands = () => env.hands?.();
  const using = () => keys.has("KeyE") || keys.has("Mouse0");                 // held down: the key, or the left button
  // a sound that may not exist yet falls back to one that does
  const play = (name, fallback, o) => { if (sound.SOUNDS[name]) sound.play(name, o); else if (fallback) sound.play(fallback, o); };

  // ---- places (room frame, from PLACES)
  const tree = env.tree ? [env.tree.dot(U), env.tree.dot(V)] : P.tree;
  const at = {
    note: fromRoom(P.note[0], P.note[1], 1.42),
    bag: fromRoom(P.bag[0], P.bag[1], ROOM_FLOOR),
    trash: fromRoom(P.restroom.u + 0.25, mid(P.trashRoom.v), 0.9),
    trashIn: fromRoom(P.restroom.u + 0.85, mid(P.trashRoom.v) + 0.1, HALL_FLOOR),
    door: fromRoom(P.restroom.u - 0.02, mid(P.restroom.v), 1.25),
    notice: fromRoom(P.restroom.u - P.noticeProud, mid(P.restroom.v) + 0.05, 1.5),
    board: fromRoom(P.board.u, P.board.v, 1.5),
    ra: fromRoom(P.ra.u, P.ra.v, 1.25),
    slip: fromRoom(P.ra.u - 0.05, P.ra.v - 0.42, HALL_FLOOR + 0.05),          // the cloned floor here sits a little above the corridor's level
    roll: fromRoom(tree[0] - 0.52, tree[1] + 0.05, 1.25),
    bed: fromRoom(P.couch.sit[0], P.couch.sit[1], 0.75),
  };
  const corridorFace = facing(U.clone().negate());                // on the far wall, looking back across the corridor
  // later nights: the roll you took home (on your desk, in front of the monitors), and a notice on the corridor's far
  // wall just before the trash room's doorway (the wall's face there is at u 5.80: measured in the capture)
  at.deskRoll = fromRoom(0.98, 6.34, 0.8);
  at.closed = fromRoom(5.77, P.trashRoom.v[0] - 0.28, 1.5);
  // the lift (src/main.js `lift`): the middle of its doorway, the floor of the car just inside the sill, a place on the
  // lobby floor beside the doors, and where you stand to wait for it. Worked out from the lift itself, once it is there.
  function liftPlaces() {
    const L = env.lift; if (!L) return false;
    if (!L.dir) L.close(true);                                    // (its own frame is made the first time it is posed)
    const m = L.mouth(), d = L.dir; if (!m || !d) return false;
    const out = U.clone().multiplyScalar(-d.dot(V)).addScaledVector(V, d.dot(U));      // out of the doors, into the lobby
    const on = (along, outward, y) => { const p = m.clone().addScaledVector(d, along).addScaledVector(out, outward); return fromRoom(p.dot(U), p.dot(V), y); };
    at.lift = on(0, 0, HALL_FLOOR + 1.25); at.liftSlip = on(0.05, -0.3, HALL_FLOOR + 0.04);
    at.liftBag = on(-0.95, 0.78, HALL_FLOOR); at.liftBagAim = on(-0.7, 0.6, HALL_FLOOR + 0.45);
    const s = on(0, 1.45, 0); at.liftStand = [s.dot(U), s.dot(V)];
    return true;
  }

  // ---- what is drawn over the picture (styles: index.html)
  const el = (id, html = "") => { const d = document.createElement("div"); d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
  const dom = {
    stall: el("g-stall"),                                 // the black you pass through on the way in and out (the room itself: src/game/stall.js)
    prompt: el("g-prompt"), dot: el("g-dot"), read: el("g-read"), phone: el("g-phone"),
  };

  const X = { view: { on: false, feet: 0, feetX: 0, gap: 1, knock: 0, flush: 0, wash: -1 } };      // view: what the restroom's own scene is told (main.js hands it to src/game/stall.js)
  function reset() {
    X.view.on = false;
    env.door?.close(true);                               // a new night: the restroom door is shut
    const kind = nightKind(G.level ?? 0), lifted = liftPlaces();
    Object.assign(X, {
      night: lifted ? kind : 0,                            // which chain tonight is (the later ones both need the lift)
      code: kind === 1 && lifted ? "0421" : "0420",
      knowClosed: false, toldPaper: false, toldTree: false, liftBusy: false, liftOpen: false, liftDoors: false, liftT: 0, liftStay: 0, liftCalls: 0,
      step: "go", knowTrash: false, carrying: false, trashDone: false, bagAt: at.bag.clone(), drops: 0,
      knocks: 0, knockAt: -99, knockTotal: 0, slipT: 0, slipOut: false, readT: 0,
      hasRoll: false, peed: false, flushed: false, washed: false,
      inside: null, spot: null, phoneT: 0, readFor: 0, readKind: "plain", lines: [], inLobby: false, stallK: 0, stallIn: 0, slipHeld: 0, flushT: 0, usedT: 0,
      battery: 3, gapDim: 0, saidFeet: false,                                // the phone's last few per cent; the light under the restroom door, crossed (src/game/director.js)
    });
    props.bag.put(at.bag); props.note.put(at.note, facing(V)); props.notice.put(at.notice, corridorFace); env.door?.attach(props.notice.mesh);
    props.slip.hide();
    props.strayRoll?.hide();      // (the floor's own roll, from the night before: only entering the night used to clear it, after the intro had looked at it)
    props.roll1.put(at.roll, facing(U.clone().negate()));
    props.roll2.put(fromRoom(tree[0] - 0.27, tree[1] - 0.17, 1.63), facing(U.clone().negate().addScaledVector(V, -0.5)));
    props.roll3.put(fromRoom(tree[0] - 0.42, tree[1] + 0.22, 0.82), facing(U.clone().negate().addScaledVector(V, 0.6)));
    if (X.night === 1) props.deskRoll.put(at.deskRoll, facing(V)); else props.deskRoll.hide();
    if (X.night === 2) props.closed.put(at.closed, corridorFace); else props.closed.hide();
    if (lifted) env.lift.close(true);
    hideUI();
  }
  const chain = () => CHAINS[X.night ?? 0];
  const idx = () => chain().indexOf(X.step);
  // (the chapter's numeral is counted along tonight's chain; "code" is the one step that is not a chapter)
  function setStep(s) { if (X.step === s) return; X.step = s; note("errand: " + s); env.chapter(s, ROMAN[chain().filter((x) => x !== "code").indexOf(s)]); showPhone(5); }

  // ---- reading. kind: "hand" / "print" (a thing held up in front of you) or "plain" (words in the dark)
  function read(lines, seconds = 6, kind = "plain") {
    X.lines = lines; X.readFor = seconds; X.readKind = kind; dom.read.dataset.kind = kind; X.readAt = camera.position.clone();
    dom.read.innerHTML = `<div class="${kind}">` + lines.map((l) => `<p${l.startsWith("&mdash;") ? ' class="by"' : ""}>${l}</p>`).join("") + "</div>";
  }
  const readThing = (name, seconds = 7) => read(TEXT[name].lines, seconds, TEXT[name].kind);

  // ---- the phone: the time, and tonight's list (it writes itself as you find things out)
  function phone() {
    const i = idx(), row = (text, done) => `<p${done ? ' class="done"' : ""}>${text}</p>`;
    let h = `<div class="bar"><span>night mode</span><span>${X.battery ?? 3}%</span></div><div class="time">${env.clock().replace(" am", "")}</div><h2>notes &middot; tonight</h2>` + row("pee", X.peed);
    if (X.knowTrash) h += row(X.night === 2 && X.knowClosed ? "the trash. by the lift: the trash room is closed" : "take out the trash", X.trashDone);
    if (X.night === 1) {
      if (i >= 1) h += row("restroom is locked. the code is in the lift", i > 1);
      if (i >= 2) h += row("the code wants the RA's initials. last door", i > 2);
      if (X.toldPaper) h += row("toilet paper. my desk", X.hasRoll);
    } else if (X.night === 2) {
      if (i >= 1) h += row("restroom is locked. the board", i > 1);
      if (i >= 2) h += row("the code. a notice at the trash room", i > 2 || X.knowClosed);
      if (i >= 3) h += row("the code. the RA, last door", i > 3);
      if (i >= 5) h += row("toilet paper. the tree by the lifts", i > 5);
    } else {
      if (i >= 1) h += row("restroom is locked. the board", i > 1);
      if (i >= 2) h += row("the code. the RA, last door", i > 2);
      if (i >= 4) h += row("toilet paper. the tree by the lifts", i > 4);
    }
    if (X.peed) h += row("flush", X.flushed);
    if (X.step === "bed") h += row("bed", false);
    return h;
  }
  function showPhone(seconds) { X.phoneT = Math.max(X.phoneT, seconds); }

  // ---- inside the restroom. You never see it: it is dark, there is the door, and the light of the
  // corridor under it. It is the sound that counts, and what crosses that light.
  function enter(kind) {
    X.inside = { kind, t: 0, sub: "in", prog: 0, idle: 0, shown: 0 };
    velocity.set(0, 0, 0);
    sound.play("door_open"); note("inside: " + kind);
    env.door?.open();                                    // the door itself swings in (main.js)
    gesture("enter");                                    // into the door as the dark comes up
    env.quiet?.();                                       // whatever you were thinking, you stop
  }
  function leave() {
    const I = X.inside; if (!I) return;
    X.inside = null; sound.loop("pee", 0); sound.loop("tap", 0);
    sound.play("door_close"); gesture("leave"); env.door?.close();
    env.out?.();                                         // (the rules are told: whoever is out there waits until you can see him)
    // back in the corridor, facing the way home
    const v = camera.position.dot(V);
    camera.lookAt(fromRoom(P.corridorU, v - 6, EYE));
    X.readFor = 0;
    if (I.kind === "notp") { const next = chain()[chain().indexOf("code") + 1]; X.toldPaper = true; setStep(next); hint(next === "home" ? "noPaperHome" : "noPaper"); }
    else { setStep("bed"); hint(X.washed ? "afterClean" : "after", null, null, 2); }
    note("out");
  }
  function insideUpdate(dt) {
    const I = X.inside; I.t += dt;
    if (I.kind === "notp") {
      const lines = X.night === 1 ? ["no toilet paper.", "i took a roll home last night.", "it is on my desk."] : ["no toilet paper.", "of course.", "the christmas tree by the lifts is covered in it."], n = I.t < 1.2 ? 0 : I.t < 2.8 ? 1 : I.t < 4.4 ? 2 : 3;
      if (n !== I.shown) { I.shown = n; read(lines.slice(0, n), 9); }
      if (I.t > 8) leave();
      return;
    }
    // the pee
    if (I.sub === "in" && I.t > 1.0) { I.sub = "go"; read(["finally."], 3); sound.play("zip"); }
    if (I.sub === "go") {
      const holding = using();
      if (holding) { I.prog += dt; I.idle = 0; } else I.idle += dt;
      sound.loop("pee", holding ? 0.9 : 0);
      const n = I.prog < 0.4 ? 0 : I.prog < T.peeTime * 0.45 ? 1 : 2;
      if (n !== I.shown) { I.shown = n; if (n) read([n === 1 ? "..." : "there it is."], 5); }
      if (!holding && I.idle > 1.6 && I.prog > 0.4 && I.prog < T.peeTime) { read(["do not stop now."], 2); I.idle = 0; }
      if (I.prog >= T.peeTime) { I.sub = "flush"; X.peed = true; sound.loop("pee", 0); sound.play("zip", { delay: 0.55 }); read(["that is what all of this was for.", "flush."], 30); showPhone(4); note("peed"); }
    } else if (I.sub === "wash" || I.sub === "done") {
      // nothing puts you out: you can stand in here as long as you like. What the flush called does not go away.
      if (keys.has("KeyS") || keys.has("KeyW")) leave();
    } else if (I.sub === "washing") {
      I.prog += dt; sound.loop("tap", 0.8);
      if (I.prog >= T.washTime) { X.washed = true; note("washed"); I.sub = "done"; sound.loop("tap", 0); }
    }
    // the light under the door, broken by two feet (X.view is this file's own account of it: see draw())
    if (X.inside && !X.saidFeet && X.view.on && X.view.feet > 0.75) { X.saidFeet = true; read(["that is not the RA."], 5); note("feet at the door"); }
  }
  function insideKey() {
    const I = X.inside;
    if (I.kind === "notp") { if (I.t > 1.5) I.t = Math.max(I.t, 8); return; }
    if (I.sub === "flush") {
      sound.play("flush", { gain: 1.4 }); X.flushed = true; note("flush");
      X.flushT = 2.6; env.kick?.(0.5, "thud"); env.body?.jar(0.02);          // the whole room shakes with it
      G.noise = 1; env.billEmerges();                       // every time
      I.sub = "wash"; I.wait = 0; read(["everyone heard that.", "wash your hands?"], 30); showPhone(3);
    } else if (I.sub === "wash") { I.sub = "washing"; I.prog = 0; read(["..."], 10); }
  }

  // ---- the things you can press E on
  const spots = [
    { id: "note", pos: at.note, reach: 1.5, on: () => !X.knowTrash && !env.inCorridor(), label: () => "read",
      act() { X.knowTrash = true; sound.play("paper", { gain: 5 }); readThing("note"); think("noteAfter", 0); showPhone(7); note("note read"); gesture("take"); } },
    { id: "bag", get pos() { return X.bagAt; }, reach: 1.9, cone: 0.75, on: () => !X.carrying && !X.trashDone, label: () => "take the trash",
      act() {
        X.carrying = true; X.knowTrash = true; sound.play("rustle", { gain: 2.4 }); play("pickup", null, { gain: 1.4 }); think("bag"); showPhone(4); note("bag up");
        gesture("reach"); hands()?.grab("bag", X.bagAt, props.bag.mesh.quaternion, 0.46); props.bag.hide();      // you bend, and it comes up off the floor into your hand
      } },
    { id: "trash", pos: at.trash, reach: 2.0, cone: 0.7, on: () => X.carrying && X.night !== 2, label: () => "throw it in",
      act() {
        X.carrying = false; X.trashDone = true; env.addNoise(T.tossNoise);
        // a swing, and it goes: through the doorway in an arc, and lands. (The rule is already settled; this is the seeing of it.)
        const q = new THREE.Quaternion().setFromAxisAngle(Y, 0.9), land = () => { if (X.trashDone) props.bag.put(at.trashIn, q); };
        const h = hands(); gesture("toss", { side: -1 });
        if (h) { props.bag.hide(); h.send("bag", at.trashIn, q, { seconds: 0.62, arc: 0.3, spin: 1.1, end: land }); sound.play("bag_drop", { gain: 1.2, delay: 0.58 }); }
        else { land(); sound.play("bag_drop", { gain: 1.2 }); }
        hint("trashDone", null, null, 0); showPhone(5); note("trash out"); env.moment?.("trashSettle");
      } },
    { id: "door", pos: at.door, reach: 1.7, cone: 0.6, on: () => X.step !== "bed",
      label: () => (X.step === "code" ? "enter " + X.code : X.step === "pee" ? "go in" : X.step === "go" ? "open" : "try the door"),
      act() {
        const s = X.step;
        if (s === "go") { sound.play("locked"); gesture("shove"); env.door?.shake(); setStep(chain()[1]); readThing(X.night === 1 ? "notice1" : "notice"); think(X.night === 1 ? "liftAfter" : "lockedAfter", 0); }
        else if (LOCKED[s]) { sound.play("locked"); gesture("shove"); env.door?.shake(); hint(LOCKED[s]); }
        else if (s === "tp") hint("stillNoPaper");
        else if (s === "home") hint("stillNoPaperHome");
        else if (G.bill.state !== "away") hint("notWithHim");
        else if (s === "code" && X.hasRoll) { setStep("pee"); enter("pee"); }      // (the next night: the roll was on your desk, and you brought it)
        else enter(s === "code" ? "notp" : "pee");
      } },
    { id: "ra", pos: at.ra, reach: 2.0, cone: 0.6, on: () => X.step === "ra" && !X.slipOut && X.slipT <= 0, label: () => "knock", act: knock },
    { id: "slip", pos: at.slip, reach: 2.5, cone: 0.8, on: () => X.slipOut && X.step === "ra", label: () => "pick it up",
      act() {
        sound.play("paper", { gain: 4.5 }); play("pickup", null, { gain: 0.9 }); setStep("code");
        readThing(X.night === 1 ? "slip1b" : X.night === 2 ? "slip2" : "slip"); think(X.night === 1 ? "slipAfter1" : X.night === 2 ? "slipAfter2" : "slipAfter", 0);
        gesture("reach"); hands()?.grab("slip", at.slip, props.slip.mesh.quaternion, 0.5); props.slip.hide(); X.slipHeld = 7;     // it comes up with you, and you read it
      } },
    { id: "roll", pos: at.roll, reach: 1.9, cone: 0.7, on: () => X.step === "tp", label: () => "take a roll",
      act() {
        X.hasRoll = true; play("roll", "paper"); setStep("pee"); hint("roll");
        gesture("take"); hands()?.grab("roll", at.roll, props.roll1.mesh.quaternion, 0.4); props.roll1.hide();
        env.moment?.("treeOut");                          // the tree minds
      } },
    // ---- the next night: the lift, and the roll on your desk
    { id: "lift", get pos() { return at.lift; }, reach: 2.7, cone: 0.8, on: () => X.step === "lift" && !X.liftBusy && !!at.lift && inTheLobby(), label: () => "call the lift",
      act() {
        X.liftBusy = true; X.liftOpen = false; X.liftDoors = false; X.liftT = T.liftWait; X.liftCalls++;
        env.extra?.("switch", { gain: 1.2 }); gesture("knock"); hint("liftCalled", null, null, 2); note("lift called");
      } },
    { id: "liftSlip", get pos() { return at.liftSlip; }, reach: 2.7, cone: 0.85, on: () => X.step === "lift" && X.liftOpen && (X.liftDoors || X.liftStay > LIFT_DOORS[1] - 1) && inTheLobby(), label: () => "pick it up",
      act() {
        sound.play("paper", { gain: 4.5 }); play("pickup", null, { gain: 0.9 }); setStep("ra"); readThing("slip1"); think("liftSlipAfter", 0);
        gesture("reach"); hands()?.grab("slip", at.liftSlip, props.slip.mesh.quaternion, 0.5); props.slip.hide(); X.slipHeld = 7;
        X.liftStay = Math.min(X.liftStay, 3.2);            // it has done what it came for (and its doors need 3.1 s of that to shut)
      } },
    { id: "deskRoll", pos: at.deskRoll, reach: 1.9, cone: 0.75, on: () => X.night === 1 && !X.hasRoll, label: () => "take the roll",
      act() {
        X.hasRoll = true; play("roll", "paper"); gesture("take"); hands()?.grab("roll", at.deskRoll, props.deskRoll.mesh.quaternion, 0.4); props.deskRoll.hide(); note("roll from the desk");
        if (X.step === "home") { setStep("pee"); hint("rollHome"); } else think("rollEarly", 0);
      } },
    // ---- the night after that: the notice at the trash room, and the bag left by the lift
    { id: "closed", pos: at.closed, reach: 2.0, cone: 0.7, on: () => X.night === 2 && (!X.knowClosed || X.step === "part2"), label: () => "read",
      act() {
        X.knowClosed = true; sound.play("paper", { gain: 1.5 }); readThing("closed", 8); showPhone(6); note("closed read");
        if (X.step === "part2") { setStep("ra"); think("part2After", 0); } else think(X.carrying ? "closedBag" : "closedAfter", 0);
      } },
    { id: "liftBag", get pos() { return at.liftBagAim; }, reach: 2.9, cone: 0.9, on: () => X.night === 2 && X.carrying && X.knowClosed && !!at.lift && inTheLobby(), label: () => "leave it here",
      act() {
        X.carrying = false; X.trashDone = true; env.addNoise(T.tossNoise);
        const q = new THREE.Quaternion().setFromAxisAngle(Y, 0.4), land = () => { if (X.trashDone) props.bag.put(at.liftBag, q); };
        const h = hands(); gesture("reach");
        if (h) { props.bag.hide(); h.send("bag", at.liftBag, q, { seconds: 0.4, arc: 0.04, end: land }); sound.play("bag_drop", { gain: 1.0, delay: 0.36 }); }
        else { land(); sound.play("bag_drop", { gain: 1.0 }); }
        hint("trashLift", null, null, 0); showPhone(5); note("trash out");
      } },
    { id: "bed", pos: at.bed, reach: 1.9, cone: 0.8, on: () => !env.inCorridor(), label: () => "lie down",
      act() {
        if (X.step !== "bed") return hint("bedPee");
        if (X.carrying) return hint("bedBag");
        if (!X.trashDone) return hint(X.knowTrash ? (X.night === 2 && X.knowClosed ? "bedTrashLift" : "bedTrash") : "bedNote");
        if (G.bill.state !== "away") return hint("bedBill");
        if (G.and.state === "door") return hint("bedDoor");
        env.win(summary());
      } },
  ];
  function pick() {
    camera.getWorldDirection(_f);
    let best = null, bestAng = 9;
    for (const h of spots) {
      if (!h.on()) continue;
      const mine = h === X.spot, give = mine ? 1.28 : 1;       // what you are already on stays yours a little past the edge: the prompt does not flicker
      _d.copy(h.pos).sub(camera.position); const dist = _d.length();
      if (dist > h.reach * (mine ? 1.1 : 1)) continue;
      const ang = Math.acos(clamp(_d.dot(_f) / Math.max(dist, 1e-6), -1, 1));
      if (ang > (h.cone ?? 0.55) * give || ang / give >= bestAng) continue;
      best = h; bestAng = ang / give;
    }
    return best;
  }

  function knock() {
    const gap = G.t - X.knockAt;
    if (gap < T.knockEvery) { if (gap > 0.15) think("knockSoon", 2); return; }      // (a knock that did not count used to be swallowed without a word)
    X.knocks = gap > T.knockGap ? 1 : X.knocks + 1;
    X.knockAt = G.t; X.knockTotal++;
    sound.play("knock", { pos: at.ra, gain: 1.6 }); gesture("knock");
    note("knock " + X.knocks);
    if (X.knocks >= T.knocksNeeded) { X.slipT = T.slipDelay; hint("knock3", null, null, 2); }
    else hint(X.knocks === 1 ? "knock1" : "knock2", null, null, 2);
    // (The noise is counted after the line about the knock is said, here and wherever a bang has a line of its own.
    // Counted first, a knock that filled the line brought Bill and then put "something moves behind the door." over
    // the two lines that say what he is and where he will not follow, for the rest of the night.)
    env.addNoise(T.knockNoise);
  }

  function drop(why) {
    X.carrying = false; X.drops++;
    X.bagAt = camera.position.clone().setY(env.inCorridor() ? HALL_FLOOR : ROOM_FLOOR);
    const q = new THREE.Quaternion().setFromAxisAngle(Y, X.drops * 1.3), where = X.bagAt, land = () => { if (!X.carrying && !X.trashDone && X.bagAt === where) props.bag.put(where, q); };
    const h = hands(); gesture("fall");
    if (h) { props.bag.hide(); h.send("bag", where, q, { seconds: 0.3, arc: 0.0, end: land }); } else land();
    sound.play("bag_drop", h ? { delay: 0.26 } : undefined);
    hint("dropped", null, null, 2); note("bag dropped: " + why);
    env.addNoise(T.dropNoise);
  }

  // The lift's button, its floor and the place by its doors are reached from inside the lobby (past the wall's inner
  // face, u 6.42). A prompt asks about no wall: from the lobby's mouth, by its jamb, all three were in reach through
  // the corner of the wall, and that is a spot the one on the floor cannot get to.
  const inTheLobby = () => camera.position.dot(U) > 6.42;
  // The lift, when you have called it (the next night). It takes its time; the motor is heard before the doors go; it
  // stands open a while with the slip on its floor, and it goes. Called again, it comes again, and the slip is still in it.
  const LIFT_DOORS = [1.4, 3.1];      // seconds: how long before it is here its doors begin to open, and before it is gone that they begin to shut (they take 3.1 to shut: at 2.4 it was "gone" with them a fifth open)
  function liftTick(dt) {
    const L = env.lift, before = X.liftT; X.liftT -= dt;
    // (The doors take 2.3 s to part and 3 s to shut. They used to start as the rules flipped: the slip could be
    // picked up through shut doors, and at the other end it vanished, "it went" was said and the lift could be called
    // again while the car still stood open. So the doors lead: they begin to open before it is here, and to shut
    // before it is gone.)
    const doorsOpen = () => { if (!X.liftDoors) { X.liftDoors = true; L?.open(); env.extra?.("lift_open", { pos: at.lift, gain: 2.2 }); if (X.step === "lift") props.slip.put(at.liftSlip, _q.setFromUnitVectors(Z, Y)); } };
    if (!X.liftOpen) {
      if (before > T.liftMotor && X.liftT <= T.liftMotor) env.extra?.("lift_come", { pos: at.lift, gain: 2.6 });
      if (X.liftT <= LIFT_DOORS[0]) doorsOpen();
      if (X.liftT <= 0) {
        X.liftOpen = true; X.liftStay = T.liftStay; doorsOpen(); note("lift here");
        if (X.step === "lift") { props.slip.put(at.liftSlip, _q.setFromUnitVectors(Z, Y)); hint("liftHere", null, null, 2); }
        env.loud?.(at.lift); env.addNoise(T.liftNoise);      // (after its own line: what its doors wake is what stays on the screen. The doors first, so that it is the lift he is woken by, not you.)
      }
    } else {
      X.liftStay -= dt;
      if (X.liftDoors && X.liftStay <= LIFT_DOORS[1]) { X.liftDoors = false; L?.close(); env.extra?.("lift_close", { pos: at.lift, gain: 2.2 }); }
      if (X.liftStay <= 0) {
        X.liftOpen = false; X.liftBusy = false; note("lift gone");
        if (X.liftDoors) { X.liftDoors = false; L?.close(); env.extra?.("lift_close", { pos: at.lift, gain: 2.2 }); }
        if (X.step === "lift") { props.slip.hide(); hint("liftGone", null, null, 2); }
      }
    }
  }

  // Ethan lives in the lift lobby with the tree. His rule is in src/game.js (orderEthan, and the "Ethan" block of
  // update): what he hears, his hiss, his crawl, his spring. The errands only tell him about bangs (env.loud, addNoise).
  function ethan(dt, s) { /* nothing of his is the errands' to decide: s = { inLobby, nearTree (metres), hasRoll, step } */ }

  // ---- once a tick while the night is being played
  function update(dt, speed) {
    const cam = camera.position, pu = cam.dot(U), pv = cam.dot(V);
    X.inLobby = pu > P.corridorU + 0.6;
    // the night the roll is at home: the tree still has rolls on it, and you are in front of it out of habit. Say why not.
    if (X.night === 1 && X.step === "home" && X.inLobby && !X.toldTree) { X.toldTree = true; think("notTree", 0); }
    ethan(dt, { inLobby: X.inLobby, nearTree: Math.hypot(pu - tree[0], pv - tree[1]), hasRoll: X.hasRoll, step: X.step });
    if (X.liftBusy) liftTick(dt);
    if (X.inside) { insideUpdate(dt); X.spot = null; }
    else {
      if (X.carrying && speed > T.bagDropSpeed) drop("ran");
      // the RA goes back to sleep if you let him
      if (X.step === "ra" && X.knocks > 0 && X.slipT <= 0 && !X.slipOut && G.t - X.knockAt > T.knockGap) { X.knocks = 0; hint("raAsleep"); }
      if (X.slipT > 0) { X.slipT -= dt; if (X.slipT <= 0) { X.slipOut = true; props.slip.put(at.slip, _q.setFromUnitVectors(Z, Y)); sound.play("paper", { gain: 3.2 }); hint("slipOut", null, null, 2); } }
      X.spot = pick();
      // the board reads itself while you look at it
      if (X.step === "board") {
        camera.getWorldDirection(_f); _d.copy(at.board).sub(cam); const dist = _d.length();
        const looking = dist < 2.4 && Math.acos(clamp(_d.dot(_f) / dist, -1, 1)) < 0.5;
        X.readT = looking ? X.readT + dt : Math.max(0, X.readT - dt * 2);
        if (X.readT >= T.readTime) {
          X.readT = 0;
          if (X.night === 2) { const known = X.knowClosed; setStep(known ? "ra" : "part2"); readThing("board2", 9); think(known ? "boardKnown" : "boardAfter2", 0); }      // (you may have read the next notice already, on your way past with the bag)
          else { setStep("ra"); readThing("board", 9); think("boardAfter", 0); }
        }
      } else X.readT = 0;
    }
    X.slipHeld = Math.max(0, X.slipHeld - dt); X.flushT = Math.max(0, X.flushT - dt); X.usedT = Math.max(0, X.usedT - dt); X.gapDim = Math.max(0, X.gapDim - dt);
    draw(dt);
  }

  // ---- everything this file puts on the screen
  const key = (k, what) => `<kbd>${k}</kbd>${what}`, meter = (k) => `<u><i style="width:${(clamp(k, 0, 1) * 100).toFixed(1)}%"></i></u>`;
  function draw(dt) {
    const I = X.inside, reading = X.step === "board" && X.readT > 0.05 && !I;
    // the prompt: what E would do, and how far along a held thing is
    let p = "";
    if (I) { if (I.kind === "pee") p = I.sub === "go" ? key("e", "hold") + meter(I.prog / T.peeTime) : I.sub === "flush" ? key("e", "flush") : I.sub === "wash" ? key("e", "wash your hands") + " &nbsp; " + key("s", "leave") : I.sub === "washing" ? meter(I.prog / T.washTime) : I.sub === "done" ? key("s", "leave") : ""; }
    else if (reading) p = "reading" + meter(X.readT / T.readTime);
    else if (X.spot) p = key("e", X.spot.label());
    if (p !== dom.prompt.dataset.p) { dom.prompt.dataset.p = p; if (p) dom.prompt.innerHTML = p; }      // (when it goes, it fades with its words still on it)
    dom.prompt.style.opacity = p ? 0.9 : 0;
    // a point where your eyes are, only while there is something there to use; it closes when you use it
    const aimed = !I && !reading && !!X.spot;
    dom.dot.style.opacity = aimed ? 0.85 : 0; dom.dot.style.transform = `translate(-50%, -50%) scale(${(aimed ? 1 - 0.55 * Math.min(1, X.usedT / 0.22) : 0.4).toFixed(2)})`;
    // the phone: Tab, or by itself for a moment when the list changes
    X.phoneT = Math.max(0, X.phoneT - dt);
    const up = !I && (keys.has("Tab") || X.phoneT > 0);
    if (up) { const h = phone(); if (h !== dom.phone.dataset.h) { dom.phone.dataset.h = h; dom.phone.innerHTML = h; } }
    if (up && !X.phoneUp) env.extra?.("phone");
    X.phoneUp = up; dom.phone.classList.toggle("up", up);
    // it is in your hand: it rides your steps a little, and tips as you turn
    const b = env.body;
    if (up && b) { dom.phone.style.translate = `${(-b.off.x * 420 - b.turn * 2.2).toFixed(1)}px ${(-b.off.y * 520).toFixed(1)}px`; dom.phone.style.rotate = `${(b.roll * -40 + b.turn * 0.35).toFixed(2)}deg`; }
    // a thought and the phone must not sit on top of each other in a small window: the thought moves up out of its way
    if ((X.drawN = (X.drawN ?? 0) + 1) % 8 === 0 || up !== X.wasUp) {
      X.wasUp = up; const hintEl = env.ui?.hint; let lift = 0;
      if (up && hintEl && hintEl.textContent) {
        // (from where things are laid out, not where a transition has got them to)
        const r = document.createRange(); r.selectNodeContents(hintEl); const w = r.getBoundingClientRect().width;
        const right = innerWidth / 2 + w / 2, bottom = hintEl.offsetTop + hintEl.offsetHeight, top = innerHeight - dom.phone.offsetHeight;
        if (w && right > dom.phone.offsetLeft - 14) lift = Math.max(0, Math.round(bottom - top + 14));
      }
      if (lift !== X.hintLift && hintEl) { X.hintLift = lift; hintEl.style.transform = lift ? `translateY(${-lift.toFixed(0)}px)` : ""; }
    }
    // what you are reading (it comes down once you have walked off with it: the slip from the lift was held over your
    // eyes for seven seconds, with what the lift's doors woke coming across the floor)
    if (X.readFor > 0.6 && X.readAt && Math.hypot(camera.position.x - X.readAt.x, camera.position.z - X.readAt.z) > 1.2) X.readFor = 0.6;
    X.readFor = Math.max(0, X.readFor - dt);
    dom.read.style.opacity = (Math.min(1, X.readFor / 0.7) * 0.97).toFixed(3);
    // the restroom: the dark, the door, the light under it; and after the flush, what stands in that light.
    // Going in: the door is seen to swing, the picture goes to black, and it comes back up on the room (src/game/stall.js,
    // which main.js draws while view.on). Coming out: black at once, and the corridor comes up from it.
    X.stallK = clamp(X.stallK + (I ? (I.t > 0.3 ? dt / 0.55 : 0) : -dt / 0.45), 0, 1);
    const within = !!I && X.stallK >= 1;
    X.stallIn = within ? Math.min(1, X.stallIn + dt / 0.9) : 0;
    dom.stall.style.opacity = (within ? 1 - ease(X.stallIn) : ease(X.stallK)).toFixed(3);
    const view = X.view;
    view.on = within;
    if (within) {
      const d = env.billDist();
      view.feet = d < 3.4 ? 1 - smooth(d, 1.3, 3.4) : 0;                                                    // he is at the door
      view.gap = X.gapDim > 0 ? 0.22 + 0.5 * Math.abs(Math.sin(X.gapDim * 5.2)) : 1;                        // someone is standing there: the light under it breaks
      view.knock = X.gapDim > 0.55 ? 1 : 0;                                                                 // ...and has a hand on the handle
      view.flush = Math.min(1, X.flushT / 0.6);
      view.wash = I.sub === "washing" ? I.prog : I.sub === "done" ? T.washTime : -1;                                                         // at the tap: your back to the door
    }
  }
  // every frame of anything (title, free roam, a death): props are part of the place
  function frame(cold = null, treeK = 1, deskK = 1) { props.treeK = treeK; props.deskK = deskK; props.update(camera.position, env.isRaw(), cold); }
  function hideUI() {
    dom.prompt.style.opacity = 0; dom.prompt.dataset.p = ""; dom.prompt.innerHTML = ""; dom.dot.style.opacity = 0; dom.phone.classList.remove("up"); dom.read.style.opacity = 0; dom.stall.style.opacity = 0;
    if (env.ui?.hint) env.ui.hint.style.transform = "";
    X.readFor = 0; X.phoneT = 0; X.phoneUp = false; X.stallK = 0; X.stallIn = 0; X.view.on = false; X.hintLift = 0; X.spot = null; sound.loop("pee", 0); sound.loop("tap", 0);
  }

  // true = the key was an errand's
  function onKey(code) {
    if (code === "Tab") return true;
    if (code !== "KeyE" && code !== "Mouse0") return false;                  // E, or the left button
    // (what you are looking at is worked out once a tick: a second press before the next one must not use it again.
    // The toss made its noise twice; the lift was called twice.)
    if (X.inside) insideKey(); else { let s = X.spot ?? pick(); if (s && !s.on()) s = X.spot = pick(); if (s) { X.usedT = 0.22; s.act(); } }
    return true;
  }

  // what the end card says about you
  function summary() {
    const out = ["you peed."];
    out.push(X.night === 2 ? "the trash is by the lift. it is the lift's problem now." : "the trash is out. nobody will thank you.");
    out.push(X.washed ? "you washed your hands." : "you did not wash your hands. it has been noted.");
    out.push(`you knocked on the RA's door ${X.knockTotal} times.` + (X.knockTotal > T.knocksNeeded ? " he counted." : ""));
    if (X.drops) out.push(`you dropped the trash ${X.drops === 1 ? "once" : X.drops + " times"}.`);
    if (X.saidFeet) out.push("you watched two feet under a door and opened it anyway.");
    return out;
  }

  reset();
  return {
    X, props, spots, at, dom, TEXT, reset, update, frame, hideUI, onKey, summary, phone, pick, showPhone,
    // The night is over, however it ended (bed, a death, giving up from the pause menu): you are not in the restroom any
    // more, its door and the lift are shut, and nothing of the errands is on the screen. Without this, giving up from
    // inside left the title and the next intro sounding as if from in there (and free roam with no footsteps).
    end() { X.inside = null; X.liftBusy = false; X.liftOpen = false; X.liftDoors = false; env.door?.close(true); try { if (env.lift?.dir) env.lift.close(true); } catch { /* no lift yet */ } hideUI(); },
    // Nothing of any night is in the place: for the title, which looks into your room (a roll left on the desk by a later
    // night sat in the middle of it).
    clear() { for (const p of Object.values(props.all)) p.hide(); },
    say: (lines, seconds) => read(lines, seconds),            // words in the dark (the restroom), from outside this file
    get inside() { return !!X.inside; },
    get stall() { return X.view; },                           // the restroom as a place: on while it is what you see
    get carrying() { return X.carrying; },
    get holdingRoll() { return X.hasRoll && X.step === "pee" && !X.peed; },             // in your other hand, until it has done its job
    get holdingSlip() { return X.slipHeld > 0 && X.readFor > 0.3; },                    // up in front of you while you read it
    get reading() { return !X.inside && ((X.readFor > 0.45 && X.readKind !== "plain") || (X.step === "board" && X.readT > 0.05)); },
    get phoneUp() { return !!X.phoneUp; },
    // for tests: jump the chain forward
    skipTo(step, o = {}) {
      X.step = step; Object.assign(X, o);
      if (X.trashDone) { X.carrying = false; props.bag.put(X.night === 2 && at.liftBag ? at.liftBag : at.trashIn); }
      if (step === "pee" || step === "bed") { X.hasRoll = true; props.roll1.hide(); props.deskRoll.hide(); }
    },
    get chain() { return chain(); }, get night() { return X.night; },      // tonight's steps, and which of CHAINS they are
  };
}
