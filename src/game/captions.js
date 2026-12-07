// Captions: the sounds that tell you something, as words, with where they are.
//
// The sound engine says what is being heard (sound.onCue), whether or not there is any audio; the
// sounds that matter carry a caption (`cap` in SOUNDS, src/game/sound.js). Each becomes one lower-case
// line down the left of the screen: what it is, then where it is from the way you are facing
// (ahead, behind, left, right) and how far (close, far). A sound that keeps coming (footsteps) keeps
// its one line and only moves; a sound that runs on (the blade dragging) stays while it is heard.
// Nothing here knows any rule: it is told a sound and a place, like your ears are.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const CAPS = { life: 2.6, fade: 0.35, max: 4, near: 3.5, far: 12, linger: 0.8 };

// where a point is from where you stand and the way you face. fwd: unit, flat or not. -> "behind, close" | "left" | ""
export function whereFrom(pos, ear, fwd, cap = "") {
  if (!pos || !ear) return "";
  const dx = pos.x - ear.x, dz = pos.z - ear.z, d = Math.hypot(dx, dz);
  if (d < 0.9) return "";                                           // it is on you: there is no direction to give
  const fl = Math.hypot(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl;
  const along = (dx * fx + dz * fz) / d, side = (dx * -fz + dz * fx) / d;      // (your right is forward turned a quarter clockwise, seen from above)
  const dir = along > 0.64 ? "ahead" : along < -0.64 ? "behind" : side > 0 ? "right" : "left";
  const how = /far|close/.test(cap) ? "" : d < CAPS.near ? "close" : d > CAPS.far ? "far" : "";     // (some captions already say how far)
  return how ? `${dir}, ${how}` : dir;
}

// o: { on() -> bool (the option), ear() -> {x,y,z}, forward(out) -> {x,y,z} }
export function createCaptions(o) {
  const root = document.createElement("div"); root.id = "c-caps"; document.body.appendChild(root);
  const lines = new Map();                                           // sound name -> { el, cap, pos, t, loop, w }
  const _f = { x: 0, y: 0, z: -1 };
  const where = (l) => whereFrom(l.pos, o.ear?.(), o.forward?.(_f) ?? _f, l.cap);
  function paint(l) { const w = where(l); if (w !== l.w || !l.drawn) { l.w = w; l.drawn = true; l.el.innerHTML = l.cap + (w ? `<i>${w}</i>` : ""); } }
  function drop(name) { const l = lines.get(name); if (l) { l.el.remove(); lines.delete(name); } }
  function cue(c) {
    if (!c?.cap || !o.on()) return;
    let l = lines.get(c.name);
    if (c.loop && c.on === false) { if (l) { l.loop = false; l.t = Math.min(l.t, CAPS.linger); } return; }
    if (!l) {
      // room for one more: the oldest that is not still sounding goes
      if (lines.size >= CAPS.max) { const old = [...lines.entries()].filter(([, v]) => !v.loop).sort((a, b) => a[1].t - b[1].t)[0] ?? [...lines.entries()][0]; drop(old[0]); }
      l = { el: document.createElement("p"), cap: c.cap, pos: null, t: 0, loop: false, w: "", drawn: false, age: 0 };
      root.prepend(l.el); lines.set(c.name, l);
      requestAnimationFrame(() => l.el.classList.add("on")); l.pending = true;
    }
    l.cap = c.cap; l.pos = c.pos ?? null; l.loop = !!c.loop; l.t = c.loop ? Infinity : CAPS.life; l.drawn = false;
    if (!l.pending) l.el.classList.add("on");              // (heard again while it was fading out: it is back, not a line that holds its place unseen)
    paint(l);
  }
  // once a frame (seconds): lines fade when they have been read; where a sound is follows you turning
  function update(dt) {
    if (!lines.size) return;
    if (!o.on()) { clear(); return; }
    for (const [name, l] of lines) {
      l.age += dt; if (l.pending && l.age > 0.03) { l.pending = false; l.el.classList.add("on"); }
      if (l.t !== Infinity) l.t -= dt;
      if (l.t <= 0) { drop(name); continue; }
      if (l.t < CAPS.fade) l.el.classList.remove("on");
      paint(l);
    }
  }
  function clear() { for (const name of [...lines.keys()]) drop(name); }
  return { cue, update, clear, root, lines, text: () => [...lines.values()].reverse().map((l) => l.el.textContent) };      // newest first
}
