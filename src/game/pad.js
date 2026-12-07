// A controller, through the Gamepad API: the sticks, the buttons and the motors.
//
// It plays the game by pressing the game's own keys: the buttons go into the same `keys` set and
// through the same onKey() that the keyboard uses, so no rule knows there is a pad. Only the two
// things a keyboard cannot do are its own: how far the left stick is pushed (a little of it is a
// sneak), and the right stick turning your head at a rate.
//
//   left stick     walk. Under PAD.sneakBand of its travel it is a sneak: slow, and quiet
//   right stick    look (PAD.curve: small movements are fine ones)
//   bottom (A / cross)      use; in a menu, choose          left (X / square)   use, as well
//   right (B / circle)      sneak (hold, or toggle);        in a menu, back; in the restroom, leave
//   top (Y / triangle)      your phone, held                view / share: the phone too
//   right trigger, or pressing the left stick    run (hold, or toggle)
//   menu / options          pause
//   d-pad, left stick       move through a menu
//
// Rumble (dual-rumble where the browser has it, a single pulse where it has only that) follows what
// the sound engine says is being heard: your heart, his footfalls by how far off they are, the blade.
// Nothing here throws when there is no pad, when one is pulled out, or when a browser has no motors.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const PAD = {
  dead: 0.17,             // of the stick's travel: nothing happens inside this (worn sticks do not sit at zero)
  sneakBand: 0.58,        // of the left stick's travel (after the dead zone): below it you creep
  yaw: 2.9, pitch: 2.0,   // radians a second with the right stick hard over, at "controller look" 1
  curve: 1.9,             // the stick's response: its travel to this power
  repeat: [0.4, 0.14],    // a held direction in a menu: seconds before it repeats, and between repeats
  moveMin: 0.1,           // of the left stick's travel (after the dead zone): less than this does not walk you (a worn stick resting just past the dead zone crept you along at sneak speed, even with the keyboard in your hands)
  wake: 0.3,              // a stick has to move this far (past the dead zone) to count as "the pad is in your hands now"
};
// standard-mapping button numbers
const B = { use: 0, back: 1, use2: 2, phone: 3, lb: 4, rb: 5, lt: 6, run: 7, view: 8, pause: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };

// what each sound is to your hands: [strong motor, weak motor, milliseconds]; a function gets the cue and how far off it is
const FEEL = {
  heart_lub: (c) => { const k = clamp((c.gain - 0.2) * 1.3, 0, 0.5); return k > 0.04 ? [0, k, 70] : null; },
  heart_dub: (c) => { const k = clamp((c.gain - 0.2) * 0.9, 0, 0.35); return k > 0.04 ? [0, k, 50] : null; },
  bill_step: (c, d) => { const k = clamp(1.05 / (1 + (d / 3.2) ** 2), 0, 0.85); return k > 0.05 ? [k, k * 0.35, 110] : null; },
  stir_step: () => [0.1, 0, 70],
  bill_whoosh: () => [0.2, 0.65, 130],
  bill_thud: (c, d) => [clamp(0.9 / (1 + (d / 2.5) ** 2), 0.15, 0.8), 0.3, 170],
  bill_hit: () => [1, 1, 450],
  sting: () => [0.85, 0.6, 380],
  and_closer: (c) => { const k = clamp(c.gain / 1.5, 0.2, 1); return [0.4 * k, 0.6 * k, 190]; },
  flush: () => [0.28, 0.4, 1300],
  knock: () => [0.2, 0.35, 90],
  door_close: () => [0.3, 0.1, 70],
  bag_drop: () => [0.35, 0.15, 90],
};

// o: { keys: Set, onKey(code), opts, device(kind), ear?() -> {x,y,z}, getPads?() -> the pads (tests hand in fakes) }
export function createPad(o) {
  const S = {
    pad: null, kind: "xbox", id: "", move: { x: 0, y: 0, m: 0 }, look: { x: 0, y: 0 }, was: [], mine: new Set(),
    nav: { dir: null, t: 0 }, sneakOn: false, runOn: false, rumble: { until: 0, mag: 0 }, sent: [],
  };
  const pads = () => { try { return (o.getPads ? o.getPads() : navigator.getGamepads?.()) ?? []; } catch { return []; } };
  // a stick as it means to be read: nothing inside the dead zone, the rest stretched back to 0..1
  function stick(x, y) {
    x = Number.isFinite(x) ? x : 0; y = Number.isFinite(y) ? y : 0;
    const m = Math.hypot(x, y); if (m < PAD.dead) return { x: 0, y: 0, m: 0 };
    const k = clamp((m - PAD.dead) / (1 - PAD.dead), 0, 1) / m;
    return { x: x * k, y: y * k, m: clamp((m - PAD.dead) / (1 - PAD.dead), 0, 1) };
  }
  const down = (p, i) => { const b = p.buttons?.[i]; return !!b && (b.pressed || b.value > 0.5); };
  // the keys this pad is holding down: only ever what it put there itself
  function hold(want) {
    for (const c of S.mine) if (!want.has(c)) o.keys.delete(c);
    for (const c of want) if (!S.mine.has(c)) o.keys.add(c);
    S.mine = want;
  }
  function release() { hold(new Set()); S.move = { x: 0, y: 0, m: 0 }; S.look = { x: 0, y: 0 }; S.sneakOn = false; S.runOn = false; S.nav.dir = null; S.lastDir = null; S.inMenu = false; S.runMoved = false; }

  // once a frame. g: { menu (a menu or card is up), walking (you have a body: play or free roam), inside (the restroom) }
  function poll(dt, g) {
    // which pad: the one in use, unless another is the one being touched (a second pad lying idle at the front of the
    // list used to be the only one read)
    const list = [...pads()].filter((q) => q && q.connected !== false && q.buttons?.length);
    const busy = (q) => q.buttons.some((b) => b && (b.pressed || b.value > 0.5)) || Math.hypot(+q.axes?.[0] || 0, +q.axes?.[1] || 0) > 0.5 || Math.hypot(+q.axes?.[2] || 0, +q.axes?.[3] || 0) > 0.5;
    let p = list.find((q) => q === S.pad || (S.pad && q.index === S.pad.index && q.id === S.pad.id)) ?? list[0];
    // (touched = it was at rest and now is not. A device that is never at rest, pedals or a throttle, is never "touched".)
    S.busy ??= new Map();
    for (const q of list) {
      const key = (q.index ?? 0) + "|" + (q.id ?? ""), b = busy(q), was = S.busy.get(key);
      if (was === false && b && q !== p && p && !busy(p)) p = q;
      S.busy.set(key, b);
    }
    if (!p) { if (S.pad) { S.pad = null; release(); } return false; }
    if (p.id !== S.id) { S.id = p.id ?? ""; S.kind = /054c|dualsense|dualshock|playstation|wireless controller/i.test(S.id) ? "ps" : "xbox"; S.was = []; }
    S.pad = p;
    const L = stick(p.axes?.[0], p.axes?.[1]), R = stick(p.axes?.[2], p.axes?.[3]);
    const now = Array.from({ length: 16 }, (_, i) => down(p, i)), edge = (i) => now[i] && !S.was[i];
    if (now.some((v, i) => v && !S.was[i]) || L.m > PAD.wake || R.m > PAD.wake) o.device?.("pad");
    const want = new Set();
    // which way the stick or the d-pad points, as a menu would read it (worked out in the night too: see below)
    const dir = now[B.up] || L.y < -0.6 ? "ArrowUp" : now[B.down] || L.y > 0.6 ? "ArrowDown" : now[B.left] || L.x < -0.6 ? "ArrowLeft" : now[B.right] || L.x > 0.6 ? "ArrowRight" : null;
    if (g.menu || !g.walking) {
      // a menu, a card, a scene: the pad moves through it and chooses
      S.move = { x: 0, y: 0, m: 0 }; S.look = { x: 0, y: 0 }; S.sneakOn = false; S.runOn = false;
      // A direction that was already held on the frame before the menu came up (the stick pushed forward, walking) is
      // not a move in the menu and does not repeat into one: it took "go on" round to "give up". It has to come back to
      // the middle first. A direction pressed as the menu opens, or after, is a move.
      // (Only an open menu is moved through. While he has you, or in the intro, there is none: a direction pushed then
      // is "already held" when the card comes up, like one held from walking.)
      if (!g.menu) { S.inMenu = false; S.nav.dir = null; }
      else {
        if (!S.inMenu) { S.inMenu = true; if (dir && dir === S.lastDir) { S.nav.dir = dir; S.nav.t = Infinity; } else S.nav.dir = null; }
        if (dir !== S.nav.dir) { S.nav.dir = dir; S.nav.t = PAD.repeat[0]; if (dir) o.onKey(dir); }
        else if (dir) { S.nav.t -= dt; if (S.nav.t <= 0) { S.nav.t = PAD.repeat[1]; o.onKey(dir); } }
      }
      if (edge(B.use) || edge(B.use2)) o.onKey("Enter");
      if (edge(B.back) || edge(B.pause)) o.onKey("Escape");
    } else {
      S.nav.dir = null; S.inMenu = false;
      S.move = L.m >= PAD.moveMin ? L : { x: 0, y: 0, m: 0 }; S.look = R;
      if (now[B.use] || now[B.use2]) want.add("KeyE");
      if (edge(B.use) || edge(B.use2)) o.onKey("KeyE");
      if (now[B.phone] || now[B.view]) want.add("Tab");
      if (edge(B.pause)) o.onKey("Escape");
      // run: the trigger, or the stick pressed in. Toggled, it lets go when you stop.
      const runBtn = now[B.run] || now[B.ls], runEdge = edge(B.run) || edge(B.ls);
      if (o.opts.run === "toggle") {
        if (runEdge) { S.runOn = !S.runOn; S.runMoved = false; }
        if (S.runOn && S.move.m > 0) S.runMoved = true;
        if (S.runOn && S.runMoved && S.move.m === 0) { S.runOn = false; S.runMoved = false; }
      } else S.runOn = runBtn;
      // sneak: the button, or only a little of the stick
      if (g.inside) { if (now[B.back]) want.add("KeyS"); S.sneakOn = false; }                 // (in there, the same button is "leave")
      else if (o.opts.sneak === "toggle") { if (edge(B.back)) S.sneakOn = !S.sneakOn; } else S.sneakOn = now[B.back];
      if (S.runOn) { want.add("ShiftLeft"); S.sneakOn = o.opts.sneak === "toggle" ? false : S.sneakOn; }
      else if (S.sneakOn || (S.move.m > 0 && S.move.m < PAD.sneakBand)) want.add("Space");
    }
    hold(want);
    S.was = now; S.lastDir = dir;
    return true;
  }
  // how far the right stick turns your head this frame (radians): [yaw, pitch]
  function turn(dt) {
    const R = S.look; if (!R.x && !R.y) return [0, 0];
    const m = Math.hypot(R.x, R.y), k = Math.pow(clamp(m, 0, 1), PAD.curve) / (m || 1) * (o.opts.stick ?? 1) * dt;
    return [-R.x * k * PAD.yaw, -R.y * k * PAD.pitch * (o.opts.invert ? -1 : 1)];
  }

  // strong, weak 0..1; ms. A weaker thing does not cut a stronger one short.
  function rumble(strong, weak, ms) {
    const p = S.pad, t = performance.now(), mag = Math.max(strong, weak);
    if (!p || !o.opts.rumble || mag <= 0.01) return false;
    if (t < S.rumble.until && mag < S.rumble.mag * 0.8) return false;
    S.rumble.until = t + ms; S.rumble.mag = mag;
    try {
      const a = p.vibrationActuator;
      if (a?.playEffect) { const r = a.playEffect("dual-rumble", { startDelay: 0, duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }); r?.catch?.(() => {}); }
      else if (p.hapticActuators?.[0]?.pulse) { const r = p.hapticActuators[0].pulse(clamp(mag, 0, 1), ms); r?.catch?.(() => {}); }
      else return false;
    } catch { return false; }
    S.sent.push([strong, weak, ms]); if (S.sent.length > 40) S.sent.shift();
    return true;
  }
  // a sound, as the engine tells it (sound.onCue): what your hands get of it
  function onCue(c) {
    const f = FEEL[c.name]; if (!f || !S.pad || !o.opts.rumble || c.on === false) return false;
    const e = o.ear?.(), d = c.pos && e ? Math.hypot(c.pos.x - e.x, (c.pos.y ?? e.y) - e.y, c.pos.z - e.z) : 0;
    const r = f(c, d); return r ? rumble(r[0], r[1], r[2]) : false;
  }

  return { poll, turn, rumble, onCue, release, state: S, get connected() { return !!S.pad; }, get kind() { return S.kind; } };
}
