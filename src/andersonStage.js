// A stage for Anderson on his own: /anderson.html
//   drag = orbit, wheel = zoom
//   1 = watch (stand), W = scurry / stop, A / D = turn while scurrying, P = go and lean round the doorway, K = leave
//   C = camera inside the room, facing the doorway / orbit camera
//   L = look at the camera, R = lights on / night, S = skeleton, Space = pause, [ ] = cadence
// A wall with a doorway stands at z = 2 so the lean has something to come round (you are in the "room", +z of it).
// Automation: window.__stage (bottom of this file).
import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";
import { LOOK } from "./look.js";
import { createFilm } from "./film.js";
import { Anderson } from "./creatures/andersonCreature.js";

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 80);
scene.add(new SparkRenderer({ renderer }));
const film = createFilm(renderer, scene, camera, LOOK);
film.setExposure(1);

const grid = new THREE.GridHelper(12, 24, 0x555555, 0x2a2a2a);
scene.add(grid);
// the doorway: opening from x = -0.9 to x = 0, in a wall along x at z = 2..2.12
const DOOR = { jamb: new THREE.Vector3(0, 0, 2), into: new THREE.Vector3(0, 0, 1), open: new THREE.Vector3(-1, 0, 0) };
const wallMat = new THREE.MeshBasicMaterial({ color: 0x3a3632 });
const wall = new THREE.Group();
const slab = (x0, x1, y0, y1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.12), wallMat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 2.06); wall.add(m); };
slab(0, 2.2, 0, 2.3); slab(-2.6, -0.9, 0, 2.3); slab(-0.9, 0, 2.03, 2.3);
scene.add(wall);
const bones = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd040, depthTest: false }));
bones.renderOrder = 10; bones.visible = false; scene.add(bones);

const hud = document.getElementById("hud");
const state = { raw: true, walk: false, look: true, yaw: 0.5, pitch: 0.1, dist: 4.4, follow: true, time: 0, paused: false, heading: 0 };
const who = await Anderson.load(scene, LOOK);
who.setRaw(state.raw); film.setRaw(state.raw);

function placeCamera() {
  if (state.cam) { camera.position.fromArray(state.cam.pos); camera.lookAt(...state.cam.at); return; }   // a fixed camera (C = from inside the room)
  const c = who.anim.root.pos, h = 0.95 * who.anim.P.scale;
  const tx = state.follow ? c.x : 0, tz = state.follow ? c.z : 0;
  camera.position.set(tx + state.dist * Math.sin(state.yaw) * Math.cos(state.pitch), h + state.dist * Math.sin(state.pitch), tz + state.dist * Math.cos(state.yaw) * Math.cos(state.pitch));
  camera.lookAt(tx, h, tz);
  grid.position.set(Math.round(tx), 0, Math.round(tz));
}
function drawBones() {
  const a = who.anim, pts = [];
  for (const b of a.rig.bones) if (b.up) pts.push(a.toWorld(b.up.wp), a.toWorld(b.wp));
  bones.geometry.setFromPoints(pts);
}
function drive() {
  const a = who.anim;
  if (a.peeking === "none") {
    if (state.walk) { a.want.speed = a.P.walkSpeed; a.want.yaw = state.heading; }
    else if (state.wasWalk) a.want.speed = 0;
    state.wasWalk = state.walk;
  }
  a.want.look = state.look ? camera.position : null;
}
function step(dt) {
  if (state.paused) dt = 0;
  state.time += dt;
  drive();
  placeCamera();
  who.update(dt, camera.position, state.time);
  placeCamera();
  if (bones.visible) drawBones();
  film.render(state.time);
  const a = who.anim;
  hud.textContent = `${a.peeking !== "none" ? "doorway: " + a.peeking + " " + a.peekAmount.toFixed(2) : a.walking ? "scurry " + a.speed.toFixed(2) + " m/s, " + a.stepsPerMinute.toFixed(0) + " steps/min" : "watching"}  |  ${state.raw ? "lights on" : "night"}  |  1 watch  w scurry  a/d turn  p peek  k leave  c room cam  l look  r lights  s bones  [ ] cadence ${a.P.cadence}`;
}
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => step(Math.min(clock.getDelta(), 0.05)));

let drag = false;
addEventListener("mousedown", () => { drag = true; });
addEventListener("mouseup", () => { drag = false; });
addEventListener("mousemove", (e) => { if (!drag) return; state.yaw -= e.movementX * 0.006; state.pitch = THREE.MathUtils.clamp(state.pitch + e.movementY * 0.005, -0.2, 1.4); });
addEventListener("wheel", (e) => { state.dist = THREE.MathUtils.clamp(state.dist * (e.deltaY > 0 ? 1.1 : 0.9), 1, 20); });
const setRaw = (on) => { state.raw = on; who.setRaw(on); film.setRaw(on); grid.visible = on; wallMat.color.set(on ? 0x3a3632 : 0x070202); };   // at night the wall is only a darker dark
const act = {
  watch() { state.walk = false; who.anim.want.speed = 0; },
  scurry(on = !state.walk) { state.walk = on; if (on) state.heading = who.anim.root.yaw; },
  peek(teleport = false) { state.walk = false; who.peek({ ...DOOR, teleport }); },
  leave() { who.leave(); state.walk = false; },
};
addEventListener("keydown", (e) => {
  if (e.code === "Digit1") act.watch();
  if (e.code === "KeyW") act.scurry();
  if (e.code === "KeyA") state.heading += 0.5;
  if (e.code === "KeyD") state.heading -= 0.5;
  if (e.code === "KeyP") act.peek(e.shiftKey);
  if (e.code === "KeyK") act.leave();
  if (e.code === "KeyC") state.cam = state.cam ? null : { pos: [-0.55, 1.55, 5.2], at: [-0.3, 1.25, 2] };
  if (e.code === "KeyR") setRaw(!state.raw);
  if (e.code === "KeyL") state.look = !state.look;
  if (e.code === "KeyS") bones.visible = !bones.visible;
  if (e.code === "Space") state.paused = !state.paused;
  if (e.code === "BracketRight") who.anim.P.cadence += 10;
  if (e.code === "BracketLeft") who.anim.P.cadence = Math.max(60, who.anim.P.cadence - 10);
});
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight); film.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// automation: advance the animation by hand (the animation loop is throttled in a hidden pane)
window.__stage = {
  state, who, camera, setRaw, act, DOOR,
  // run `seconds` of animation at 60 Hz without drawing, then draw `settle` frames so the splat sort catches up
  async run(seconds = 0, settle = 12) {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) { drive(); placeCamera(); who.anim.update(1 / 60); state.time += 1 / 60; }
    const was = state.paused; state.paused = true;
    for (let i = 0; i < settle; i++) { step(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); await fetch("/src/look.js?" + i, { cache: "no-store" }).catch(() => {}); }
    state.paused = was;
    const a = who.anim;
    return { t: +state.time.toFixed(2), peek: a.peeking, amount: +a.peekAmount.toFixed(2), spm: +a.stepsPerMinute.toFixed(0), pos: a.root.pos.toArray().map((x) => +x.toFixed(2)), yaw: +(a.root.yaw * 180 / Math.PI).toFixed(0) };
  },
  view(yawDeg, pitchDeg = 6, dist = 4.4, follow = true) { state.yaw = yawDeg * Math.PI / 180; state.pitch = pitchDeg * Math.PI / 180; state.dist = dist; state.follow = follow; },
};
window.__ready = true;
