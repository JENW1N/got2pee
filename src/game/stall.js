// The restroom, from inside.
//
// There is no capture of it, and the game never pretends there is: you do not turn the light on at
// 4 am, so what you get is the dark, the door you came through, and the corridor's light coming in
// under it. That strip is the only light in here. It lies in a pool just inside the door, runs
// toward you as a streak along the tiles, and washes the bottom of the walls; nothing above knee
// height gets any. What stands at the door outside stands in that light: feet break it, and a
// blade dragged past puts a cold point in it (the one cold light a restroom is allowed).
//
// Washing your hands means turning your back on that door. There is a basin on one wall and a long
// mirror over it, and the mirror is a real one: it shows the room, which is to say the strip under
// the door behind you, and whatever comes to stand in it. Nothing is ever in the glass that is not
// in the room (the night's rule about not lying to you holds in here too).
//
// It is a real room in the sense that matters: it is drawn through the same lens and film as the
// rest of the night, your head turns in it, your breath moves it. It is put around you as you stand,
// with the door straight ahead, each time you go in (main.js draws this scene instead of the world
// while errands.js says you are inside; the cut between the two is under black).
//
//   const stall = createStall({ eye });         eye: your eye height above the floor, metres
//   stall.update(dt, view, camera, t)          view: errands.stall = { on, feet, feetX, gap, flush, knock, wash }
//   stall.scene                                 what to draw while view.on
import * as THREE from "three";

// the room, in its own metres: you come in at x 0, z 0 looking along -z at the door
export const ROOM = {
  door: 2.1, left: -1.3, right: 1.15, back: 1.9, height: 2.5, doorW: 0.88, doorH: 2.04, gap: 0.014,
  basin: { x: 0.72, y: [0.78, 0.88], z: [-0.76, -0.24] },     // hung on the right-hand wall (narrow: the glass beside it has to see the floor)
  mirror: { y: [0.9, 1.95], z: [-1.55, 0.15] },               // along that wall, from the basin's height up
  sink: [0.4, -0.5],                                          // where you stand to wash (x, z)
  sinkTurn: [-1.26, -0.2],                                    // ...and where your eyes go (radians: round to the right from the door, and down): the glass, with the strip low in it on the door's side
};
export const STALL = {
  light: [1.0, 0.115, 0.07],      // the corridor's red, as it comes under the door
  level: 2.3,                     // how bright the strip itself is (above 1: it spills in the lens)
  pool: 0.42, streak: 0.85, wash: 0.2,   // the pool inside the door, the strip drawn out along the tiles, what reaches the walls
  cold: [0.5, 0.74, 1.0], coldLevel: 0.9,
  adapt: 16,                      // seconds for your eyes to find what little there is
  step: 0.6,                      // seconds to turn to the sink
};

const VERT = /* glsl */ `
  attribute float aKind;
  varying vec3 vP; varying vec3 vN; varying float vKind;
  void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; vKind = aKind; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }
`;
// kinds: 0 floor, 1 the wall the door is in, 2 the other walls, 3 ceiling, 4 metal (the handle, the tap), 5 the mirror, 6 the basin
// Everything is worked out in the room's own coordinates (uInv takes the world there), so the room can be anywhere and turned any way.
const FRAG = /* glsl */ `
  precision highp float;
  uniform mat4 uInv;
  uniform vec3 uCam, uLight, uColdC;
  uniform vec4 uRoom;            // door half width, gap height, distance to the door wall, door height
  uniform vec4 uBox;             // the walls: left x, right x, back z, ceiling y
  uniform vec4 uMirror;          // the glass on the right-hand wall: y from, y to, z from, z to
  uniform vec4 uFeet;            // where each foot stands along the strip (x, x), half a foot's width, how much they block
  uniform vec4 uCold;            // the blade: where along the strip, how wide, how strong, -
  uniform vec4 uK;               // pool, streak, wash, -
  uniform vec2 uMe;              // where you stand (x, z)
  uniform float uAdapt, uHandle;
  varying vec3 vP; varying vec3 vN; varying float vKind;
  float gAdapt;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }

  // the strip, at x along it: how open it is (feet stand in it), and what comes through
  float open(float x) {
    float a = 1.0 - smoothstep(uFeet.z * 0.55, uFeet.z, abs(x - uFeet.x)), b = 1.0 - smoothstep(uFeet.z * 0.55, uFeet.z, abs(x - uFeet.y));
    return 1.0 - uFeet.w * max(a, b);
  }
  vec3 strip(float x) {
    float within = 1.0 - smoothstep(uRoom.x - 0.012, uRoom.x, abs(x));
    float c = (x - uCold.x) / uCold.y;
    return (uLight * open(x) + uColdC * uCold.z * exp(-c * c)) * within;
  }
  // tiles: x = 0 in the grout, 1 on the tile; yz = which tile
  vec3 tiles(vec2 p, float size, float line) { vec2 g = p / size, f = fract(g), e = min(f, 1.0 - f) * size; return vec3(smoothstep(line * 0.4, line, min(e.x, e.y)), floor(g)); }

  // what the strip gives a surface directly: little, low, and less the higher you look (the door's own thickness shades it)
  vec3 wash(vec3 P, vec3 N) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float x = ((float(i) + 0.5) / 7.0 * 2.0 - 1.0) * uRoom.x;
      vec3 L = vec3(x, uRoom.y * 0.5, -uRoom.z) - P; float d2 = dot(L, L) + 0.02; vec3 l = L * inversesqrt(d2);
      float out_ = length(L.xz), rise = (P.y - uRoom.y) / max(out_, 0.05);
      float shade = 1.0 - smoothstep(0.06, 0.5, rise);
      // you stand in it too: your legs keep it off whatever is behind you
      vec2 a = vec2(x, -uRoom.z) - uMe, ab = (P.xz - uMe) - a; float along = clamp(dot(-a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      shade *= smoothstep(0.09, 0.2, length(a + ab * along));
      float fwd = max(-l.z, 0.0);                                    // it comes in level and straight: little goes sideways
      sum += strip(x) * max(dot(N, l), 0.0) * fwd * fwd * fwd * shade / d2;
    }
    return sum / 7.0;
  }

  // ---- the floor: tiles, wet-looking where the light is. V: the way you are looking at it.
  vec3 floorAt(vec3 P, vec3 V) {
    float D = uRoom.z;
    vec3 t = tiles(P.xz + vec2(0.07, 0.11), 0.3, 0.006);
    float tone = 0.62 + 0.14 * hash(t.yz), grit = noise(P.xz * 90.0), worn = noise(P.xz * 7.0 + 3.0);
    float dz = max(P.z + D, 0.0);
    // the pool just inside the door: light that came down through the gap
    float spread = 1.0 - smoothstep(uRoom.x - 0.04 + dz * 0.3, uRoom.x + 0.07 + dz * 2.6, abs(P.x));
    vec3 pool = strip(clamp(P.x, -uRoom.x + 0.02, uRoom.x - 0.02) * (1.0 - 0.25 * smoothstep(0.0, 0.6, dz))) * (0.85 * exp(-dz / 0.13) + 0.15 * exp(-dz / 0.6)) * spread * (0.8 + 0.2 * worn);
    // the streak: the strip itself, seen in the floor, drawn out toward you the way a wet floor draws a light out.
    // Each tile sits a hair off level, so it breaks from tile to tile, and the grout does not shine at all.
    vec3 n = normalize(vec3((hash(t.yz + 3.1) - 0.5) * 0.05 + (grit - 0.5) * 0.02, 1.0, (hash(t.yz + 7.7) - 0.5) * 0.02));
    vec3 R = reflect(V, n), sp = vec3(0.0);
    if (R.z < -0.001) {
      float tt = (-D - P.z) / R.z; vec3 Q = P + R * tt;
      float sx = 0.012 + 0.035 * tt, ox = max(abs(Q.x) - uRoom.x, 0.0);
      float hit = exp(-(ox * ox) / (2.0 * sx * sx)) * exp(-max(Q.y, 0.0) / (0.3 + 0.25 * worn));
      float gloss = (0.45 + 0.55 * hash(t.yz + 1.7)) * (0.55 + 0.45 * grit);
      sp = strip(clamp(Q.x, -uRoom.x + 0.02, uRoom.x - 0.02)) * hit * gloss * t.x;
    }
    return (pool * uK.x * tone * (0.35 + 0.65 * t.x) + sp * uK.y * 0.22 + wash(P, vec3(0.0, 1.0, 0.0)) * uK.z * tone * 0.5) * gAdapt;
  }
  // ---- the wall the door is in: the strip, the door, its frame, tiles
  vec3 doorWallAt(vec3 P) {
    float ax = abs(P.x), hw = uRoom.x, inDoor = step(ax, hw) * step(P.y, uRoom.w);
    float glow = 0.6 * (0.55 + 0.45 * open(P.x)) * exp(-max(P.y, 0.0) / 0.22) * exp(-max(ax - hw, 0.0) / 0.45);           // the lit floor at its foot, giving a little back
    if (inDoor > 0.5 && P.y < uRoom.y) return strip(P.x);                                 // the strip itself
    vec3 col;
    if (inDoor > 0.5) {
      float grain = 0.75 + 0.25 * noise(vec2(P.x * 60.0, P.y * 4.0));
      float seam = (1.0 - smoothstep(0.0, 0.004, hw - ax)) + (1.0 - smoothstep(0.0, 0.004, uRoom.w - P.y));   // round the door, the corridor leaks
      col = uLight * (glow * 0.02 * grain + seam * 0.006 * (0.5 + 0.5 * open(P.x)));
      col += uLight * glow * 0.012 * (1.0 - smoothstep(0.24, 0.25, P.y)) * step(ax, hw - 0.03);                 // a kick plate along the bottom takes the light differently
    } else {
      float frame = step(ax, hw + 0.07) * step(P.y, uRoom.w + 0.07);
      vec3 t = tiles(P.xy, 0.15, 0.004);
      float tone = (0.5 + 0.3 * hash(t.yz + 11.0)) * (0.3 + 0.7 * t.x);
      col = uLight * glow * 0.02 * mix(tone, 0.55, frame);
    }
    return col * gAdapt;
  }
  // ---- the other walls: tiled, lit only low down
  vec3 wallAt(vec3 P, vec3 N) {
    vec2 q = abs(N.x) > 0.5 ? P.zy : P.xy;
    vec3 t = tiles(q, 0.15, 0.004);
    float tone = (0.5 + 0.3 * hash(t.yz + 5.0)) * (0.3 + 0.7 * t.x);
    return (wash(P, N) * uK.z * tone + uLight * 0.006 * tone * exp(-P.y / 0.3) * exp(-(P.z + uRoom.z) / 1.2)) * gAdapt;
  }
  // ---- the mirror: the room, the other way round, and you in it as a shape with no light on it
  vec3 mirrorAt(vec3 P, vec3 V) {
    vec3 R = reflect(V, vec3(-1.0, 0.0, 0.0));
    float best = 1e9; int hit = 3;
    if (R.y < -1e-4) { float t = -P.y / R.y; if (t < best) { best = t; hit = 0; } }
    if (R.z < -1e-4) { float t = (-uRoom.z - P.z) / R.z; if (t < best) { best = t; hit = 1; } }
    if (R.x < -1e-4) { float t = (uBox.x - P.x) / R.x; if (t < best) { best = t; hit = 2; } }
    if (R.z > 1e-4) { float t = (uBox.z - P.z) / R.z; if (t < best) { best = t; hit = 4; } }
    if (R.y > 1e-4) { float t = (uBox.w - P.y) / R.y; if (t < best) { best = t; hit = 3; } }
    vec3 Q = P + R * best, c = vec3(0.0);
    if (hit == 0) c = floorAt(Q, R); else if (hit == 1) c = doorWallAt(Q); else if (hit == 2) c = wallAt(Q, vec3(1.0, 0.0, 0.0)); else if (hit == 4) c = wallAt(Q, vec3(0.0, 0.0, -1.0));
    vec2 d = R.xz; float along = dot(uMe - P.xz, d) / max(dot(d, d), 1e-5);
    if (along > 0.0 && along < best) {
      vec3 C = P + R * along; float r = length(C.xz - uMe), wide = C.y < 1.4 ? 0.22 : 0.1;
      if (C.y < 1.72) c *= smoothstep(wide * 0.82, wide, r);
    }
    float smear = 0.82 + 0.18 * noise(P.zy * vec2(9.0, 23.0));                              // nobody has wiped it
    // its edge: a strip of metal round the glass, which is how you know there is glass there at all
    float in_ = min(min(P.y - uMirror.x, uMirror.y - P.y), min(P.z - uMirror.z, uMirror.w - P.z));
    if (in_ < 0.014) return uLight * 0.0045 * gAdapt * (0.6 + 0.4 * noise(P.zy * 70.0));
    return c * 0.88 * smear + uLight * 0.0007 * uAdapt;                                    // (and the glass itself is never quite as black as the wall)
  }

  void main() {
    vec3 P = (uInv * vec4(vP, 1.0)).xyz, N = normalize(vN), col = vec3(0.0);
    gAdapt = mix(0.3, 1.0, uAdapt);
    vec3 V = normalize(P - uCam);
    if (vKind < 0.5) col = floorAt(P, V);
    else if (vKind < 1.5) col = doorWallAt(P);
    else if (vKind < 2.5) col = wallAt(P, N);
    else if (vKind < 3.5) col = vec3(0.0);                                                // the ceiling gets nothing
    else if (vKind < 4.5) col = uLight * 0.006 * (0.35 + 0.65 * max(-N.y, 0.0)) * uHandle * gAdapt;      // metal: a dull edge, from below
    else if (vKind < 5.5) col = mirrorAt(P, V);
    else {
      // the basin: pale, so it is the one thing your eyes find up here
      float edge = 0.7 + 0.3 * noise(P.xz * 40.0);
      col = (wash(P, N) * uK.z * 0.9 + uLight * 0.008 * uAdapt * (0.45 + 0.55 * max(N.y, 0.0)) * edge) * gAdapt;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createStall(o = {}) {
  const eye = o.eye ?? 1.52, R = ROOM;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
  const room = new THREE.Group(); scene.add(room);

  const uniforms = {
    uInv: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3(0, eye, 0) }, uLight: { value: new THREE.Vector3() }, uColdC: { value: new THREE.Vector3(...STALL.cold) },
    uRoom: { value: new THREE.Vector4(R.doorW / 2, R.gap, R.door, R.doorH) }, uBox: { value: new THREE.Vector4(R.left, R.right, R.back, R.height) },
    uMirror: { value: new THREE.Vector4(R.mirror.y[0], R.mirror.y[1], R.mirror.z[0], R.mirror.z[1]) },
    uFeet: { value: new THREE.Vector4(-0.1, 0.1, 0.085, 0) }, uCold: { value: new THREE.Vector4(0, 0.13, 0, 0) },
    uK: { value: new THREE.Vector4(STALL.pool, STALL.streak, STALL.wash, 1) }, uMe: { value: new THREE.Vector2() }, uAdapt: { value: 0 }, uHandle: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
  const kindOf = (geo, k) => { geo.setAttribute("aKind", new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(k), 1)); return geo; };
  // the eye is wherever the camera really is this frame (your breath and your hands have already moved it)
  const sync = (renderer, sc, cam) => { uniforms.uInv.value.copy(room.matrixWorld).invert(); uniforms.uCam.value.copy(cam.position).applyMatrix4(uniforms.uInv.value); };
  const add = (geo, parent = room) => { const m = new THREE.Mesh(geo, material); m.frustumCulled = false; m.onBeforeRender = sync; parent.add(m); return m; };

  // one mesh: floor, ceiling, four walls, the mirror
  const pos = [], nor = [], kind = [];
  const quad = (a, b, c, d, n, k) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(...n); kind.push(k); } };
  const x0 = R.left, x1 = R.right, z0 = -R.door, z1 = R.back, h = R.height;
  quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, 1, 0], 0);
  quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], [0, -1, 0], 3);
  quad([x0, 0, z0], [x1, 0, z0], [x1, h, z0], [x0, h, z0], [0, 0, 1], 1);
  quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, -1], 2);
  quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [1, 0, 0], 2);
  quad([x1, 0, z0], [x1, 0, z1], [x1, h, z1], [x1, h, z0], [-1, 0, 0], 2);
  const M = R.mirror, mx = x1 - 0.004;
  quad([mx, M.y[0], M.z[0]], [mx, M.y[0], M.z[1]], [mx, M.y[1], M.z[1]], [mx, M.y[1], M.z[0]], [-1, 0, 0], 5);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
  const shell = add(geo);

  // the basin on the right-hand wall, and its tap
  const C = R.basin, slab = new THREE.BoxGeometry(x1 - C.x, C.y[1] - C.y[0], C.z[1] - C.z[0]);
  slab.translate((x1 + C.x) / 2, (C.y[0] + C.y[1]) / 2, (C.z[0] + C.z[1]) / 2);
  add(kindOf(slab, 6));
  const tap = new THREE.CylinderGeometry(0.011, 0.013, 0.16, 10); tap.translate(x1 - 0.1, C.y[1] + 0.08, R.sink[1]);
  add(kindOf(tap, 4));
  const spout = new THREE.CylinderGeometry(0.01, 0.01, 0.13, 10); spout.rotateZ(Math.PI / 2); spout.translate(x1 - 0.16, C.y[1] + 0.155, R.sink[1]);
  add(kindOf(spout, 4));

  // the handle: a lever on the latch side, hung from its spindle so it can be tried from outside
  const lever = new THREE.Group(); lever.position.set(R.doorW / 2 - 0.085, 1.02, z0 + 0.055); room.add(lever);
  const bar = new THREE.BoxGeometry(0.125, 0.02, 0.02); bar.translate(-0.05, 0, 0);
  add(kindOf(bar, 4), lever);
  const rose = new THREE.CylinderGeometry(0.026, 0.026, 0.05, 14); rose.rotateX(Math.PI / 2); rose.translate(0, 0, -0.028);
  add(kindOf(rose, 4), lever);


  const S = { on: false, age: 0, feet: 0, cold: 0, coldX: 0, knock: 0, yaw: 0, at: 0, washing: false, turn: null };
  const base = new THREE.Vector3(), tapAt = new THREE.Vector3(), fwd = new THREE.Vector3(), e = new THREE.Euler(0, 0, 0, "YXZ"), q = new THREE.Quaternion();
  const smooth = (x) => x * x * (3 - 2 * x);
  // where the room is: put so that you stand at (x, z) of it
  function seat(x, z) {
    const c = Math.cos(S.yaw), s = Math.sin(S.yaw);
    room.position.set(base.x - (c * x + s * z), base.y, base.z - (-s * x + c * z)); room.rotation.set(0, S.yaw, 0); room.updateMatrixWorld(true);
    uniforms.uMe.value.set(x, z);
    room.localToWorld(tapAt.set(R.right - 0.16, R.basin.y[1] + 0.1, R.sink[1]));      // (the tap, in the world: it is what drips)
  }
  function place(camera) {
    camera.getWorldDirection(fwd);
    if (Math.hypot(fwd.x, fwd.z) > 1e-4) S.yaw = Math.atan2(-fwd.x, -fwd.z);
    base.set(camera.position.x, camera.position.y - eye, camera.position.z);
    S.age = 0; S.feet = 0; S.cold = 0; S.coldX = 2; S.knock = 0; S.at = 0; S.washing = false; S.turn = null;
    seat(0, 0);
  }
  const hash = (x) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };

  // view: { on, feet 0..1 (someone stands at the door), feetX (where, metres along the strip), gap 0..1 (the strip, dimmed by whoever
  //         crosses it), flush 0..1 (the room shaking with it), knock 0..1 (the handle being tried), wash (seconds at the tap, or -1) }
  function update(dt, view, camera, t = 0) {
    const on = !!view?.on;
    if (on && !S.on) place(camera);
    S.on = on; if (!on) return;
    S.age += dt;
    uniforms.uAdapt.value = 1 - Math.exp(-S.age / STALL.adapt);
    // the tap: you step across to the basin and your eyes go to the glass. After that your head is your own again.
    const washing = (view.wash ?? -1) >= 0;
    if (washing && !S.washing) {
      e.set(R.sinkTurn[1], S.yaw + R.sinkTurn[0], 0);
      S.turn = { t: 0, from: camera.quaternion.clone(), to: new THREE.Quaternion().setFromEuler(e) };
    }
    S.washing = washing;
    S.at = THREE.MathUtils.clamp(S.at + (washing ? dt : -dt) / STALL.step, 0, 1);
    const k = smooth(S.at); seat(R.sink[0] * k, R.sink[1] * k);
    if (S.turn) {
      S.turn.t += dt / STALL.step;
      camera.quaternion.copy(q.slerpQuaternions(S.turn.from, S.turn.to, smooth(Math.min(1, S.turn.t))));
      if (S.turn.t >= 1) S.turn = null;
    }
    // the corridor's light is not steady: it sags now and then, the way the card's line did
    const ph = t / 5.3 - Math.floor(t / 5.3), sag = ph > 0.46 && ph < 0.54 ? 0.72 + 0.28 * Math.abs(ph - 0.5) / 0.04 : 1;
    const flick = view.flush > 0 ? 0.62 + 0.38 * hash(Math.floor(t * 23)) : 1;
    // feet: they arrive, they shift their weight; and a body at the door takes some of the corridor's light with it
    S.feet += ((view.feet ?? 0) - S.feet) * Math.min(1, dt * 5);
    const level = STALL.level * sag * flick * (view.gap ?? 1) * (1 - 0.22 * S.feet);
    uniforms.uLight.value.set(STALL.light[0] * level, STALL.light[1] * level, STALL.light[2] * level);
    // He comes along the corridor, so his feet come into the strip from one end of it, one after the other, and stop
    // where both are in it (that is how you count them). feetX is how far along the wall he really is: the last metres
    // of it are drawn onto the strip.
    const real = view.feetX ?? 0, side = real < 0 ? -1 : 1, away = Math.abs(real);
    const cx = side * (0.13 + Math.max(0, away - 1.0) * 0.25);
    const walking = THREE.MathUtils.clamp((away - 1.05) * 4, 0, 1), stride = 0.05 * walking * Math.sin(away / 0.7 * Math.PI);
    uniforms.uFeet.value.set(cx - 0.105 + stride + 0.012 * Math.sin(t * 0.9), cx + 0.105 - stride + 0.01 * Math.sin(t * 0.7 + 2), 0.085, Math.min(1, S.feet * 3));
    // the blade: its light comes in under the door with him, and moves as he does
    S.cold += ((view.feet ?? 0) - S.cold) * Math.min(1, dt * 2.2);
    S.coldX += ((cx + side * (0.28 + 0.05 * Math.sin(t * 0.41 + 1.3))) - S.coldX) * Math.min(1, dt * 6);      // (dragged behind him: it comes into the strip after his feet do, and stops at its end)
    uniforms.uCold.value.set(S.coldX, 0.13, STALL.coldLevel * S.cold * (0.7 + 0.3 * Math.sin(t * 2.3)), 0);
    // the handle, tried from outside; the room, shaken by the flush
    S.knock += ((view.knock ?? 0) - S.knock) * Math.min(1, dt * 18);
    lever.rotation.z = -0.42 * S.knock * (0.55 + 0.45 * Math.sin(t * 31));
    const sh = (view.flush ?? 0) * 0.0035;
    shell.position.set(sh * Math.sin(t * 57), sh * Math.sin(t * 71 + 1), 0);
  }

  return { scene, room, uniforms, update, place, get on() { return S.on; }, get tap() { return tapAt; }, state: S };
}
