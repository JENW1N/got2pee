// Plain viewer for inspecting raw splats: /debug.html?file=room.spz,hall_aligned.spz&angle=36.75
// Drive the camera with window.__cam(pos, look, fov).
import * as THREE from "three";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.03, 200);
scene.add(new SparkRenderer({ renderer }));
const q = new URLSearchParams(location.search);
for (const f of (q.get("file") || "room.spz").split(",")) scene.add(new SplatMesh({ url: "/" + f }));
const ang = THREE.MathUtils.degToRad(Number(q.get("angle") || 0));
const U = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang));
const V = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
const fromRoom = (u, y, v) => new THREE.Vector3().addScaledVector(U, u).addScaledVector(V, v).setY(y);
Object.assign(window, {
  // room-frame camera: from/to are [u, y, v]
  __view(from, to, fov = 75) {
    camera.position.copy(fromRoom(...from));
    camera.lookAt(fromRoom(...to));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    return 1;
  },
});
renderer.setAnimationLoop(() => renderer.render(scene, camera));

// The splat sort runs in a worker and lands a few frames after the camera moves.
// When this page is in a hidden pane its animation loop is throttled, so a
// screenshot can catch the *previous* view's sort order -- which looks like the
// scene exploding. __settle() pumps frames (yielding on network, which is not
// throttled) until the sort for the current view has arrived.
window.__settle = async (n = 30) => {
  for (let i = 0; i < n; i++) {
    renderer.render(scene, camera);
    await fetch("/src/debug.js?" + i, { cache: "no-store" }).catch(() => {});
  }
  renderer.render(scene, camera);
  return 1;
};
