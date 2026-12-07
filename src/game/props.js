// Small things the errands need: a trash bag, notes, a slip of paper, toilet rolls.
//
// The captured world cannot hold anything this small: far from the origin its splats sit on a
// ~1.5 cm grid. So each prop is its own little SplatMesh, built here in its own coordinates (the
// way Anderson's eyes are) and placed in the world. None of them is lit by the bake, so every
// frame each one is tinted to where it stands: with the lights on it is its own colour; at night
// it takes the red of the dark, and the dark takes it with distance, like the walls (src/night.js).
import * as THREE from "three";
import { SplatMesh } from "@sparkjsdev/spark";

const ID = new THREE.Quaternion();
const C = (r, g = r, b = r) => new THREE.Color(r, g, b);
// the same numbers every load: props must not look different from one night to the next
function seeded(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function build(fn) {
  return new SplatMesh({ constructSplats: (sp) => fn((x, y, z, sx, col, sy = sx, sz = sx, op = 1) => sp.pushSplat(new THREE.Vector3(x, y, z), new THREE.Vector3(sx, sy, sz), ID, op, col)) });
}

// a sheet in the local xy plane, facing +z. ink: rows (0 = top) that carry a line of writing.
// shadow: it lies on something pale (the slip on the corridor floor): a soft dark edge under it, so it reads as a thing
function paper(w, h, tone, ink = [], seed = 1, shadow = false) {
  const rnd = seeded(seed), nx = Math.max(4, Math.round(w / 0.014)), ny = Math.max(3, Math.round(h / 0.014));
  return build((put) => {
    if (shadow) for (let j = 0; j <= ny; j += 2) for (let i = 0; i <= nx; i += 2) {
      const edge = i === 0 || j === 0 || i >= nx - 1 || j >= ny - 1; if (!edge) continue;
      put((i / nx - 0.5) * w * 1.08 + 0.006, (0.5 - j / ny) * h * 1.12 - 0.006, -0.003, 0.016, C(0.03, 0.025, 0.025), 0.016, 0.002, 0.5);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = (i + 0.5) / nx - 0.5, y = 0.5 - (j + 0.5) / ny;
      const written = ink.includes(j) && Math.abs(x) < 0.36 - 0.12 * rnd() && rnd() > 0.12;
      const k = 0.94 + 0.06 * rnd();
      put(x * w, y * h, 0, w / nx * 0.62, written ? C(0.12, 0.11, 0.12) : C(tone[0] * k, tone[1] * k, tone[2] * k), h / ny * 0.62, 0.0015);
    }
  });
}

// a tied black sack, standing on the floor (origin at its base): slumped wide at the bottom, drawn in to a twisted
// neck and a knot. Small crisp splats on its skin only, black, with creases that run down from the neck and catch
// what light there is. (It was 190 big soft splats: from where you stand to take it, a dark fog with no shape.)
function bag() {
  const rnd = seeded(7);
  return build((put) => {
    for (let i = 0; i < 1000; i++) {
      const a = rnd() * Math.PI * 2, t = Math.acos(1 - 1.9 * rnd());                        // (nothing on the very bottom: it is on the floor)
      const top = Math.max(0, Math.cos(t)), low = Math.max(0, -Math.cos(t));
      const gather = 1 - 0.6 * top ** 3, slump = 1 + 0.16 * low;                              // drawn in toward the neck; spread where it sits
      const lump = 1 + 0.08 * Math.sin(a * 5 + t * 3) + 0.06 * Math.sin(a * 8 - t * 4) + 0.05 * Math.sin(a * 3 + 1.7);
      const x = 0.185 * lump * gather * slump * Math.sin(t) * Math.cos(a), z = 0.175 * lump * gather * slump * Math.sin(t) * Math.sin(a), y = 0.185 + 0.19 * Math.cos(t);
      const crease = Math.sin(a * 7 + Math.sin(t * 3) * 1.5) > 0.88 || rnd() > 0.96;
      const c = crease ? 0.16 + 0.22 * rnd() : 0.03 + 0.04 * rnd();
      put(x, Math.max(0.012, y), z, 0.02 + 0.007 * rnd(), C(c, c * 1.02, c * 1.07), 0.022 + 0.008 * rnd(), 0.013);
    }
    // the neck, twisted, and the knot with its two ears
    for (let i = 0; i < 50; i++) { const k = i / 49, a = k * 11, r = 0.034 - 0.016 * k, c = (i % 5 === 0 ? 0.3 : 0.06) + 0.05 * rnd(); put(r * Math.cos(a), 0.36 + 0.12 * k, r * Math.sin(a), 0.013, C(c, c, c * 1.06), 0.017, 0.013); }
    for (let i = 0; i < 12; i++) { const c = 0.08 + 0.12 * rnd(); put(0.03 * (rnd() - 0.5), 0.48 + 0.04 * rnd(), 0.03 * (rnd() - 0.5), 0.012, C(c, c, c * 1.05), 0.013, 0.011); }
    for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) { const k = i / 6, c = 0.1 + 0.14 * rnd(); put(sx * (0.012 + 0.03 * k), 0.5 + 0.035 * k - 0.02 * k * k, 0.006 * (rnd() - 0.5), 0.011, C(c, c, c * 1.05), 0.012, 0.008); }
  });
}

// The same sack as it is in your hand, a forearm away: small crisp splats on its skin only (big soft
// ones turn to fog that close), black, with creases that run down from the neck and catch what light
// there is. Origin at its base; your fist is at the top of the neck (y = 0.5).
function sack() {
  const rnd = seeded(21);
  return build((put) => {
    for (let i = 0; i < 620; i++) {
      const a = rnd() * Math.PI * 2, u = rnd(), t = Math.acos(1 - 1.86 * u);                 // (no splats on the very bottom: you never see it)
      const gather = 1 - 0.55 * Math.max(0, Math.cos(t)) ** 3;                               // it draws in toward the neck
      const lump = 1 + 0.07 * Math.sin(a * 5 + t * 3) + 0.05 * Math.sin(a * 9 - t * 4);
      const x = 0.15 * lump * gather * Math.sin(t) * Math.cos(a), z = 0.145 * lump * gather * Math.sin(t) * Math.sin(a), y = 0.2 + 0.2 * Math.cos(t);
      const crease = Math.sin(a * 7 + Math.sin(t * 3) * 1.5) > 0.9 || rnd() > 0.965;
      const c = crease ? 0.15 + 0.2 * rnd() : 0.03 + 0.04 * rnd();
      put(x, y, z, 0.017 + 0.007 * rnd(), C(c, c * 1.02, c * 1.07), 0.02 + 0.008 * rnd(), 0.012);
    }
    // the neck, twisted, and the two ears of plastic above the fist
    for (let i = 0; i < 46; i++) { const k = i / 45, a = k * 11, r = 0.03 - 0.014 * k, c = (i % 5 === 0 ? 0.3 : 0.06) + 0.05 * rnd(); put(r * Math.cos(a), 0.385 + 0.115 * k, r * Math.sin(a), 0.012, C(c, c, c * 1.06), 0.016, 0.012); }
    for (let i = 0; i < 9; i++) { const c = 0.08 + 0.1 * rnd(); put(0.022 * (rnd() - 0.5), 0.5 + 0.035 * rnd(), 0.022 * (rnd() - 0.5), 0.011, C(c, c, c * 1.05), 0.012, 0.01); }      // the knot
  });
}

// a toilet roll, axis along local x, with a tail of paper hanging off it. Shaded round (lighter on top, darker
// underneath), so it keeps its shape from across the lobby instead of melting into a pale blob; the cardboard core
// shows dark at each end.
// The splats are 7.5 mm apart and overlap (their size is 0.7 of their spacing): a roll is taken from the tree at arm's
// length and then carried in your hand, and at 19 mm apart, as it was first built, the hanging end was a grid of dots
// with the floor showing between them (bands, once the night had blurred it).
// tail: false = a roll on its own, to be rolled across a floor (a hanging end would whip round with it)
function roll(seed = 3, tail = true) {
  const rnd = seeded(seed), R = 0.054, W = 0.114, S = 0.0075, G = S * 0.7;
  const nx = Math.round(W / S), na = Math.round(2 * Math.PI * R / S);
  return build((put) => {
    // the wound paper: light along its top, falling away round its sides to dark underneath (seen from above, lying
    // on a floor, an evenly pale roll is a pale square: it is the falling away that says it is round). A roll with no
    // tail has the edge of its last sheet as a darker line along it, which is also what shows it turning as it rolls.
    const seam = tail ? -1 : Math.round(na * 0.14);
    for (let k = 0; k < nx; k++) for (let i = 0; i < na; i++) {
      const a = (i / na) * Math.PI * 2, x = ((k + 0.5) / nx - 0.5) * W;
      const w = (0.44 + 0.54 * Math.pow(0.5 + 0.5 * Math.cos(a), 1.3)) * (i === seam ? 0.6 : 1) * (0.95 + 0.05 * rnd());
      put(x, R * Math.cos(a), R * Math.sin(a), G, C(w, w * 0.99, w * 0.95), G, G);
    }
    // each end: the edges of the layers, the cardboard tube, and the dark down the middle of it
    for (const x of [-W / 2 + 0.001, W / 2 - 0.001]) {
      for (let r = 0.0275; r < R - 0.002; r += S * 0.85) { const n = Math.round(2 * Math.PI * r / S); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + r * 40, w = (0.8 - 0.1 * (R - r) / R) * (0.75 + 0.25 * Math.cos(a)) * (0.96 + 0.04 * rnd()); put(x, r * Math.cos(a), r * Math.sin(a), 0.0025, C(w, w * 0.98, w * 0.94), G, G); } }
      for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; put(x, 0.0225 * Math.cos(a), 0.0225 * Math.sin(a), 0.0025, C(0.42, 0.34, 0.24), G * 0.8, G * 0.8); }
      for (const [r, n] of [[0, 1], [0.009, 6], [0.016, 10]]) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; put(x * 0.97, r * Math.cos(a), r * Math.sin(a), 0.0025, C(0.05, 0.04, 0.035), G, G); }
    }
    // the loose end: off the front of the roll and down, with a slow wave in it, the perforations as faint darker
    // rows a sheet apart, and a torn last edge
    if (tail) {
      const L = 0.235, ny = Math.round(L / S);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const y = -0.022 - j * S, x = ((i + 0.5) / nx - 0.5) * W;
        if (j >= ny - 2 && rnd() < 0.35 + 0.3 * (j - (ny - 2))) continue;                    // torn
        const perf = j % 13 === 12, w = (perf ? 0.72 : 0.9) * (0.96 + 0.04 * rnd());
        put(x, y, R * 0.97 + 0.009 * Math.sin(j * S * 26), G, C(w, w * 0.99, w * 0.95), G, 0.002);
      }
    }
  });
}

// One prop: a mesh and where it is. lift: how much brighter than a wall it reads in the dark (white paper).
// glow: light that falls on it where it hangs, added on top of the dark (the rolls are on the tree, in its lights).
// held: it is in your hand (src/game/hands.js puts it there when a frame is drawn): it takes the dark at arm's length and whatever cold light you are standing in.
function prop(scene, mesh, name, o = {}) {
  mesh.visible = false; scene.add(mesh);
  return {
    name, mesh, on: false, lift: o.lift ?? 1, glow: o.glow ?? null, tree: !!o.tree, desk: !!o.desk, held: !!o.held,
    put(pos, quat) { mesh.position.copy(pos); if (quat) mesh.quaternion.copy(quat); this.on = true; return this; },
    hide() { this.on = false; mesh.visible = false; },
  };
}

const TREE_LIT = { glow: [0.3, 0.27, 0.24], tree: true };       // the fairy lights' own spill: dim, a little warm, as the tree's ornaments take it
const DESK_LIT = { glow: [0.2, 0.31, 0.5], lift: 1.0, desk: true };       // on your desk, in front of the monitors: the one cold light there is, and it
                                                                         // takes it as the desk does (at [0.09, 0.13, 0.2] it was a dull red shape nobody would find)

export function createProps(scene, look) {
  const all = {
    bag: prop(scene, bag(), "bag", { lift: 1.5 }),                                                   // (black plastic: only its creases answer the dark)
    note: prop(scene, paper(0.15, 0.15, [0.86, 0.78, 0.3], [2, 4, 6, 8], 11), "note"),               // a sticky note, the yellow kind
    notice: prop(scene, paper(0.21, 0.28, [0.88, 0.87, 0.82], [2, 3, 6, 8, 9, 12, 15], 12), "notice", { lift: 1.15 }), // taped to the restroom door
    slip: prop(scene, paper(0.17, 0.11, [0.93, 0.92, 0.88], [2, 4], 13, true), "slip", { lift: 1.9 }),   // from under the RA's door: the one white thing on that floor
    roll1: prop(scene, roll(3), "roll", TREE_LIT), roll2: prop(scene, roll(4), "roll", TREE_LIT), roll3: prop(scene, roll(5), "roll", TREE_LIT),
    // the same things, in your hands
    heldBag: prop(scene, sack(), "heldBag", { held: true, lift: 2.0 }),
    heldRoll: prop(scene, roll(6), "heldRoll", { held: true, lift: 1.25 }),
    heldSlip: prop(scene, paper(0.17, 0.11, [0.93, 0.92, 0.88], [2, 4], 13), "heldSlip", { held: true, lift: 1.5 }),
    // one that comes into your room by itself (src/game/director.js)
    strayRoll: prop(scene, roll(8, false), "strayRoll", { lift: 2.5 }),
    // later nights (src/game/errands.js): the roll you took home, on your desk; a second notice, by the trash room
    deskRoll: prop(scene, roll(9, false), "deskRoll", DESK_LIT),
    closed: prop(scene, paper(0.21, 0.28, [0.88, 0.87, 0.82], [2, 3, 7, 8, 12, 13, 16], 17), "closed", { lift: 1.15 }),
  };
  const amb = look.ambient, _c = new THREE.Color();
  return {
    ...all, all,
    treeK: 1,                                                   // how much of the tree's light there is right now (the director can put it out)
    deskK: 1,                                                   // ...and of the monitors' (they flicker, and the floor can take them down)
    ready: Promise.all(Object.values(all).map((p) => p.mesh.initialized)),
    // once a tick: who is showing, and what the dark does to it. cold: [r, g, b] of monitor light where you stand (for what you hold)
    update(eye, raw, cold = null) {
      for (const p of Object.values(all)) {
        if (!p.held) p.mesh.visible = p.on;                     // (a held thing is shown by hands.js, once it has been put in your hand for this frame)
        if (!p.on) continue;
        if (raw) { p.mesh.recolor.setRGB(1, 1, 1); continue; }
        if (p.held) { const k = 0.62 * p.lift, c = cold ?? [0, 0, 0]; p.mesh.recolor.copy(_c.setRGB(amb.x * k + c[0], amb.y * k + c[1], amb.z * k + c[2])); continue; }
        const d = p.mesh.position.distanceTo(eye), near = Math.exp(-(d * d) / (look.reach * look.reach));
        const k = 0.62 * p.lift * (look.farFloor + (1 - look.farFloor) * near);   // a white sheet reads a little brighter than the wall it is on, not like a light
        const g = p.glow, tk = p.tree ? this.treeK : p.desk ? this.deskK : 1;
        p.mesh.recolor.copy(_c.setRGB(amb.x * k + (g ? g[0] * tk : 0), amb.y * k + (g ? g[1] * tk : 0), amb.z * k + (g ? g[2] * tk : 0)));
      }
    },
  };
}
