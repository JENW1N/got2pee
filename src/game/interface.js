// Everything between the player and the game that is not a menu (src/game/front.js has those):
//
//   which device is in your hands (keys and mouse, or a controller), and the prompts, the key legend
//   and "how to play" saying the right buttons for it;
//   the controller itself (src/game/pad.js) and its rumble;
//   captions (src/game/captions.js);
//   the options that live out here (brightness, reduce motion, captions, the controller's);
//   the mouse when the browser will not hand it over: one quiet line saying to hold and drag;
//   the night pausing itself when the window goes away, and the sound coming back when it returns;
//   the first-run cards.
//
// It is made once, by src/main.js, after the game. It reads the game (game.mode, game.front,
// game.opts, game.sound) and presses its keys; it knows no rule.
import { createPad } from "./pad.js";
import { createCaptions } from "./captions.js";
import { KEYS, keyName } from "./front.js";

// what the game's key boxes say when a controller is in your hands (the key written in the box -> the button)
const GLYPH = {
  xbox: { e: "a", s: "b", tab: "y", esc: "menu", shift: "rt", space: "b" },
  ps: { e: "✕", s: "○", tab: "△", esc: "options", shift: "r2", space: "○" },
};
// ...and when the keys have been given to other things (options / controls / keys), what the boxes say then: the box
// the game writes ("e", "s", "shift"...) -> the action it stands for -> the key that action has now
const BOX = { e: "use", s: "back", tab: "phone", shift: "run", space: "sneak", w: "forward", a: "left", d: "right" };
const legendFor = (g) => `<b>stick</b> move &nbsp; <b>${g.shift}</b> run &nbsp; <b>${g.space}</b> sneak &nbsp; <b>${g.e}</b> use &nbsp; <b>${g.tab}</b> phone &nbsp; <b>${g.esc}</b> pause`;
const DRAG_LINE = "hold the mouse button and drag to look. the arrow keys turn my head too.";
const ARROWS = { yaw: 1.9, pitch: 1.3 };      // radians a second: the arrow keys look, for when the mouse cannot (and for anyone who would rather)

// o: { game, camera, keys, film, canvas, turn(yaw, pitch), lockInfo() -> { asked, locked, refused }, setBright(v), setCalm(on), getPads? }
export function createInterface(o) {
  const { game, keys } = o, opts = game.opts, sound = game.sound;
  const I = { device: "keys", keyLegend: null, drag: false, dragSaid: 0, dragT: 0, lastYaw: null, hiddenPause: false, human: -1e9 };
  // which way the camera faces, from its own rotation (its matrices are only as fresh as the last drawn frame)
  const facing = (out) => { const q = o.camera.quaternion; out.x = -2 * (q.x * q.z + q.w * q.y); out.y = -2 * (q.y * q.z - q.w * q.x); out.z = -(1 - 2 * (q.x * q.x + q.y * q.y)); return out; };

  // ------------------------------------------------------------ which device, and what the boxes say
  const glyphs = () => GLYPH[pad.kind === "ps" ? "ps" : "xbox"];
  function relabel() {
    const g = glyphs(), onPad = I.device === "pad";
    for (const k of document.querySelectorAll("#g-prompt kbd")) {
      if (!k.dataset.k) k.dataset.k = k.textContent.trim().toLowerCase();
      const want = onPad ? (g[k.dataset.k] ?? k.dataset.k) : BOX[k.dataset.k] && opts.keys ? keyName(opts.keys[BOX[k.dataset.k]]) : k.dataset.k;
      if (k.textContent !== want) k.textContent = want;
    }
    const hud = document.getElementById("hud"); if (!hud) return;
    const html = hud.innerHTML, isPad = html.includes("<b>stick</b> move"), isKeys = !isPad && html.includes("</b> move") && html.includes("phone");
    // the legend for the keys you have (with the keys as they came, this is letter for letter what the game writes)
    const kn = (a) => keyName(opts.keys[a]), same = !opts.keys || Object.keys(KEYS).every((a) => opts.keys[a] === KEYS[a]);
    const mine = `<b>${same ? "wasd" : ["forward", "left", "back", "right"].map(kn).join(" ")}</b> move &nbsp; <b>${same ? "shift" : kn("run")}</b> run &nbsp; <b>${same ? "space" : kn("sneak")}</b> sneak &nbsp; <b>${same ? "e" : kn("use")}</b> use &nbsp; <b>${same ? "tab" : kn("phone")}</b> phone &nbsp; <b>esc</b> pause`;
    if (isKeys) I.keyLegend = mine;
    if (onPad && isKeys) hud.innerHTML = legendFor(g);
    else if (!onPad && isPad && I.keyLegend) hud.innerHTML = I.keyLegend;
    else if (onPad && isPad && html !== legendFor(g)) hud.innerHTML = legendFor(g);
    else if (!onPad && isKeys && html !== mine) hud.innerHTML = mine;
  }
  function setDevice(kind) {
    if (kind === I.device) return;
    I.device = kind; document.body.dataset.input = kind;
    relabel(); game.front.refresh();
  }
  document.body.dataset.input = "keys";
  // the game writes its prompts and its legend whenever it likes: whatever it writes is put into the right buttons
  const watch = new MutationObserver(relabel);
  for (const id of ["g-prompt", "hud"]) { const n = document.getElementById(id); if (n) watch.observe(n, { childList: true, subtree: true, characterData: true }); }
  // (human: when a real hand last touched anything. A script pressing keys is not a person who has walked away.)
  // (...and a hand on the keys or the mouse is what a browser needs to let the sound start, if it was holding it back:
  // a night begun from a controller alone could stay silent)
  const touched = (e) => { if (e.isTrusted) { I.human = performance.now(); try { if (sound.context?.state === "suspended") sound.context.resume?.(); } catch { /* fine */ } } };
  addEventListener("keydown", (e) => { touched(e); setDevice("keys"); }, true);
  addEventListener("mousedown", (e) => { touched(e); setDevice("keys"); }, true);
  addEventListener("mousemove", (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) { touched(e); setDevice("keys"); } }, true);

  // ------------------------------------------------------------ the controller
  const pad = createPad({ keys, onKey: (code) => game.onKey(code), opts, device: (k) => { I.human = performance.now(); setDevice(k); }, ear: () => o.camera.position, getPads: o.getPads });      // (your ears are where your eyes are, with or without any audio)
  // ------------------------------------------------------------ captions
  const _fwd = { x: 0, y: 0, z: -1 };
  const captions = createCaptions({ on: () => !!opts.captions, ear: () => o.camera.position, forward: facing });
  sound.onCue?.((c) => { captions.cue(c); if (I.device === "pad") pad.onCue(c); });

  // ------------------------------------------------------------ options that take effect out here
  function apply(name) {
    if (name === "bright") o.setBright?.(opts.bright);
    else if (name === "calm") o.setCalm?.(opts.calm);
    else if (name === "captions") { if (!opts.captions) captions.clear(); else sound.recue?.(); }
    else if (name === "keys") relabel();
    else if (name === "rumble") { if (opts.rumble && I.device === "pad") pad.rumble(0.25, 0.4, 140); }      // (so you can feel what you turned on)
  }
  o.setBright?.(opts.bright); o.setCalm?.(opts.calm);

  // ------------------------------------------------------------ the mouse the browser would not give
  // An embedded pane refuses pointer lock. Looking still works, by holding the button and dragging, but
  // nothing on the screen says so: one quiet line does, in play, and only when the lock really was refused.
  function setDrag(on) {
    if (on === I.drag) return;
    I.drag = on; document.body.classList.toggle("drag", on);
    if (!on) I.dragSaid = 0;
  }
  function watchLock(dt) {
    const L = o.lockInfo?.(); if (!L) return;
    if (L.locked) { setDrag(false); return; }
    if (L.refused || (L.asked && performance.now() - L.asked > 700 && game.wantsMouse)) setDrag(true);
    if (!I.drag || game.mode !== "play" || game.paused || game.front.open) { I.dragT = 0; I.lastYaw = null; return; }
    // say it once you are standing in the night, and again if you still have not turned your head
    I.dragT += dt;
    const f = facing(_fwd), yaw = Math.atan2(f.x, f.z);
    if (I.lastYaw === null) I.lastYaw = yaw;
    const turned = Math.abs(Math.atan2(Math.sin(yaw - I.lastYaw), Math.cos(yaw - I.lastYaw))) > 0.2;
    if (turned) { I.dragSaid = 3; return; }
    if ((I.dragSaid === 0 && I.dragT > 1.2) || (I.dragSaid === 1 && I.dragT > 14) || (I.dragSaid === 2 && I.dragT > 40)) {
      if (game.hint?.(DRAG_LINE, 6, null, 1) !== false) I.dragSaid++;
    }
  }

  // ------------------------------------------------------------ the window going away, and coming back
  // (only for a person: someone was at the controls in the last two minutes. An automated run is not paused under its own feet.)
  // (gone during the intro, when there is nothing to pause: remembered, and the night is paused as it starts if you are still away)
  function away() {
    const person = performance.now() - I.human < 120000;
    if (game.mode === "play" && !game.paused && person) { game.pause(); I.hiddenPause = true; }
    else if (game.mode === "intro" && person) I.wentAway = true;
    pad.release();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) away();
    else { try { if (sound.context && sound.context.state !== "running") sound.context.resume?.(); } catch { /* it will come back with the next click */ } }
  });
  addEventListener("blur", away);
  addEventListener("focus", () => { I.wentAway = false; try { if (sound.context && sound.context.state === "suspended") sound.context.resume?.(); } catch { /* fine */ } });
  function fullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else { const r = document.documentElement.requestFullscreen?.({ navigationUI: "hide" }); r?.catch?.(() => {}); }
    } catch { /* an embedded pane says no */ }
  }

  // ------------------------------------------------------------ once a frame
  function update(dt) {
    if (o.gone?.()) return;      // the picture is gone and the night with it: a controller's buttons are not for it either (the keys already are not)
    dt = Math.min(Math.max(dt, 0), 0.1);
    const menu = game.front.open, walking = (game.mode === "play" && !game.paused) || game.mode === "free", hadPad = pad.connected;
    if (pad.poll(dt, { menu, walking, inside: !!game.errands?.inside })) {
      if (walking && !menu && game.canLook) { const [yaw, pitch] = pad.turn(dt); if (yaw || pitch) o.turn(yaw, pitch); }
    }
    // the controller you were playing on has gone (pulled out, or its battery): the night waits for you, and says why.
    // If it went while there was nothing to pause (the intro, a card), that is remembered until there is.
    else if (hadPad && I.device === "pad") I.padGone = true;
    if (pad.connected || I.device !== "pad") I.padGone = false;
    if (I.padGone && game.mode === "play" && !game.paused) { I.padGone = false; game.pause("the controller has gone. the keys still work."); }
    if (I.wentAway && game.mode !== "intro") { const gone = game.mode === "play" && !game.paused && (document.hidden || !document.hasFocus()); I.wentAway = false; if (gone) { game.pause(); I.hiddenPause = true; } }
    // the arrow keys turn your head (they do nothing else in the night; under a menu they are the menu's)
    if (walking && !menu && game.canLook) {
      const yaw = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0), pitch = (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0);
      if (yaw || pitch) o.turn(yaw * ARROWS.yaw * dt, pitch * ARROWS.pitch * dt * (opts.invert ? -1 : 1));
    }
    captions.update(dt);
    watchLock(dt);
  }
  let last = performance.now();
  (function loop() { const t = performance.now(); update((t - last) / 1000); last = t; requestAnimationFrame(loop); })();

  // the first time anyone opens the game: brightness, then one quiet card (src/game/front.js)
  game.front.firstRun?.();

  return {
    update, apply, pad, captions, state: I, relabel, setDevice, fullscreen,
    get device() { return I.device; },
    get padKind() { return pad.kind; },
    get drag() { return I.drag; },
  };
}
