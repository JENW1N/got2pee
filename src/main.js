import * as THREE from "three";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import { LOOK, monitorFlicker, treeLights } from "./look.js";
import { createNightShading } from "./night.js";
import { createFilm } from "./film.js";
import { createAir } from "./air.js";
import { createStall } from "./game/stall.js";
import { steadySort } from "./pace.js";
import { recenter, splitBy } from "./cull.js";
import world from "./world.json";   // written by tools/relight.py from the scene file
import { Bill } from "./creatures/creature.js";
import { Anderson } from "./creatures/andersonCreature.js";
import { Ethan } from "./creatures/ethanCreature.js";
import { createGame, TUNE, PLACES } from "./game.js";
import { createInterface } from "./game/interface.js";
import { fail } from "./boot.js";
import { asset } from "./asset.js";

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));   // (only until the film exists: it sets the canvas ratio and the render scale by quality level)
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.03, 60);
const spark = new SparkRenderer({ renderer });
scene.add(spark);

// --- the world ---------------------------------------------------------------
// Two captures baked into one lights-off world (tools/relight.py). Both files
// are already in the same frame, so they load with no transform. Each carries
// light layers rather than colour; `gains` says what its G and B layers are.
// What is on its way, for the title to show while it waits (src/game/front.js): how much of each has arrived,
// where the loader says (the two captures, which are nearly all of it), and whether any of it failed.
const LOADS = ["your room", "the hallway", "the one who watches", "the one who listens", "the one on the floor"].map((name) => ({ name, done: false, failed: false, loaded: 0, total: 0, promise: null }));
// split: { bins, binOf(u, v), label(part) }: once loaded the capture is cut into that many pieces by where each
// splat is (room frame), so that only the pieces you could see are in the scene (src/cull.js, and cull() below).
// Until then, and if it cannot be cut, it is one mesh.
function nightSplat(url, gains, load, split = null) {
  const shading = createNightShading(LOOK);
  const mesh = new SplatMesh({ url, onProgress: (e) => { if (!load) return; load.loaded = e.loaded ?? 0; if (e.lengthComputable && e.total > 0) load.total = e.total; } });
  if (load) { load.promise = mesh.initialized; mesh.initialized.then(() => { load.done = true; }, (err) => { load.failed = true; console.warn(load.name + ":", err); }); }
  mesh.objectModifier = shading.modifier;
  mesh.updateGenerator();
  const w = { mesh, shading, gains, parts: null, shown: true, ready: mesh.initialized };
  if (!split) scene.add(mesh);
  else w.ready = mesh.initialized.then(() => {
    let parts = null;
    try { parts = splitBy(mesh, split.bins, (x, y, z) => split.binOf(x * U.x + z * U.z, x * V.x + z * V.z, y)); } catch (e) { console.warn("split:", e); }
    if (!parts) { scene.add(mesh); return; }
    for (const p of parts) {
      split.label(p); p.shown = false; p.mesh.visible = false;
      // a piece that moves (the restroom door) keeps its splats relative to its hinge, so it is shaded in world space
      if (p.hinge) { recenter(p, p.hinge); p.mesh.worldModifier = shading.modifier; } else p.mesh.objectModifier = shading.modifier;
      p.mesh.updateGenerator(); scene.add(p.mesh);
    }
    w.parts = parts;
    try { mesh.dispose(); } catch { /* it was never drawn */ }
  });
  return w;
}
// The restroom door. It is a real piece of the capture that turns on its hinge: open() when you go in, close() behind
// you, shake() when the handle is tried and it is locked; attach(mesh) makes something taped to it (the notice) turn
// with it. src/game/errands.js calls these; frame() moves it.
const door = {
  part: null, angle: 0, vel: 0, target: 0, rattle: 0, max: 1.3, sign: 0, edge: new THREE.Vector3(), hinge: null, taped: [],
  open() { this.target = this.max; }, close(now = false) { this.target = 0; if (now) { this.angle = 0; this.vel = 0; this.rattle = 0; this.pose(0); } }, shake() { this.rattle = 0.5; },
  get moving() { return Math.abs(this.angle - this.target) > 0.004 || Math.abs(this.vel) > 0.01 || this.rattle > 0; },
  where() { return (this.hinge ??= fromRoom(LEAF.hinge[0], LEAF.hinge[1], 0)); },
  // (call with the door shut: where the thing is now is where it is on the shut door)
  attach(mesh) { const t = this.taped.find((x) => x.mesh === mesh) ?? this.taped[this.taped.push({ mesh }) - 1]; t.off = mesh.position.clone().sub(this.where()); t.q = mesh.quaternion.clone(); },
  pose(a) {
    if (!this.sign) this.sign = V.clone().applyAxisAngle(UP, 0.1).dot(U) > 0 ? 1 : -1;      // which way round is "into the restroom"
    const h = this.where(), turn = this.sign * a;
    if (this.part) this.part.mesh.rotation.y = turn;
    _doorQ.setFromAxisAngle(UP, turn);
    for (const t of this.taped) { t.mesh.position.copy(t.off).applyQuaternion(_doorQ).add(h); t.mesh.quaternion.copy(_doorQ).multiply(t.q); }
    this.edge.copy(V).multiplyScalar(LEAF.v[1] - LEAF.v[0]).applyQuaternion(_doorQ).add(h).setY(1);
  },
  update(dt) {
    // a heavy door on a closer: quick to start, slow to settle (a damped spring, a little under critical so it comes to rest once)
    const k = this.target > this.angle ? 34 : 22, c = 2 * Math.sqrt(k) * 0.92;
    this.vel += (k * (this.target - this.angle) - c * this.vel) * dt; this.angle = Math.max(0, this.angle + this.vel * dt);
    let a = this.angle;
    if (this.rattle > 0) { this.rattle = Math.max(0, this.rattle - dt); const t = 0.5 - this.rattle; a += 0.014 * Math.exp(-t * 7) * Math.abs(Math.sin(t * 34)); }   // tried, and held by the lock: it gives a hair and knocks back
    this.pose(a);
  },
};
const UP = new THREE.Vector3(0, 1, 0), _doorQ = new THREE.Quaternion();
// how the corridor is cut up for culling (cull() and nightSplat; room frame, metres)
const SLAB = { from: -6, size: 4, n: 12 };                          // twelve 4 m slabs along the corridor, v -6 .. 42
const PASSAGE = { u: 1.95 };                                        // your room's entry passage: everything from here to the door
const LOBBY = { u: 7.0, v: [13.5, 24.5], mouth: [17.365, 19.965] }; // the lift lobby's inside: everything past u in that stretch; its mouth on the corridor
// The restroom door's leaf, measured in the capture (2026-11-22): a slab of the far wall 0.8 m wide. It is cut out as
// its own piece so that it can swing (door above). Hinged on the jamb nearer the lifts, it opens inward: coming
// from that way, as you nearly always do, it swings out of sight behind the jamb and leaves the opening dark. The
// slab is cut thick enough to take the sign plate and the handle on its face and the odd splat behind it.
const LEAF = { u: [5.82, 6.32], v: [33.8, 34.6], y: [-0.1, 2.06], hinge: [6.03, 33.8] };
// The lift by the tree (measured in the capture, 2026-11-22). Its doors are a real piece of the capture too: two steel
// leaves, 0.55 m each, meeting a hair left of the middle of a 1.1 m opening, set back 0.38 m in a steel reveal. The wall
// they are in is not square to the corridor: the leaves lie along a line turned LIFT.turn from the room frame's u axis,
// so they are measured, cut and slid in their own frame (s along the doors, d out of them toward the lobby, from
// LIFT.at on the door plane). Each leaf is cut thick, so that what the capture put behind the steel to make it shine
// goes with it, and slides into the pocket behind its jamb. Behind them there is nothing in the capture: lift.car is
// a plain unlit box, there only while the doors are not shut. With the lights on (R) none of this exists: that view
// is the capture, whole. src/game/director.js opens and closes them (the lift that comes for nobody).
const LIFT = { at: [8.25, 15.381], turn: Math.atan(0.3408), s: [-0.585, -0.015, 0.525], d: [-0.7, 0.07], y: [-0.07, 2.32], travel: 0.5, deep: 1.45, air: [0.3, 0.13, 0.15] };      // air: how far out from the steel, and how far in from the opening's sides / floor and top, stray shine is taken with the leaf
const _lc = Math.cos(LIFT.turn), _ls = Math.sin(LIFT.turn);
const liftBin = (u, v, y) => {      // 0 = not a leaf, 1 = the left-hand one, 2 = the right-hand one
  if (y < LIFT.y[0] || y > LIFT.y[1]) return 0;
  const a = u - LIFT.at[0], b = v - LIFT.at[1], s = a * _lc + b * _ls, d = b * _lc - a * _ls;
  if (d < LIFT.d[0] || s < LIFT.s[0] || s > LIFT.s[2]) return 0;
  // in front of the steel, in the air of the recess, the capture has left a little of its shine too: that goes with the
  // leaf behind it (but not the floor, the soffit or the reveal's own sides, which are real and stay)
  if (d > LIFT.d[1] && !(d < LIFT.air[0] && s > LIFT.s[0] + LIFT.air[1] && s < LIFT.s[2] - LIFT.air[1] && y > LIFT.y[0] + LIFT.air[2] && y < LIFT.y[1] - LIFT.air[2])) return 0;
  return s < LIFT.s[1] ? 1 : 2;
};
const liftAt = (s, y, d) => fromRoom(LIFT.at[0] + s * _lc - d * _ls, LIFT.at[1] + s * _ls + d * _lc, y);      // a point of the doors' own frame, in the world
const lift = {
  parts: [], k: 0, vel: 0, target: 0, car: null, o: null, m: null, dir: null, shown: false,
  origin() { return (this.o ??= fromRoom(LIFT.at[0], LIFT.at[1], 0)); },
  mouth() { return (this.m ??= liftAt((LIFT.s[0] + LIFT.s[2]) / 2, 1.2, 0)); },      // the middle of the doorway, chest high: where it is heard from
  open() { this.target = 1; }, close(now = false) { this.target = 0; if (now) { this.k = 0; this.vel = 0; this.pose(); } },
  get moving() { return Math.abs(this.k - this.target) > 0.002 || Math.abs(this.vel) > 0.004; },
  get amount() { return this.k; },
  pose() {
    this.dir ??= U.clone().multiplyScalar(_lc).addScaledVector(V, _ls);
    const o = this.origin();
    for (const p of this.parts) p.mesh.position.copy(o).addScaledVector(this.dir, p.lift * LIFT.travel * this.k);
    if (this.parts.length && !this.car) this.car = liftCar();
    if (this.car) this.car.visible = this.k > 0.002 && this.shown && !showRaw;
  },
  update(dt) {
    // a motor, not a spring: up to speed, across at that speed, eased into the stop
    const top = this.target > this.k ? 0.5 : 0.345;                               // (they open in about 2.3 s and take 3 to shut, which is what the recordings do)
    const want = THREE.MathUtils.clamp((this.target - this.k) * 5, -top, top);
    this.vel += (want - this.vel) * Math.min(1, dt * 7);
    this.k = THREE.MathUtils.clamp(this.k + this.vel * dt, 0, 1);
    if (Math.abs(this.target - this.k) < 0.002 && Math.abs(this.vel) < 0.02) { this.k = this.target; this.vel = 0; }
    this.pose();
  },
};
// The car: five faces of a box open toward the lobby. It takes a breath of the lobby's red at the sill and none by the
// back wall, so that it reads as a space with nobody in it and not as a black card.
function liftCar() {
  const pos = [], col = [], N = 8, s0 = LIFT.s[0] - 0.03, s1 = LIFT.s[2] + 0.03, y0 = LIFT.y[0] - 0.03, y1 = LIFT.y[1] + 0.04;
  const red = LIFT_CAR.red, shade = (d, k) => { const g = k * Math.exp(d / LIFT_CAR.reach); return [red[0] * g, red[1] * g, red[2] * g]; };
  const quad = (a, b, c, e) => { for (const [p, k] of [a, b, c, a, c, e]) { pos.push(...liftAt(p[0], p[1], p[2]).toArray()); col.push(...shade(p[2], k)); } };
  for (let i = 0; i < N; i++) {
    const da = -0.02 - (LIFT.deep - 0.02) * (i / N) ** 1.6, db = -0.02 - (LIFT.deep - 0.02) * ((i + 1) / N) ** 1.6;      // (finer near the sill, where the light is)
    quad([[s0, y0, da], 1], [[s1, y0, da], 1], [[s1, y0, db], 1], [[s0, y0, db], 1]);                    // floor
    quad([[s0, y1, da], 0.25], [[s1, y1, da], 0.25], [[s1, y1, db], 0.25], [[s0, y1, db], 0.25]);        // ceiling
    quad([[s0, y0, da], 0.7], [[s0, y1, da], 0.3], [[s0, y1, db], 0.3], [[s0, y0, db], 0.7]);            // the two sides: lit from below, like everything on this floor
    quad([[s1, y0, da], 0.7], [[s1, y1, da], 0.3], [[s1, y1, db], 0.3], [[s1, y0, db], 0.7]);
  }
  quad([[s0, y0, -LIFT.deep], 0.7], [[s1, y0, -LIFT.deep], 0.7], [[s1, y1, -LIFT.deep], 0.3], [[s0, y1, -LIFT.deep], 0.3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false }));
  mesh.visible = false; mesh.frustumCulled = false; mesh.name = "the lift car";
  scene.add(mesh);
  return mesh;
}
const LIFT_CAR = { red: [0.012, 0.0014, 0.0009], reach: 0.38 };      // the scene's own (linear) red at the sill, and how far in it gets (metres)
const WORLD = [
  // dorm room: B = ultrawide, G = second monitor. Two pieces: the room itself, and the entry passage by the door
  // (from the corridor the passage is nearly all of it you can ever see)
  nightSplat(asset("room_night.spz"), (f) => [LOOK.monitorGain[0] * f.ultrawide, LOOK.monitorGain[1] * f.second], LOADS[0],
    { bins: 2, binOf: (u) => (u >= PASSAGE.u ? 1 : 0), label: (p) => { p.passage = p.bin === 1; } }),
  // corridor + lift lobby: B = whatever monitor light escapes the room, G = the tree. SLAB.n slabs along the
  // corridor, and one more piece for the inside of the lift lobby (a third of the capture, seen only from its mouth)
  nightSplat(asset("hall_night.spz"), (f) => [LOOK.monitorGain[0] * f.ultrawide, LOOK.treeGain * f.tree], LOADS[1], {
    bins: SLAB.n + 4,                 // the slabs, the lobby, the restroom door's leaf, the lift's two leaves
    binOf: (u, v, y) => (u > LEAF.u[0] && u < LEAF.u[1] && v > LEAF.v[0] && v < LEAF.v[1] && y > LEAF.y[0] && y < LEAF.y[1] ? SLAB.n + 1 : u > LOBBY.u && v > LOBBY.v[0] && v < LOBBY.v[1] ? (liftBin(u, v, y) ? SLAB.n + 1 + liftBin(u, v, y) : SLAB.n) : Math.min(SLAB.n - 1, Math.max(0, Math.floor((v - SLAB.from) / SLAB.size)))),
    label: (p) => {
      if (p.bin > SLAB.n + 1) { p.lift = p.bin === SLAB.n + 2 ? -1 : 1; p.hinge = lift.origin(); lift.parts.push(p); return; }      // (a piece with a `hinge` is kept relative to it, so it can move)
      if (p.bin === SLAB.n + 1) { p.leaf = true; p.lo = LEAF.v[0]; p.hi = LEAF.v[1]; p.hinge = door.where(); door.part = p; return; }
      p.lobby = p.bin === SLAB.n; p.lo = p.bin === 0 ? -Infinity : SLAB.from + p.bin * SLAB.size; p.hi = p.bin === SLAB.n - 1 ? Infinity : SLAB.from + (p.bin + 1) * SLAB.size;
    },
  }),
];
// the fairy lights live in the hallway splat
const TREE = world.lamps.find((l) => l.name === "tree");
if (TREE) WORLD[1].shading.uniforms.treePos.value.set(...TREE.center);

// the same repaired world with the lights still on, as captured (R); loaded on first request
const RAW_FILES = [asset("room_repaired.spz"), asset("hall_repaired.spz")];
let rawMeshes = null, rawLoad = null, rawHere = false, rawWanted = false;
let showRaw = false;
function loadRaw() {
  if (rawLoad) return rawLoad;
  const mine = rawMeshes = RAW_FILES.map((url) => {
    const m = new SplatMesh({ url });
    m.visible = false;
    scene.add(m);
    return m;
  });
  rawLoad = Promise.all(mine.map((m) => m.initialized)).then(() => {
    rawHere = true;
    // (asked for with R while it loaded. If the night has ended since, it is not for the ending: R is refused there.)
    let fits = false; try { fits = game.mode === "play" || game.mode === "free"; } catch { /* the game is still being made */ }
    if (rawWanted && fits) setRaw(true); else rawWanted = false;
  }, (e) => {
    // It did not come (160 MB, and a connection can drop). Forgotten, so that the next ask tries again: it used to be
    // kept, failed, for good, and R then showed nothing at all.
    for (const m of mine) { scene.remove(m); try { m.dispose?.(); } catch { /* it never was anything */ } }
    if (rawMeshes === mine) { rawMeshes = null; rawLoad = null; }
    rawWanted = false;
    throw e;
  });
  return rawLoad;
}
function setRaw(on) {
  // Asked for before it has loaded (R in the first seconds): the night stays up until it is here, then the lights come
  // on. It used to switch at once, to a black world, for as long as the download took.
  rawWanted = on;
  if (on && !rawHere) { loadRaw().catch(() => {}); return; }
  if (!on && !showRaw) return;      // already off: only the asking is taken back. (The title says "off" while the game is still being made, before there is anything here to switch.)
  showRaw = on;
  for (const m of rawMeshes ?? []) m.visible = on;
  cull();
  bill?.setRaw(on);
  anderson?.setRaw(on);
  ethan?.setRaw(on);
  film.setRaw(on);
  hud.dataset.mode = on ? "raw" : "night";
}

const film = createFilm(renderer, scene, camera, LOOK);   // owns the canvas size and the render scale from here on (src/film.js)
window.__film = film; window.__renderer = renderer; window.__scene = scene;      // (for looking at what the picture is holding on to: debug/h/leakcheck.js)
// Two options act on the picture from out here, so that nothing else has to carry them (src/game/interface.js sets them):
//   brightness    the first-run card's gain, on top of every exposure anyone asks for (the film ignores exposure with the lights on)
//   reduce motion the film's jolts come at a third of their strength, and the lights do not stutter: the monitors' faults
//                 are slow sags (src/look.js), and what he does to them when he is near is a slow uneven dimming
const picture = { bright: 1, calm: false };
{
  const setExposure = film.setExposure.bind(film), kick = film.kick.bind(film);
  film.setExposure = (e) => setExposure(e * picture.bright);
  film.kick = (k = 1, kind = "thud") => kick(picture.calm ? k * 0.33 : k, kind);
}
let exposure = LOOK.exposure;
film.setExposure(exposure);

// --- first person -----------------------------------------------------------
// Room frame: U runs dorm window -> dorm door -> across the corridor -> into the
// lobby; V runs futon -> desk, and along the corridor. Walkable floor is a set
// of overlapping rectangles in that frame.
const ANG = THREE.MathUtils.degToRad(world.room_angle_deg);
const U = new THREE.Vector3(Math.cos(ANG), 0, -Math.sin(ANG));
const V = new THREE.Vector3(Math.sin(ANG), 0, Math.cos(ANG));
const WALK = world.walk;   // rectangles in the room frame; see "walk" in scenes/floor.json
const EYE = 1.52;
const fromRoom = (u, v, y = EYE) => new THREE.Vector3().addScaledVector(U, u).addScaledVector(V, v).setY(y);

function clampToFloor(p) {
  const u = p.dot(U), v = p.dot(V);
  let best = null;
  for (const r of WALK) {
    const cu = THREE.MathUtils.clamp(u, r.u[0], r.u[1]);
    const cv = THREE.MathUtils.clamp(v, r.v[0], r.v[1]);
    const d = (cu - u) ** 2 + (cv - v) ** 2;
    if (!best || d < best.d) best = { d, cu, cv };
  }
  const y = p.y;
  p.copy(fromRoom(best.cu, best.cv, y));
}

// Mouse look. Pointer lock where the browser allows it; where it does not
// (embedded panes refuse it), hold the mouse button and drag instead.
const canvas = renderer.domElement;
const euler = new THREE.Euler(0, 0, 0, "YXZ");
let dragging = false;
let sensitivity = 1;       // the options menu's mouse setting (src/game/front.js)
// lockInfo: when the mouse was last asked for, and whether the browser said no. src/game/interface.js reads it: where
// the lock is refused it tells the player, once, to hold the button and drag.
const lockInfo = { asked: 0, refused: false, locked: false };
function lock() {
  if (document.pointerLockElement === canvas) return;
  lockInfo.asked = performance.now();
  const plain = () => { try { Promise.resolve(canvas.requestPointerLock()).catch(() => { lockInfo.refused = true; }); } catch { lockInfo.refused = true; /* an embedded pane says no: dragging still looks */ } };
  // raw mouse (options / controls): the mouse as the hand moves it, without the system's pointer acceleration. A browser
  // that cannot do that says so, and is then asked the ordinary way. It takes effect the next time the mouse is taken.
  let raw = false;
  try { raw = !!game.opts.raw; } catch { /* the game is still being made (?free takes the mouse as it starts): the ordinary way */ }
  if (raw) {
    try { Promise.resolve(canvas.requestPointerLock({ unadjustedMovement: true })).catch((e) => { if (e?.name === "NotSupportedError") plain(); else lockInfo.refused = true; }); } catch { plain(); }
    return;
  }
  plain();
}
window.__lock = lock;      // (for src/game/uitest.js)
document.addEventListener("pointerlockerror", () => { lockInfo.refused = true; });
// a drag that leaves the picture (or the pane the picture is in) is still a drag
canvas.addEventListener("pointerdown", (e) => { if (document.pointerLockElement !== canvas) { try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ } } });
// turn your head by this much (radians): the mouse, and a controller's right stick (src/game/pad.js)
function turnHead(yaw, pitch) {
  euler.setFromQuaternion(camera.quaternion);
  euler.y += yaw;
  euler.x = THREE.MathUtils.clamp(euler.x + pitch, -1.45, 1.45);
  camera.quaternion.setFromEuler(euler);
}
// The left button uses what you are looking at, like E ("Mouse0" to the game, held while it is down).
// Only once the mouse is already yours: the click that takes it, or the start of a drag, is not a use.
// Where the lock is refused, a short click that did not turn into a drag counts.
let press = null, everLocked = false;
document.addEventListener("pointerlockchange", () => {
  lockInfo.locked = document.pointerLockElement === canvas;
  if (lockInfo.locked) { everLocked = true; lockInfo.refused = false; lockInfo.asked = 0; }
});
canvas.addEventListener("mousedown", (e) => {
  dragging = true;
  const had = document.pointerLockElement === canvas;
  if (game.wantsMouse) lock();                               // never under a menu: it needs the cursor
  if (e.button !== 0) return;
  press = { t: performance.now(), had, moved: 0 };
  if (had) { keys.add("Mouse0"); game.onKey("Mouse0"); }
});
addEventListener("mouseup", (e) => {
  dragging = false; keys.delete("Mouse0");
  if (e.button === 0 && press && !press.had && document.pointerLockElement !== canvas && performance.now() - press.t < 260 && press.moved < 6) game.onKey("Mouse0");
  if (e.button === 0) press = null;
});
addEventListener("mousemove", (e) => {
  if (press) press.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
  const locked = document.pointerLockElement === canvas;
  if ((!locked && !dragging) || !game.canLook) return;      // no head to turn on the title, in a scene, or under a menu
  // (a browser now and then reports one enormous jump when the lock is taken: not a real movement)
  const dx = THREE.MathUtils.clamp(e.movementX, -300, 300), dy = THREE.MathUtils.clamp(e.movementY, -300, 300);
  turnHead(-dx * 0.0022 * sensitivity, -dy * 0.0022 * sensitivity * (game.opts.invert ? -1 : 1));
});
// This is a place, not a page: nothing scrolls, selects, drags or opens a menu.
for (const type of ["contextmenu", "dragstart", "selectstart"]) addEventListener(type, (e) => e.preventDefault());
addEventListener("wheel", (e) => e.preventDefault(), { passive: false });
const PAGE_KEYS = new Set(["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Quote", "Slash", "Backspace"]);
const keys = new Set();
// Sneak and run can be set to toggle (the options): a press turns it on and it stays on until the next press. It is done
// here, by leaving the key in `keys` after it has come up, so nothing else has to know the difference.
const LATCH = { Space: "sneak", KeyC: "sneak", ShiftLeft: "run", ShiftRight: "run" }, latched = new Set();
function holdKey(e) {
  const what = LATCH[e.code];
  if (!what || game.opts[what] !== "toggle" || game.mode !== "play" || game.front.open) { keys.add(e.code); return; }
  if (e.repeat) return;
  if (latched.has(e.code) && keys.has(e.code)) { keys.delete(e.code); latched.delete(e.code); return; }
  for (const c of [...latched]) if (LATCH[c] !== what) { keys.delete(c); latched.delete(c); }      // sneaking and running do not both stay on
  keys.add(e.code); latched.add(e.code);
}
// What each key on the board went down as. A key that goes down under a menu goes down as itself, and one that goes
// down in the night as the action it has been given: when it comes up it has to come up as the same thing, or a key
// pressed on "begin" that is not the same key in the night (Space, once sneak has been given to Ctrl) is held for ever.
const downAs = new Map();
// The keys whose press (not a repeat of it) happened under a menu. A key still held from the night when a menu comes up
// (an arrow you were looking with, as the death card appears) repeats into the menu and would walk its selection off
// the line it opened on: only keys pressed in the menu move the menu.
const menuDown = new Set();
addEventListener("blur", () => { keys.clear(); latched.clear(); downAs.clear(); menuDown.clear(); });      // a key held while the window goes away must not stay held
// Keys can be given to other things (options / controls / keys: src/game/front.js KEYS). Nothing past this point knows:
// the key that was pressed is turned into the key that action has always had. In a menu nothing is turned (its keys are
// its own, and the arrows always work there). A default key that has been taken away from its action does nothing.
const DEFAULT_OF = { forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", run: "ShiftLeft", sneak: "Space", use: "KeyE", phone: "Tab" };
const FIXED_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyH", "KeyM", "KeyC", "KeyR"];      // keys the night uses that cannot be given away
function asBound(code) {
  const k = game.opts.keys;
  if (!k || game.front.open) return code;
  for (const a in DEFAULT_OF) if (k[a] === code) return DEFAULT_OF[a];
  for (const a in DEFAULT_OF) if (DEFAULT_OF[a] === code) return "Unbound";
  return code;
}
window.__asBound = asBound;
let pictureLost = false;      // the graphics were taken away: there is no night left to ask about, and no key is for it (the card has its own)
addEventListener("keydown", (e0) => {
  if (pictureLost) return;
  if (PAGE_KEYS.has(e0.code) && !e0.ctrlKey && !e0.metaKey && !e0.altKey) e0.preventDefault();
  // In a night, a key that does something in it is the game's even with Ctrl or Alt down. Someone has Ctrl as their sneak
  // key (it can be given: options / controls / keys), and Ctrl+S must not open the browser's save box, nor Ctrl+D its
  // bookmarks, nor Ctrl+E its address bar, in the middle of the corridor. (Ctrl+W is the one a page is not allowed to
  // stop: see `leaving` below.) When the modifier that is down is itself one of the game's keys, that goes for every key
  // the night uses, with Shift or without: creeping (Ctrl) into a run (Shift) and stepping sideways is Ctrl+Shift+A, and
  // with Alt as a key the arrows that turn your head are the browser's Back and Forward.
  else if ((e0.ctrlKey || e0.altKey || e0.metaKey) && game.mode === "play" && !game.front.open) {
    const bound = Object.values(game.opts.keys ?? DEFAULT_OF);
    const mine = (e0.ctrlKey && bound.some((c) => c.startsWith("Control"))) || (e0.altKey && bound.some((c) => c.startsWith("Alt")));
    if (bound.includes(e0.code) ? mine || !e0.shiftKey : mine && FIXED_KEYS.includes(e0.code)) e0.preventDefault();
  }
  if (!e0.repeat) { if (game.front.open) menuDown.add(e0.code); else menuDown.delete(e0.code); }
  else if (game.front.open !== menuDown.has(e0.code)) return;      // a held key belongs to where it was pressed: its repeats are not the menu's if that was the night, nor the night's if that was a menu
  if (game.front.takeKey?.(e0.code, e0.repeat)) { keys.clear(); latched.clear(); downAs.clear(); return; }      // the keys page was waiting for this one
  // (what a key is, is settled when it goes down: a repeat is the same key, whatever has opened or shut since)
  const code = e0.repeat && downAs.has(e0.code) ? downAs.get(e0.code) : asBound(e0.code), e = code === e0.code ? e0 : { code, repeat: e0.repeat };
  if (!e0.repeat) downAs.set(e0.code, code);
  holdKey(e);
  if (e.repeat && !e.code.startsWith("Arrow")) return;      // a held key is held (keys), not pressed again: E must not flush for you
  // the browser took the mouse back (Esc, a menu) and would not give it straight away: any key you then press asks again
  if (everLocked && e.code !== "Escape" && game.wantsMouse && game.canLook && document.pointerLockElement !== canvas) lock();
  if (game.onKey(e.code)) return;
  if (code !== e0.code || e0.ctrlKey || e0.altKey || e0.metaKey) return;      // a key that has been given to an action is not also one of the switches below (R for run must not turn the lights on)
  if (e0.code === "KeyR") setRaw(!(showRaw || rawWanted));      // (asked for and still loading: R again takes the asking back)
  // The rest are free roam's own switches. In a night they changed the picture for that night and every one after it
  // without a word: F (next to E) took the monitors' flicker and what he does to them away, the brackets the exposure.
  if (game.mode !== "free") return;
  if (e0.code === "KeyF") flickerOn = !flickerOn;
  if (e0.code === "KeyB") brain.mode = { post: "patrol", patrol: "hunt", hunt: "post" }[brain.mode];
  if (e0.code === "KeyN") setWatcher({ watch: "follow", follow: "peek", peek: "leave", leave: "watch" }[watcher.mode]);
  if (e0.code === "KeyG") setCrawler({ still: "wander", wander: "come", come: "still" }[crawler.mode]);
  if (e0.code === "BracketLeft" || e0.code === "BracketRight") {
    exposure = THREE.MathUtils.clamp(exposure * (e0.code === "BracketRight" ? 1.12 : 1 / 1.12), 0.4, 3);
    film.setExposure(exposure);
  }
});
addEventListener("keyup", (e0) => {
  // Alt given to an action (it can be): letting go of Alt by itself is what puts a browser's own menu under the
  // keyboard on Windows, and the next key would go to it instead of the night.
  if ((e0.code === "AltLeft" || e0.code === "AltRight") && game.mode === "play" && !game.front.open && Object.values(game.opts.keys ?? DEFAULT_OF).includes(e0.code)) e0.preventDefault();
  const e = { code: downAs.get(e0.code) ?? asBound(e0.code) }; downAs.delete(e0.code); menuDown.delete(e0.code);
  if (latched.has(e.code) && keys.has(e.code) && game.opts[LATCH[e.code]] === "toggle") return;      // toggled on: it stays down
  latched.delete(e.code); keys.delete(e.code);
});

// start in the doorway, looking into the room
camera.position.copy(fromRoom(1.75, 5.3));
camera.lookAt(fromRoom(-0.6, 6.3, 1.05));

const velocity = new THREE.Vector3();
const runLatch = { moved: false, still: 0 };
function walk(dt) {
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  fwd.y = 0;
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, camera.up);
  const wish = new THREE.Vector3();
  if (keys.has("KeyW")) wish.add(fwd);
  if (keys.has("KeyS")) wish.sub(fwd);
  if (keys.has("KeyD")) wish.add(right);
  if (keys.has("KeyA")) wish.sub(right);
  // a controller's left stick (src/game/pad.js): the way it points. How hard it is pushed has already become sneak / walk / run (its keys)
  const stick = iface?.pad.state.move;
  if (stick && stick.m > 0) wish.addScaledVector(fwd, -stick.y).addScaledVector(right, stick.x);
  // run, toggled on, lets go once you have run and then stopped
  if (latched.size) {
    const going = wish.lengthSq() > 0;
    runLatch.moved ||= going; runLatch.still = going ? 0 : runLatch.still + dt;
    if (runLatch.moved && runLatch.still > 0.3) { for (const c of [...latched]) if (LATCH[c] === "run") { latched.delete(c); keys.delete(c); } runLatch.moved = false; }
  } else { runLatch.moved = false; runLatch.still = 0; }
  const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? TUNE.runSpeed : game.sneaking ? TUNE.sneakSpeed : TUNE.walkSpeed;   // slow. you do not want to hurry in here
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
  velocity.lerp(wish, 1 - Math.exp(-dt * (wish.lengthSq() > 0 ? TUNE.walkAccel : TUNE.walkStop)));     // you stop more sharply than you set off
  camera.position.addScaledVector(velocity, dt);
  game.collide?.(camera.position, velocity, dt);      // Bill has a body (src/game.js): it moves you out of him; the floor still has the last word
  clampToFloor(camera.position);
  camera.position.y = EYE;      // the bob, the sway and the shake are the body's (src/game/body.js), put on when a frame is drawn
}

// --- Bill -------------------------------------------------------------------
// He lives in the corridor. In the game (src/game.js) he is out of the world until you make too much
// noise, then he hunts you until your room saves you. In free roam he has three moods (B cycles
// them): standing at his post, walking his beat, and coming for you.
const HALL_U = 4.62, HALL_FLOOR = -0.07;             // corridor centre line, room frame
let bill = null;
const brain = { mode: "post", dir: -1, beat: [7.73, 22.63] };
const billPost = () => { bill.anim.teleport(fromRoom(HALL_U, 13.33, HALL_FLOOR), ANG + Math.PI); bill.setVisible(true); };   // by the lobby, facing your door
const billLoaded = Bill.load(scene, LOOK).then((b) => {
  bill = b;
  b.setRaw(showRaw);
  if (game.active) b.setVisible(false); else billPost();
  LOADS[3].done = true;
}).catch((e) => { LOADS[3].failed = true; console.warn("bill:", e); });
LOADS[3].promise = billLoaded;
function driveBill(dt, t) {
  const a = bill.anim, p = a.root.pos, P = a.P;
  const v = p.dot(V);
  const dx = camera.position.x - p.x, dz = camera.position.z - p.z, dist = Math.hypot(dx, dz);
  let yaw = a.want.yaw, speed = 0, ready = 0;
  if (game.active) {
    const o = game.orderBill(bill, dt);
    if (!o) {
      // not in the world: no body, no blade light, no footsteps
      bill.bladeGain = 0;
      for (const w of WORLD) bill.applyBlade(w.shading.uniforms);
      return;
    }
    ({ yaw, speed, ready } = o); a.want.turn = o.turn ?? 0; a.want.track = o.track ?? 0; a.want.hug = !!o.hug;
  } else if (brain.mode === "patrol") {
    a.want.look = dist < 11 ? camera.position : null;
    if (v > brain.beat[1]) brain.dir = -1;
    if (v < brain.beat[0]) brain.dir = 1;
    yaw = brain.dir > 0 ? ANG : ANG + Math.PI; speed = P.walkSpeed;
  } else if (brain.mode === "hunt") {
    a.want.look = dist < 11 ? camera.position : null;
    ready = dist < 4.5 ? 1 : 0;                        // close enough to use it: the sword comes up
    // down the middle of the corridor until he is level with you, then straight at you
    const pv = camera.position.dot(V), along = pv - v;
    const aim = Math.abs(along) > 1.2 ? fromRoom(HALL_U, pv, 0) : camera.position;
    yaw = Math.atan2(aim.x - p.x, aim.z - p.z); speed = dist > 1.3 ? P.walkSpeed : 0;
    // free roam: he cuts at you when you are in reach (nothing happens to you here; it is for looking at)
    for (const e of bill.events) if (e.type === "swingEnd") brain.rest = t + 0.6;
    const off = Math.atan2(Math.sin(yaw - a.root.yaw), Math.cos(yaw - a.root.yaw));
    if (!a.swinging && dist < TUNE.billSwingRange && Math.abs(off) < TUNE.billSwingCone && t > (brain.rest ?? 0)) bill.swing(camera.position);
    if (a.swinging) { yaw = a.root.yaw; speed = 0; ready = 1; }
  } else a.want.look = dist < 11 ? camera.position : null;
  // he turns on the spot before he sets off: a corridor is too narrow for him to swing round in
  const off = Math.abs(Math.atan2(Math.sin(yaw - a.root.yaw), Math.cos(yaw - a.root.yaw)));
  a.want.yaw = yaw; a.want.speed = off > 0.45 ? 0 : speed;
  a.want.ready = ready;
  bill.update(dt, camera.position, t);
  for (const w of WORLD) bill.applyBlade(w.shading.uniforms);
  // you feel him walk (in the game the rules pass this on, with the sound of it)
  if (!game.active) for (const e of bill.events) if (e.type === "footfall") game.body.thump(dist, e.strength);
}

// --- Anderson ---------------------------------------------------------------
// In the game (src/game.js) he stands between you and the restroom, follows you back to your room and
// leans round your door. In free roam he waits at the dead end of the corridor, past your door, and
// watches, and N cycles what he does (a demo, like Bill's B): watching; keeping pace with you along the corridor at a distance;
// coming to your door and leaning round it; leaving. The rule that matters (hold his eye for
// three seconds at the door) is game logic for later: anderson.eyeContact() is there for it.
const AND_U = 4.45, AND_POST = -0.47;                  // his line down the corridor, and where he waits (room frame)
const DOOR = { u: 3.69, v: [4.85, 5.65] };            // your doorway: the corridor face of the wall, and its two jambs
let anderson = null;
// The splats are re-sorted only when you, or one of them, has actually moved (src/pace.js): sorting 4.5
// million of them back to back was a 50-70 ms stall three times a second, even standing still.
const _paceTip = new THREE.Vector3(), _paceGrip = new THREE.Vector3(), _paceEyes = new THREE.Vector3(), _paceHead = new THREE.Vector3();
window.__pace = steadySort(spark, () => {
  try {
    const b = bill && !bill.hidden ? bill : null, a = anderson && !anderson.hidden ? anderson : null, e = ethan && !ethan.hidden && ethan.seen ? ethan : null;
    return [camera.position, b ? b.anim.root.pos : null, b ? (b.bladeWorld(_paceGrip, _paceTip), _paceTip) : null, a ? a.anim.root.pos : null, a ? a.eyeWorld(_paceEyes) : null,
      e ? e.anim.root.pos : null, e ? e.headWorld(_paceHead) : null,
      door.part?.shown && door.moving ? door.edge : null,       // (the door's free edge, while it swings)
      lift.shown && lift.moving ? lift.parts[0]?.mesh.position : null, lift.shown && lift.moving ? lift.parts[1]?.mesh.position : null];      // (the lift's leaves, while they slide)
  } catch { return [camera.position]; }
});
const watcher = { mode: "watch" };
const andersonPost = () => { anderson.anim.teleport(fromRoom(AND_U, AND_POST, HALL_FLOOR), ANG); anderson.setVisible(true); watcher.mode = "watch"; };   // facing up the corridor, toward your door
const andersonLoaded = Anderson.load(scene, LOOK).then((a) => {
  anderson = a;
  a.setRaw(showRaw);
  if (game.active) a.setVisible(false); else andersonPost();
  LOADS[2].done = true;
}).catch((e) => { LOADS[2].failed = true; console.warn("anderson:", e); });
LOADS[2].promise = andersonLoaded;
function setWatcher(mode) {
  watcher.mode = mode;
  if (!anderson) return;
  // he comes from the dead end, so he hides behind the jamb on that side and leans toward the lobby
  if (mode === "peek") anderson.peek({ jamb: fromRoom(DOOR.u, DOOR.v[0], HALL_FLOOR), into: U.clone().negate(), open: V.clone() });
  if (mode === "leave") anderson.leave({ yaw: ANG + Math.PI });
}
function driveAnderson(dt, t) {
  const a = anderson.anim, v = a.root.pos.dot(V);
  if (game.active) {
    // the game gives the orders; when he is not in the world he still gets a zero-time update so his eyes go out
    const here = game.orderAnderson(anderson, dt);
    anderson.update(here ? dt : 0, camera.position, t);
    if (bill) bill.applyBlade(anderson.uniforms);
    return;
  }
  a.want.look = camera.position;
  if (watcher.mode === "watch") a.want.speed = 0;
  else if (watcher.mode === "follow") {
    const along = THREE.MathUtils.clamp(camera.position.dot(V), -1.5, 30) - v, go = Math.abs(along) > 3.2;
    a.want.speed = go ? a.P.walkSpeed : 0;
    if (go) a.want.yaw = along > 0 ? ANG : ANG + Math.PI;
  } else if (watcher.mode === "leave" && a.peeking === "none" && v < AND_POST + 0.2) { a.want.speed = 0; watcher.mode = "watch"; }
  anderson.update(dt, camera.position, t);
  if (bill) bill.applyBlade(anderson.uniforms);       // Bill's sword lights him too
}

// --- Ethan ------------------------------------------------------------------
// He is on the floor of the lift lobby, on eight limbs (four of them copies of his own: tools/creature_rig_ethan.py),
// and he does not leave it. In the game (src/game.js) he lies still in its far corner until he hears you. In free
// roam G cycles what he does: lying still; crawling about his floor; coming for you (he rears, hisses and springs,
// and nothing happens to you: it is for looking at).
let ethan = null;
const crawler = { mode: "still", at: 0, rest: 0 };
const ETH = PLACES.ethan, ETH_WALK = [[7.1, 17.3], [8.6, 17.2], [8.7, 19.3], [7.0, 19.2], [7.9, 18.3]];
const ethanPost = () => {
  const at = fromRoom(ETH.nest[0], ETH.nest[1], HALL_FLOOR), to = fromRoom(ETH.mouth[0], ETH.mouth[1], HALL_FLOOR);
  ethan.anim.teleport(at, Math.atan2(to.x - at.x, to.z - at.z)); ethan.setVisible(true); crawler.mode = "still";
  Object.assign(ethan.anim.want, { speed: 0, rear: 0, steady: false, face: true, look: null });      // (as a night may have left them: going back to his corner he does not scuttle)
};
const ethanLoaded = Ethan.load(scene, LOOK).then((e) => {
  ethan = e;
  e.setRaw(showRaw);
  if (game.active) e.setVisible(false); else ethanPost();
  LOADS[4].done = true;
}).catch((e) => { LOADS[4].failed = true; console.warn("ethan:", e); });
LOADS[4].promise = ethanLoaded;
function setCrawler(mode) { crawler.mode = mode; if (ethan && mode === "come") ethan.hiss(); }
function driveEthan(dt, t) {
  const a = ethan.anim, W = a.want;
  // He is drawn when the inside of the lobby is (cull(), below): from further along the corridor than that its far
  // slabs are not in the scene, and he would be a body crawling about in the black where a wall should be.
  ethan.setSeen(showRaw || !CULL.on || lift.shown);
  if (game.active) {
    const here = game.orderEthan(ethan, dt);
    if (here) { ethan.update(dt, camera.position, t); if (bill) bill.applyBlade(ethan.uniforms); }
    return;
  }
  const p = a.root.pos, eu = p.dot(U), ev = p.dot(V), dist = Math.hypot(camera.position.x - p.x, camera.position.z - p.z);
  const go = (u, v, speed, stop) => {
    const du = THREE.MathUtils.clamp(u, ETH.inU, ETH.u[1]) - eu, dv = THREE.MathUtils.clamp(v, ETH.v[0], ETH.v[1]) - ev, d = Math.hypot(du, dv);
    if (d > stop) { W.yaw = Math.atan2(U.x * du + V.x * dv, U.z * du + V.z * dv); W.speed = speed; } else W.speed = 0;
    return d;
  };
  W.look = dist < 7 ? camera.position : null; W.rear = 0; W.face = crawler.mode !== "still";
  if (crawler.mode === "still") W.speed = 0;
  else if (crawler.mode === "wander") { if (go(ETH_WALK[crawler.at][0], ETH_WALK[crawler.at][1], 0.7, 0.2) <= 0.2) crawler.at = (crawler.at + 1) % ETH_WALK.length; }
  else if (!a.lunging) {
    const near = go(camera.position.dot(U), camera.position.dot(V), TUNE.ethSpeed, 0.9) <= 0.9;
    W.rear = dist < 2.4 && dist > 1.5 ? 1 : 0;
    const cu = camera.position.dot(U), cv = camera.position.dot(V), onHisFloor = cu > ETH.inU && cu < ETH.u[1] + 0.4 && cv > ETH.v[0] - 0.4 && cv < ETH.v[1] + 0.4;
    if (near && onHisFloor && dist < 2.1 && t > crawler.rest) { ethan.lunge(camera.position); crawler.rest = t + 3; }      // (only at someone on his own floor: a spring moves the middle of him itself)
  }
  ethan.update(dt, camera.position, t);
  if (bill) bill.applyBlade(ethan.uniforms);
}

// --- hud --------------------------------------------------------------------
const hud = document.createElement("div");
hud.id = "hud";
const FREE_LEGEND = "<b>click / drag</b> look &nbsp; <b>wasd</b> move &nbsp; <b>r</b> lights on / night &nbsp; <b>f</b> flicker &nbsp; <b>b</b> bill &nbsp; <b>n</b> anderson &nbsp; <b>g</b> ethan &nbsp; <b>[ ]</b> exposure";
document.body.appendChild(hud);
let flickerOn = true;

// --- the game ----------------------------------------------------------------
// src/game.js holds the rules. ?free in the address (or "free roam" on the title) gives the viewer
// as it was: walk anywhere, B and N drive the creatures by hand.
let iface = null, theGame = null;      // (the front end is drawn while the game is still being made: what it asks for must already have a name)
const game = createGame({
  door, lift,
  camera, U, V, ANG, EYE, HALL_FLOOR, fromRoom, keys, hud, velocity, film, scene, LOOK,
  lock, setSens: (k) => { sensitivity = k; }, canvas,
  // a night is starting: a sneak or a run left toggled on by the last one (you died crouched) is not on in this one
  // (...nor is a key that was pressed on the menu that started it and is still down)
  unlatch: () => { for (const c of latched) keys.delete(c); latched.clear(); for (const c of menuDown) keys.delete(downAs.get(c) ?? c); },
  // what the title screen says it is waiting for
  loads: LOADS, loadState: () => LOADS,
  // what the front end asks of the things out here (src/game/interface.js; it is made just below, so these wait for it)
  device: () => iface?.device ?? "keys", padKind: () => iface?.padKind ?? "xbox", fullscreen: () => iface?.fullscreen(),
  onOption: (name) => iface?.apply(name), records: () => theGame?.records ?? null,
  tree: TREE ? new THREE.Vector3(...TREE.center) : null,
  free: new URLSearchParams(location.search).has("free"),
  freeLegend: FREE_LEGEND,
  setRaw, isRaw: () => showRaw, preloadRaw: loadRaw, litHere: () => rawHere,
  ready: Promise.all([...WORLD.map((w) => w.ready), billLoaded, andersonLoaded, ethanLoaded]),
  bill: () => bill, anderson: () => anderson, ethan: () => ethan,
  placeFree() { brain.mode = "post"; if (bill) billPost(); if (anderson) andersonPost(); if (ethan) ethanPost(); },
});
theGame = game;
// --- everything between the player and the game that is not a menu: the controller, captions, which buttons the
// prompts name, the options that act out here, the mouse when the browser will not give it (src/game/interface.js)
iface = createInterface({
  game, camera, keys, film, canvas, turn: turnHead, lockInfo: () => lockInfo, gone: () => pictureLost,
  setBright: (v) => { picture.bright = v > 0 ? v : 1; },
  setCalm: (on) => { picture.calm = !!on; film.setMotion?.(on ? 0 : 1); },
});
window.__iface = iface; window.__loads = LOADS; window.__lockInfo = lockInfo; window.__picture = picture;      // (for src/game/uitest.js)

// --- frame ------------------------------------------------------------------
// the dust in the monitors' light (src/air.js): a box of air in front of the desk
const air = createAir(scene, LOOK, { origin: fromRoom(0.15, 6.05, 1.25), yaw: ANG });
// the restroom, from inside (src/game/stall.js): drawn instead of the world while you are in there
const stall = createStall({ eye: EYE });
window.__stall = stall;
const _doorMid = new THREE.Vector3(), _in = new THREE.Vector3();
window.__air = air;
const clock = new THREE.Clock();
let freeCam = false;   // set by the debug hook below; disables walking
let now = 0;           // seconds of world time (advanced by tick, so tests can step it by hand)
let held = false;      // set by the debug hook below (window.__hold): the world stands still while a moment of it is looked at
// one step of everything that is not drawing: the player, the rules, the creatures
let lastMode = "";
function tick(dt) {
  if (game.paused || held) return;       // Esc: the night holds its breath
  const mode = game.mode;
  if (mode !== lastMode) {
    // out of free roam: its switches go back to how a night expects them
    if (lastMode === "free") { flickerOn = true; exposure = LOOK.exposure; }
    lastMode = mode;
  }
  now += dt;
  game.before(dt);
  if (game.canWalk && !freeCam) walk(dt);
  game.update(dt);
  if (bill) driveBill(dt, now);
  if (anderson) driveAnderson(dt, now);
  if (ethan) driveEthan(dt, now);
}
// What is in the scene tonight (src/cull.js). The corridor's slabs: those within `near` metres along it of where
// you stand (once shown, kept until `far`, so nothing flickers at an edge); from well inside your room, only those
// the doorway could show. Your room: until the doorway is `room` metres off down the hall. With the lights on (R)
// none of this applies: that view is the capture, whole.
// The lift lobby's inside is its own piece: from the corridor its mouth only shows it once you are nearly level
// with it (`lobby`: metres along the corridor either side of the mouth), or standing in it.
// (Measured, with the corridor's eye-adapted exposure: drawn with and without the piece from along both walls, its first
// faint pixels show 2.6 m short of the mouth on the near side and 2.8 m on the far side, and with the picture turned
// up as far as the options go, 3.3 m. 2.5 let them pop in. The corridor's own slabs were measured the same way: past
// 14 m nothing of them reaches the screen at any brightness the options allow.)
const CULL = { on: true, near: 14, far: 17, inside: [5, 7], room: [6, 8], lobby: [4.2, 5.6], front: [1.6, 2.4], shown: 0 };
function cull() {
  const p = camera.position, pu = p.dot(U), pv = p.dot(V), doorV = (DOOR.v[0] + DOOR.v[1]) / 2;
  const [room, hall] = WORLD, inside = pu < 3.0, lim = inside ? CULL.inside : [CULL.near, CULL.far], at = inside ? doorV : pv;
  let n = 0;
  for (const s of hall.parts ?? []) {
    if (s.lift) continue;                                   // (the lift's leaves: with the lobby, below)
    let d = at < s.lo ? s.lo - at : at > s.hi ? at - s.hi : 0;
    if (s.lobby) { d = inside ? Infinity : pu > LOBBY.u - 0.9 ? 0 : pv < LOBBY.mouth[0] ? LOBBY.mouth[0] - pv : pv > LOBBY.mouth[1] ? pv - LOBBY.mouth[1] : 0; s.shown = !CULL.on || d < CULL.lobby[s.shown ? 1 : 0]; }
    else s.shown = !CULL.on || d < lim[s.shown ? 1 : 0];
    s.mesh.visible = s.shown && !showRaw;
    if (s.mesh.visible) n += s.count;
  }
  if (!hall.parts) hall.mesh.visible = !showRaw;
  lift.shown = !!(hall.lobbyPart ??= hall.parts?.find((s) => s.lobby))?.shown;
  for (const s of lift.parts) { s.shown = lift.shown; s.mesh.visible = s.shown && !showRaw; if (s.mesh.visible) n += s.count; }
  // Your room. Its entry passage: until the doorway is `room` metres off down the hall. The room proper: while you
  // are in it or in the doorway, or standing in the corridor right in front of the door (`front`: metres to either
  // side along the corridor), which is the only place the passage lets you see into it from.
  const home = pu < DOOR.u + 0.4, dDoor = Math.hypot(pu - DOOR.u, pv - doorV);
  room.shown = !CULL.on || home || dDoor < CULL.room[room.shown ? 1 : 0];
  for (const s of room.parts ?? []) {
    s.shown = s.passage ? room.shown : !CULL.on || home || (pu < DOOR.u + 2 && Math.abs(pv - doorV) < CULL.front[s.shown ? 1 : 0]);
    s.mesh.visible = s.shown && !showRaw;
    if (s.mesh.visible) n += s.count;
  }
  if (!room.parts) { room.mesh.visible = room.shown && !showRaw; if (room.mesh.visible) n += room.mesh.packedSplats?.numSplats ?? 0; }
  CULL.shown = n;
}
// How the frames actually arrive while someone plays: a count of frame intervals by length (ms, upper edges in `edges`,
// the last bin is everything longer), kept apart for frames in which you moved and frames in which you stood, and the
// worst of them in a night with where you were. It costs nothing to keep and it is the only honest answer to "does it
// stutter when I walk": read window.__perf after a few minutes of play.
const PERF = { edges: [5, 7, 9, 12, 17, 25, 34, 50, 75, 100, 150], moving: new Array(12).fill(0), still: new Array(12).fill(0), worst: [], last: 0, at: new THREE.Vector3() };
function perfMark() {
  const t = performance.now(), ms = t - PERF.last; PERF.last = t;
  const moved = PERF.at.distanceToSquared(camera.position) > 4e-6; PERF.at.copy(camera.position);
  if (!(ms > 0 && ms < 1000) || document.hidden) return;
  let b = 0; while (b < PERF.edges.length && ms > PERF.edges[b]) b++;
  (moved ? PERF.moving : PERF.still)[b]++;
  if (ms > 25 && game.mode === "play") { PERF.worst.push([Math.round(ms), moved ? 1 : 0, +camera.position.dot(U).toFixed(1), +camera.position.dot(V).toFixed(1)]); if (PERF.worst.length > 80) PERF.worst.shift(); }
}
window.__perf = PERF;
function frame() {
  perfMark();
  const dt = Math.min(clock.getDelta(), 0.05);
  tick(dt);
  const worn = prepare(now, dt);
  present(now, worn);
}
// Everything a frame does to the picture that is not the rules: the lights, the splats' shading, the pieces that move on
// their own. Split from frame() so that the trailer (trailer/shoot.js) can pose the world itself, sort it, and draw it.
function prepare(t, dt) {
  let [f1, f2] = flickerOn ? monitorFlicker(t, picture.calm) : [1, 1];
  // when he is near, the screens know: they stutter, worse the closer he is
  const dread = flickerOn ? game.dread : 0;
  if (dread > 0.01 && !picture.calm) {
    const k = TUNE.flickerDread * dread, slot = Math.floor(t * 17);
    f1 *= 1 - k * (hash1(slot) > 0.45 ? 0.35 + 0.65 * hash1(slot * 3.7 + 1) : 0.08);
    f2 *= 1 - k * (hash1(slot + 71.3) > 0.35 ? 0.4 + 0.6 * hash1(slot * 5.1 + 2) : 0.1);
  } else if (dread > 0.01) {
    // reduce motion: they still know, and still say so, but slowly: each sinks and comes back on its own time, once in
    // a second and a half or so, and never as far. (Measured over ten minutes with him as near as he gets: at most four
    // changes of a tenth of a screen's light in any one second, where the stutter above makes twenty-four.)
    const k = TUNE.flickerDread * dread * 0.55;
    f1 *= 1 - k * (0.5 + 0.5 * Math.sin(t * 3.9));
    f2 *= 1 - k * (0.5 + 0.5 * Math.sin(t * 4.7 + 2.1));
  }
  const lit = game.lights; f1 *= lit.m1; f2 *= lit.m2;      // the floor may take a light down for a moment of its own (src/game/director.js)
  game.hum = (f1 + f2) / 2;
  const tree = treeLights(flickerOn ? t : 0);
  const flick = { ultrawide: f1, second: f2, tree: tree.gain * lit.tree };
  air.update(t, LOOK.monitorGain[0] * f1, LOOK.monitorGain[1] * f2, !showRaw && film.air, camera.position);
  if (TREE) {
    const u = WORLD[1].shading.uniforms;
    u.treeFx.value.set(t, tree.chase, TREE.radius * 1.3);
    u.treeCast.value.set(...tree.cast).multiplyScalar(lit.tree);
  }
  cull();
  const still = game.paused || held;      // (Esc: nothing in the place moves on, not the door's swing nor the lift's doors)
  door.update(still ? 0 : dt);
  lift.update(still ? 0 : dt);
  for (const w of WORLD) {
    const [b, g] = w.gains(flick);          // gain for the B layer, gain for the G layer
    w.shading.uniforms.monitors.value.set(b, g, LOOK.lightGamma);
    w.shading.uniforms.eye.value.copy(camera.position);
    if (w.parts) { for (const p of w.parts) if (p.mesh.visible) p.mesh.updateVersion(); }
    else if (w.mesh.visible) w.mesh.updateVersion();   // uniforms changed -> reshade the splats
  }

  // in the restroom: where along the door whoever is out there stands, as seen from inside (your right is the corridor's -v... worked out, not assumed)
  // (With the lights on (R) you are still in there: only the picture is the capture. It used to count as having left,
  // so R and R again sat you down a second time, eyes pulled back to the door.)
  const sv = game.active ? game.errands.stall : null;
  if (sv?.on) {
    if (bill && !bill.hidden) { _doorMid.copy(door.where()).addScaledVector(V, (LEAF.v[1] - LEAF.v[0]) / 2); _in.copy(U).negate().cross(camera.up); sv.feetX = _in.dot(bill.anim.root.pos) - _in.dot(_doorMid); } else sv.feetX = 0;
  }
  if (sv?.on && !stall.on) { euler.setFromQuaternion(camera.quaternion); euler.x = -0.4; euler.z = 0; camera.quaternion.setFromEuler(euler); }      // (you have turned to shut the door: your eyes are on the light under it)
  if (sv?.on && picture.calm) sv.flush = 0;      // reduce motion: the flush does not shake the room or flicker its light
  stall.update(still ? 0 : dt, sv, camera, t);
  if (sv) sv.tap = stall.on ? stall.tap : null;      // (where the dripping is: src/game/sound.js)
  // your body goes on for the picture and comes straight off again: the rules never see it
  const worn = game.wearsBody && !freeCam;
  if (worn) game.body.apply(camera);
  for (const w of WORLD) w.shading.uniforms.eye.value.copy(camera.position);
  return worn;
}
function present(t, worn = false) {
  film.setExposure(exposure * game.exposure);       // your eyes adjust (src/game.js)
  film.render(t, stall.on && !showRaw ? stall.scene : null);
  if (worn) game.body.restore(camera);
}
const hash1 = (x) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };
renderer.setAnimationLoop(frame);

function resize() {
  if (!innerWidth || !innerHeight) return;           // a hidden pane has no size: keep the last one
  renderer.setSize(innerWidth, innerHeight);
  film.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (game.paused || game.front.open) { try { frame(); } catch { /* the next frame will do */ } }      // (under a menu nothing else would redraw it at once)
}
addEventListener("resize", resize);
document.addEventListener("fullscreenchange", () => setTimeout(resize, 60));      // (some browsers size the page a moment after they say they have)
// Leaving by accident. With Ctrl as a sneak key, walking forward is Ctrl+W, and the browser shuts the tab: a page cannot
// take that key. Two things can be done and both are:
//   fullscreen     the browsers that have a keyboard lock give the page W, T, N and Q with Ctrl held. Nothing else is
//                  locked: Esc still leaves fullscreen at a touch, and Tab is left alone on purpose (locked, Alt+Tab
//                  would raise your phone instead of leaving the window; Ctrl+Tab only pauses the night)
//   anywhere       a night that is being played is not thrown away without the browser asking first. Only a real night
//                  (not a test's), only while it is running, and only in a built game: on the dev servers the page is
//                  reloaded all day and must not ask.
document.addEventListener("fullscreenchange", () => {
  try { if (document.fullscreenElement) navigator.keyboard?.lock?.(["KeyW", "KeyT", "KeyN", "KeyQ"])?.catch?.(() => {}); else navigator.keyboard?.unlock?.(); } catch { /* a browser without it */ }
});
const leaving = (e) => { if (!pictureLost && game.mode === "play" && game.G.real && !game.paused) { e.preventDefault(); e.returnValue = ""; return ""; } };
if (import.meta.env.PROD) addEventListener("beforeunload", leaving);
window.__leaving = leaving;      // (for src/game/uitest.js)
// the graphics driver took the picture away (a sleep, a driver restart): say so, instead of a frozen frame
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault(); pictureLost = true;
  // The night stops with the picture. It used to go on under the card, unseen: he could still reach you there, and it
  // went into the records.
  renderer.setAnimationLoop(null);
  try { game.sound.shut(); } catch { /* there was no sound yet */ }      // (not silence(): that one comes back by itself)
  try { document.exitPointerLock?.(); } catch { /* it was not held */ }      // (the card's "try again" is a link: it needs a pointer)
  fail("the picture is gone", "the graphics were taken away", ["the machine slept, or its driver restarted. nothing of the night can be kept.", "it has to start again."]);
});

// ?at=restroom (or lobby, far, hall): a night started part-way, standing at that place, with Anderson out of the world, for
// looking at one thing without having to play to it. Bill still comes if you call him (the flush does). Nothing of such a
// night is recorded, and the first click or key starts the sound.
const AT_PLACES = {
  restroom: { step: "pee", have: { knowTrash: true, trashDone: true }, stand: [4.9, 33.3], look: "door" },
  lobby: { step: "tp", have: { knowTrash: true, trashDone: true }, stand: [4.62, 17.6], look: "roll" },
  far: { step: "go", have: {}, stand: [4.62, 30.5], look: "door" },
  hall: { step: "go", have: {}, stand: [4.62, 6.5], look: "door" },
};
const AT = AT_PLACES[new URLSearchParams(location.search).get("at")];
if (AT) Promise.all([...WORLD.map((w) => w.ready), billLoaded, andersonLoaded, ethanLoaded]).then(() => setTimeout(() => {
  try {
    game.scripted = true; game.front.show?.("title"); game.startPlay();
    game.errands.skipTo(AT.step, AT.have);
    try { game.voice.clear(); for (const id of ["wake", "pee", "hall"]) game.voice.said[id] = true; } catch { /* the lines of waking up are said: no harm */ }
    game.G.and.state = "away"; game.G.and.back = 1e9; anderson?.setVisible(false);
    camera.position.copy(fromRoom(AT.stand[0], AT.stand[1], EYE)); velocity.set(0, 0, 0);
    const to = game.errands.at[AT.look]; camera.lookAt(to.x, EYE, to.z);
    const wake = () => { try { game.sound.start(); } catch { /* it will start with the next night */ } removeEventListener("pointerdown", wake, true); removeEventListener("keydown", wake, true); };
    addEventListener("pointerdown", wake, true); addEventListener("keydown", wake, true);
  } catch (e) { console.warn("?at:", e); }
}, 400));

// ?test (dev servers only): every check there is, run in the page, with what happened shown on it (src/game/alltests.js)
if (import.meta.env.DEV && new URLSearchParams(location.search).has("test")) {
  Promise.all([...WORLD.map((w) => w.ready), billLoaded, andersonLoaded, ethanLoaded]).then(() => setTimeout(async () => {
    try { const q = new URLSearchParams(location.search); (await import("./game/alltests.js")).runAll({ soak: +q.get("soak") || undefined }); } catch (e) { console.warn("?test:", e); }
  }, 600));
}

// debug hooks: place the camera from the console / automation
Object.assign(window, {
  __cam(pos, look, fov) {
    freeCam = true;
    camera.position.set(...pos);
    camera.lookAt(...look);
    if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  },
  __room: (u, v, y) => fromRoom(u, v, y).toArray(),
  __setRaw: setRaw,
  __look: LOOK, __world: WORLD, __camera: camera,
  __bill: () => bill, __brain: brain,
  __anderson: () => anderson, __watcher: (m) => (m ? setWatcher(m) : watcher.mode),
  __ethan: () => ethan, __crawler: (m) => (m ? setCrawler(m) : crawler.mode),
  __flicker: (on) => { flickerOn = on; },
  __switches: () => ({ flicker: flickerOn, exposure, base: LOOK.exposure }),      // free roam's picture switches, as they stand (src/game/uitest.js)
  // the game: its state, and a way to advance it without drawing (see src/game/selftest.js)
  __game: game, __tick: tick, __keys: keys, __velocity: velocity, __uv: (p = camera.position) => [p.dot(U), p.dot(V)],
  __free: (on) => { freeCam = on; },
  __hold: (on) => { held = !!on; },      // nothing moves while it is on (the picture is still drawn): for looking at one frame of them
  // ms per frame with the GPU forced to finish (rAF is throttled when the tab is hidden)
  __bench(n = 30) {
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      camera.rotateY(0.01);
      frame();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    return (performance.now() - t0) / n;
  },
});
Promise.all(WORLD.map((w) => w.ready)).then(() => { window.__ready = true; });
// The trailer's way in (trailer/shoot.js, dev servers only): the frame taken apart, and everything it touches. Nothing here
// runs unless the trailer asks.
if (import.meta.env.DEV) window.__shoot = {
  renderer, spark, film, scene, camera, canvas, WORLD, LOOK, fromRoom, U, V, ANG, EYE, HALL_FLOOR, door, lift, game, TREE,
  get bill() { return bill; }, get anderson() { return anderson; }, get ethan() { return ethan; },
  ready: () => Promise.all([...WORLD.map((w) => w.ready), billLoaded, andersonLoaded, ethanLoaded]),
  prepare: (t, dt) => prepare(t, dt), present: (t) => present(t, false), cull: () => cull(),
  stopLoop() { renderer.setAnimationLoop(null); }, startLoop() { clock.getDelta(); renderer.setAnimationLoop(frame); },
  setRaw, freeCam: (on) => { freeCam = !!on; }, flicker: (on) => { flickerOn = !!on; }, setExposure: (e) => { exposure = e; },
  get exposure() { return exposure; },
  // Bill's blade lights the walls and the other two
  blades() { if (!bill) return; for (const w of WORLD) bill.applyBlade(w.shading.uniforms); if (anderson) bill.applyBlade(anderson.uniforms); if (ethan) bill.applyBlade(ethan.uniforms); },
};
window.__cull = CULL; window.__door = door; window.__lift = lift; window.__LIFT = LIFT;
