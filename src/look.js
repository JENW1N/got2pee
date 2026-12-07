// The look. One place for every stylistic decision, so the next splat
// (the hallway) inherits exactly the same world.
//
// Rule of the palette: the dark is red, light is cold. The only colour in the
// whole place is the Christmas tree, which is why it is unsettling.
import * as THREE from "three";

export const LOOK = {
  // The darkness itself. Sourceless, tinted like dried blood, and it only
  // reaches as far as your eyes have adjusted.
  ambient: new THREE.Vector3(1.0, 0.075, 0.06).multiplyScalar(0.42),
  reach: 3.0,          // metres before the dark swallows surfaces
  farFloor: 0.1,       // how much of the ambient survives beyond that
  contrast: 1.2,       // >1 pushes dull surfaces down into black
  // Things that glow (Anderson's eyes, Bill's blade) are swallowed by the dark too, only later than
  // the walls: full strength inside the first distance, gone by the second (metres from your eye).
  glowReach: [3.5, 7.5],
  // Anderson: ONLY HIS EYES GLOW (the user, 2026-11-19: "andersons face is too bright only his eyes should glow!").
  // gain is the pale light his eyes used to throw on his own face and chest when close (my addition, removed): keep it 0.
  eyeLit: { near: 1.3, far: 4.6, gain: 0, radius: 0.25 },

  // Monitor light: steel blue where it is weak, paling toward the screen.
  // Cold, not neon -- saturated blue reads as LED strip, this should read as LCD.
  cold: new THREE.Vector3(0.27, 0.47, 1.0),
  pale: new THREE.Vector3(0.66, 0.84, 1.0),
  monitorGain: [1.2, 1.2],   // [ultrawide, second]
  lightGamma: 1.2,           // >1 keeps the spill a pool around the desk
  // The one exception to "light is cold": the fairy lights on the lobby tree.
  // Many colours, each bulb its own, chasing round the tree (see treeLights).
  treeGain: 1.0,

  // Bill's sword. Diamond: still cold, but its own colour, a shade greener than the monitors, so you
  // know which light is coming down the corridor. It is a line of light, grip to tip, and it lights
  // him, the floor it scrapes and the walls it passes.
  blade: {
    color: new THREE.Vector3(0.22, 0.72, 1.0),   // what it throws
    core: new THREE.Vector3(0.62, 0.95, 1.0),    // the brightest pixels of the blade itself
    gain: 0.12,                                  // strength of the cast light at 1 m (falls off with distance squared)
    soften: 0.09,                                // m^2; keeps the light finite where the blade touches a surface
    self: 2.8,                                   // how much harder it lights the one carrying it
  },

  // Lens / film (src/film.js)
  exposure: 1.0,       // [ and ] in the viewer; every display is different in the dark
  // Light spilling off the things that glow. threshold / knee: how bright (luminance) before a pixel
  // spills at all, so the red dark never does; radius: 0 = tight, 1 = wide and soft; sources: how much
  // harder a real light source (a screen, his eyes, the blade: anything near white-out) spills than
  // its 0..1 value says, which is what lets two eyes six metres away still read as lights;
  // halation: a breath of the film's own red round the very brightest. Keep it a breath: any more and
  // cold light goes purple.
  // glint: the tight core of the spill, which is most of what a small light (two eyes, a blade edge) has.
  bloom: { strength: 0.42, radius: 0.85, threshold: 0.2, knee: 0.12, sources: 1.0, glint: 0.5, halation: 0.08 },
  // The lens. barrel: how much the picture bows (0 = none). knee: where the tone curve stops being a
  // straight line: below it the dark is exactly as tuned, above it light rolls off toward white
  // instead of clipping flat. halo: the colour of the halation.
  // streak: seconds the eye holds on to a light when you turn your head fast (0 = off): lights draw short lines.
  lens: { barrel: 0.035, knee: 0.7, halo: new THREE.Vector3(1.0, 0.16, 0.1), streak: 0.03 },
  vignette: 0.8,
  grain: 0.05,         // sized against the picture, not the pixel grid: the same on a 4K screen as on a laptop
  aberration: 0.009,
  blackFloor: new THREE.Vector3(0.02, 0.003, 0.003),  // black is never neutral

  // Dust in the monitors' light (src/air.js). reach: metres from a screen at which a mote has lost
  // half its light; bright: how bright a mote in full light is.
  air: { reach: 0.38, bright: 1.25 },
};

// Monitor instability. Returns [ultrawide, second] multipliers.
// The big screen breathes; the small one is the one that is dying.
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (t) => {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
};

// steady (the options' reduce motion): the same screens with the same faults, but nothing that stutters. A brown-out or
// a dip in the power is a slow sag instead of a flutter at twenty-odd times a second, so the light in the room never
// changes faster than about twice a second.
export function monitorFlicker(t, steady = false) {
  const breathe = 0.94 + 0.06 * noise(t * 0.6) + 0.015 * Math.sin(t * 2.1);

  // second monitor: restless shimmer, and every so often it browns out
  let second = steady ? 0.95 + 0.05 * noise(t * 1.6) : 0.93 + 0.07 * noise(t * 7.0);
  const slot = Math.floor(t / 5.5);
  const start = slot * 5.5 + hash(slot + 9.1) * 3.5;
  const len = 0.25 + hash(slot + 3.7) * 0.9;
  if (hash(slot + 1.3) > 0.35 && t > start && t < start + len) {
    const k = (t - start) / len;                    // (steady: down and back up once, over the same stretch of time)
    second *= steady ? 1 - 0.4 * Math.sin(Math.PI * k) ** 2 : 0.25 + 0.6 * hash(Math.floor(t * 24));
  }

  // rare: both sag together, like the building's power dipped
  let both = 1;
  const big = Math.floor(t / 23);
  const bs = big * 23 + 6 + hash(big + 5.5) * 12;
  if (t > bs && t < bs + 0.7) both = steady ? 1 - 0.35 * Math.sin(Math.PI * (t - bs) / 0.7) ** 2 : 0.45 + 0.4 * noise(t * 30);

  return [breathe * both, second * both];
}

// The lobby tree. Five strings of bulbs (red, green, amber, blue, pink -- the
// colours live in the shader) chase each other round the tree. Festive on paper.
// What makes it wrong is the timing: the chase is slow, it hesitates, sometimes
// it runs backwards, and every so often the whole tree sinks to embers and
// comes back one string at a time.
const STRINGS = [
  [1.0, 0.09, 0.05], [0.08, 1.0, 0.2], [1.0, 0.55, 0.08], [0.14, 0.36, 1.0], [1.0, 0.14, 0.7],
];
let chase = 0, lastT = 0;

export function treeLights(t) {
  const dt = Math.min(Math.max(t - lastT, 0), 0.1);
  lastT = t;

  // chase speed: mostly a slow crawl; stalls; the odd reversal
  const slot = Math.floor(t / 6.5);
  const r = hash(slot + 71.3);
  let speed = 0.75;
  const into = t - slot * 6.5;
  if (r > 0.72 && into > 2.0 && into < 3.6) speed = 0.0;                 // holds its breath
  else if (r < 0.16 && into > 1.0 && into < 2.4) speed = -1.6;           // runs backwards
  else if (r > 0.45 && r < 0.55 && into < 1.2) speed = 3.2;              // a quick shiver
  chase += speed * dt;

  // overall level: steady, with a slow swell and the occasional sink to embers
  let gain = 0.86 + 0.14 * noise(t * 0.5 + 9);
  const big = Math.floor(t / 31);
  const start = big * 31 + 9 + hash(big + 2.9) * 14;
  if (t > start && t < start + 4.5) {
    const k = (t - start) / 4.5;
    gain *= k < 0.25 ? 1 - 3.6 * k : 0.1 + 0.9 * Math.pow((k - 0.25) / 0.75, 2.2);
  }

  // the glow the tree throws = whichever strings are lit right now, mixed
  const cast = [0, 0, 0];
  let sum = 0;
  for (let k = 0; k < 5; k++) {
    const wave = 0.5 + 0.5 * Math.sin(chase - k * 1.2566);
    const on = 0.05 + 0.95 * Math.min(1, Math.max(0, (wave - 0.3) / 0.42));
    for (let c = 0; c < 3; c++) cast[c] += STRINGS[k][c] * on;
    sum += on;
  }
  // keep it dim and a little sickly: pull toward grey, normalise by how many are lit
  const grey = (cast[0] + cast[1] + cast[2]) / 3;
  for (let c = 0; c < 3; c++) cast[c] = (0.72 * cast[c] + 0.28 * grey) / Math.max(sum, 1) * 1.5;
  return { gain, chase, cast };
}
