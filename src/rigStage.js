// A stage for looking at a rigged creature on its own: /rig.html
//   drag = orbit, wheel = zoom, W = walk / stop, G = guard, X = swing (a cut at someone 1.45 m in front of him), R = lights on / night, L = look at the camera, S = skeleton
// Automation: window.__stage (see the bottom of this file).
import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";
import { LOOK } from "./look.js";
import { createFilm } from "./film.js";
import { Bill } from "./creatures/creature.js";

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

// a floor to read the feet against (lights-on only; the night has no floor here)
const grid = new THREE.GridHelper(12, 24, 0x555555, 0x2a2a2a);
scene.add(grid);
const bones = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd040, depthTest: false }));
bones.renderOrder = 10; bones.visible = false; scene.add(bones);

const hud = document.getElementById("hud");
const state = { raw: true, walk: false, look: false, yaw: 0.6, pitch: 0.12, dist: 4.2, speed: null, follow: true, time: 0, paused: false };
const bill = await Bill.load(scene, LOOK);
state.speed = bill.anim.P.walkSpeed;
bill.setRaw(state.raw); film.setRaw(state.raw);

function placeCamera() {
  const c = bill.anim.root.pos, h = 1.0 * bill.anim.P.scale;
  const tx = state.follow ? c.x : 0, tz = state.follow ? c.z : 0;
  camera.position.set(tx + state.dist * Math.sin(state.yaw) * Math.cos(state.pitch), h + state.dist * Math.sin(state.pitch), tz + state.dist * Math.cos(state.yaw) * Math.cos(state.pitch));
  camera.lookAt(tx, h, tz);
  grid.position.set(Math.round(tx), 0, Math.round(tz));
}
function drawBones() {
  const a = bill.anim, pts = [];
  for (const b of a.rig.bones) if (b.up) { pts.push(a.toWorld(b.up.wp), a.toWorld(b.wp)); }
  pts.push(a.toWorld(a.sword.grip), a.toWorld(a.sword.tip));
  bones.geometry.setFromPoints(pts);
}
// a cut at someone standing 1.45 m in front of him
function swing(dist = 1.45) {
  const a = bill.anim;
  return a.swing(a.root.pos.clone().add(new THREE.Vector3(Math.sin(a.root.yaw), 0, Math.cos(a.root.yaw)).multiplyScalar(dist)).setY(1.5));
}
function step(dt) {
  if (state.paused) dt = 0;
  state.time += dt;
  const a = bill.anim;
  a.want.speed = state.walk ? state.speed : 0;
  a.want.look = state.look ? camera.position : null;
  a.want.ready = state.ready ? 1 : 0;
  placeCamera();
  bill.update(dt, camera.position, state.time);
  placeCamera();
  if (bones.visible) drawBones();
  film.render(state.time);
  hud.textContent = `${state.walk ? "walk " + state.speed.toFixed(2) + " m/s" : "idle"}  |  ${state.raw ? "lights on" : "night"}  |  w walk  g guard  x swing  r lights  l look  s bones  space pause`;
}
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => step(Math.min(clock.getDelta(), 0.05)));

let drag = false;
addEventListener("mousedown", () => { drag = true; });
addEventListener("mouseup", () => { drag = false; });
addEventListener("mousemove", (e) => { if (!drag) return; state.yaw -= e.movementX * 0.006; state.pitch = THREE.MathUtils.clamp(state.pitch + e.movementY * 0.005, -0.2, 1.4); });
addEventListener("wheel", (e) => { state.dist = THREE.MathUtils.clamp(state.dist * (e.deltaY > 0 ? 1.1 : 0.9), 1, 20); });
const setRaw = (on) => { state.raw = on; bill.setRaw(on); film.setRaw(on); grid.visible = on; };
addEventListener("keydown", (e) => {
  if (e.code === "KeyW") state.walk = !state.walk;
  if (e.code === "KeyR") setRaw(!state.raw);
  if (e.code === "KeyL") state.look = !state.look;
  if (e.code === "KeyG") state.ready = !state.ready;
  if (e.code === "KeyX") swing();
  if (e.code === "KeyS") bones.visible = !bones.visible;
  if (e.code === "Space") state.paused = !state.paused;
  if (e.code === "BracketRight") state.speed += 0.05;
  if (e.code === "BracketLeft") state.speed = Math.max(0.1, state.speed - 0.05);
});
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight); film.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// automation: advance the animation by hand (the animation loop is throttled in a hidden pane)
window.__stage = {
  state, bill, camera, setRaw, swing,
  // run `seconds` of animation at 60 Hz without drawing, then draw `settle` frames so the splat sort catches up
  async run(seconds = 0, settle = 12) {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) { const a = bill.anim; a.want.speed = state.walk ? state.speed : 0; a.want.look = state.look ? camera.position : null; a.want.ready = state.ready ? 1 : 0; a.update(1 / 60); state.time += 1 / 60; }
    const was = state.paused; state.paused = true;
    for (let i = 0; i < settle; i++) { step(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); await fetch("/src/look.js?" + i, { cache: "no-store" }).catch(() => {}); }
    state.paused = was;
    return { t: +state.time.toFixed(2), phase: +bill.anim.phase.toFixed(2), pos: bill.anim.root.pos.toArray().map((x) => +x.toFixed(2)) };
  },
  view(yawDeg, pitchDeg = 7, dist = 4.2) { state.yaw = yawDeg * Math.PI / 180; state.pitch = pitchDeg * Math.PI / 180; state.dist = dist; },
};
window.__ready = true;
