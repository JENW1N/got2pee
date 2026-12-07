// The front end: the first-run cards, the title, the menus, the options, the records, the cards a night
// ends on, and the credits.
//
// One column of small red type down the left of the screen, over whatever the camera is looking at
// (the room at night, held, on the title; the frozen night when paused; black after an ending).
// Mouse, keyboard and controller all work: up / down (or w / s, the d-pad, the left stick), enter (or
// space, e, the pad's bottom button), left / right for a slider, esc (or the pad's right button) to go
// back. Styles are in index.html (#f-...).
//
// Options live in localStorage and are applied through api.apply(name), so the game owns what they do.
// The key has not changed since the first four options: an older save simply lacks the newer ones, and
// they take their defaults (that is the whole migration).
import { asset } from "../asset.js";
import { ACHIEVEMENTS } from "./records.js";

const KEY = "gottap.options.v1";
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const QUALITY = ["auto", "low", "medium", "high"];                 // the picture: src/film.js setQuality
export const TEXT = ["normal", "large", "larger"];                       // text size: index.html --text (1, 1.25, 1.5)
export const DEFAULTS = {
  sound: true, bob: true, sens: 1, quality: "auto",                       // (the first four, as they have always been)
  volume: 1,              // 0..1: how loud the whole game is
  captions: false,        // the sounds that tell you something, as words
  fov: 72,                // degrees, vertical: what the camera has when nothing is pulling it
  invert: false,          // look: up is down
  sneak: "hold", run: "hold",      // or "toggle"
  rumble: true,           // a controller's motors
  calm: false,            // reduce motion: no head bob, the picture's jolts and streaks turned down
  bright: 1,              // the brightness card: a gain on the night's picture (never on lights-on)
  clear: false,           // readable text: the writing in a pale ink instead of the night's red (for eyes that lose red on black)
  text: "normal",         // text size: everything written, a quarter or a half bigger (TEXT)
  stick: 1,               // a controller's look speed
  seen: false,            // the first-run cards have been through once
  raw: false,             // raw mouse: ask the browser for the mouse without the system's pointer acceleration (src/main.js lock)
  told: false,            // ...and the one that says what the game does to your eyes and ears (it came later: someone who had `seen` before it gets it once)
  keys: null,             // which key does what (KEYS below): filled in by cleanOptions, so it is never null in use
};
// What a key can be given to, and the key it has until you say otherwise (a key is named by where it is on the board, not
// by the letter printed on it, so these are right on any layout). The rest of the game only ever hears the default: the
// key you press is turned into it on the way in (src/main.js).
export const KEYS = { forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", run: "ShiftLeft", sneak: "Space", use: "KeyE", phone: "Tab" };
export const KEY_LABELS = { forward: "forward", back: "back", left: "left", right: "right", run: "run", sneak: "sneak", use: "use", phone: "phone" };
const NAMED = { Space: "space", Tab: "tab", ShiftLeft: "shift", ShiftRight: "right shift", ControlLeft: "ctrl", ControlRight: "right ctrl", AltLeft: "alt", AltRight: "right alt",
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "enter", Backspace: "backspace", CapsLock: "caps", Backquote: "`", Minus: "-", Equal: "=",
  BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\" };
// what to call a key in a prompt
export const keyName = (code) => NAMED[code] ?? (/^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : /^Digit\d$/.test(code) ? code[5] : /^Numpad/.test(code) ? "num " + code.slice(6).toLowerCase() : String(code).toLowerCase());
const NOT_FOR_BINDING = new Set(["Escape", "MetaLeft", "MetaRight", "ContextMenu", "PrintScreen", "F5", "F11", "F12"]);
export const RANGE = { sens: [0.3, 2.5], stick: [0.3, 2.5], volume: [0, 1], fov: [60, 90], bright: [0.6, 1.8] };
const BOOLS = ["sound", "bob", "captions", "invert", "rumble", "calm", "seen", "clear", "told", "raw"], MODES = ["hold", "toggle"];
// whatever is in storage, made safe: anything missing or wrong is the default
export function cleanOptions(s) {
  const o = { ...DEFAULTS };
  if (!s || typeof s !== "object") { o.keys = { ...KEYS }; return o; }
  for (const k of BOOLS) if (typeof s[k] === "boolean") o[k] = s[k];
  for (const k of Object.keys(RANGE)) if ((typeof s[k] === "number" || (typeof s[k] === "string" && s[k].trim() !== "")) && Number.isFinite(+s[k])) o[k] = clamp(+s[k], RANGE[k][0], RANGE[k][1]);
  if (QUALITY.includes(s.quality)) o.quality = s.quality;
  if (TEXT.includes(s.text)) o.text = s.text;
  if (MODES.includes(s.sneak)) o.sneak = s.sneak;
  if (MODES.includes(s.run)) o.run = s.run;
  // the keys: each action has exactly one, a name the browser could have given, and no two the same (a bad set is the default set)
  o.keys = { ...KEYS };
  if (s.keys && typeof s.keys === "object") {
    const k = {}; for (const a of Object.keys(KEYS)) k[a] = typeof s.keys[a] === "string" && /^[A-Za-z0-9]{1,24}$/.test(s.keys[a]) && !NOT_FOR_BINDING.has(s.keys[a]) ? s.keys[a] : KEYS[a];
    if (new Set(Object.values(k)).size === Object.keys(KEYS).length) o.keys = k;
  }
  return o;
}
// What the machine has already been told about whoever is using it stands in for a choice that has not been made here
// yet: "reduce motion" in the system's own settings turns ours on, and "more contrast" turns readable text on. Only
// until the option has been stored once: after that it is what was chosen in the game. (asks: a media query -> bool;
// the tests hand one in.)
const asksSystem = (q) => { try { return !!globalThis.matchMedia?.(q).matches; } catch { return false; } };
export function loadOptions(asks = asksSystem) {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { s = null; }      // no storage: the defaults
  const o = cleanOptions(s), had = s && typeof s === "object" ? s : {};
  if (!("calm" in had) && asks("(prefers-reduced-motion: reduce)")) o.calm = true;
  if (!("clear" in had) && asks("(prefers-contrast: more)")) o.clear = true;
  return o;
}
export function saveOptions(o) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = k in RANGE ? +(+o[k]).toFixed(2) : o[k];
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* not the game's problem */ }
}

const esc = (s) => String(s).replace(/&(?!\w+;|#\d+;)/g, "&amp;").replace(/</g, "&lt;");
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
// The two marks on the brightness card, as the screen will show them: a dark red of the night's own
// kind, through the same gain the picture gets. `a` is meant to be only just there; `b` is meant to be lost.
const MARK = { a: 0.0036, b: 0.0011, tint: [1, 0.2, 0.17] };
const toDisplay = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export const markColour = (which, bright) => "rgb(" + MARK.tint.map((t) => Math.round(255 * clamp(toDisplay(MARK[which] * t * bright), 0, 1))).join(",") + ")";

// what the buttons are called on the pad in your hands (src/game/pad.js says which kind it is)
// what the nights are called, in the order they come (after the last, every night is "another night")
export const NIGHT_NAMES = ["the first night", "the next night", "the night after that", "another night"];
export const PAD_NAMES = {
  xbox: { use: "a", back: "b", phone: "y", run: "rt", pause: "menu", move: "left stick", look: "right stick" },
  ps: { use: "&#10005;", back: "&#9675;", phone: "&#9651;", run: "r2", pause: "options", move: "left stick", look: "right stick" },
};

// api: { opts, apply(name), ready() -> bool, loads() -> [{ name, done, failed?, loaded?, total? }], begin(), free(), resume(),
//        toTitle(), again(), sound?(name), creditsCard? (seconds), device?() -> "keys" | "pad", padKind?() -> "xbox" | "ps",
//        records?() -> what is kept between sessions (src/game/records.js `data`) | null, fullscreen?() }
export function createFront(api) {
  const root = document.createElement("div"); root.id = "f-root";
  root.innerHTML = '<div id="f-big"></div><div id="f-col"><div id="f-mark"></div><h1 id="f-title"></h1><div id="f-sub"></div><div id="f-body"></div><ul id="f-items"></ul><div id="f-foot"></div></div>';
  document.body.appendChild(root);
  const $ = (id) => root.querySelector("#" + id);
  const el = { big: $("f-big"), col: $("f-col"), mark: $("f-mark"), title: $("f-title"), sub: $("f-sub"), body: $("f-body"), items: $("f-items"), foot: $("f-foot") };
  const F = { screen: null, base: "title", baseData: null, stack: [], sel: 0, items: [], data: null, shownAt: 0, guard: 0, ct: 0, card: -1, lt: 0, binding: null };
  const opts = api.opts;
  const bar = (k) => { const n = Math.round(clamp(k, 0, 1) * 10); return "<i>" + "&#9644;".repeat(n) + "</i><u>" + "&#9644;".repeat(10 - n) + "</u>"; };
  const set = (name, v) => { opts[name] = v; saveOptions(opts); api.apply(name); };
  const pad = () => api.device?.() === "pad";
  const names = () => PAD_NAMES[api.padKind?.() === "ps" ? "ps" : "xbox"];

  // ---- the lines of an options page
  const flip = (name, label, on = "on", off = "off") => ({ label: () => `${label}<b>${opts[name] ? on : off}</b>`, act: () => set(name, !opts[name]), left: () => set(name, !opts[name]), right: () => set(name, !opts[name]) });
  const pick = (name, label, values) => {
    const turn = (d) => set(name, values[(values.indexOf(opts[name]) + d + values.length) % values.length]);
    return { label: () => `${label}<b>${opts[name]}</b>`, act: () => turn(1), left: () => turn(-1), right: () => turn(1) };
  };
  // a slider: left / right step it; choosing it steps it up and wraps (a mouse has no left and right)
  const slide = (name, label, step, show = null) => {
    const [lo, hi] = RANGE[name], to = (v) => set(name, +clamp(v, lo, hi).toFixed(3));
    return { label: () => `${label}<b class="bar">${bar((opts[name] - lo) / (hi - lo))}${show ? `<s>${show(opts[name])}</s>` : ""}</b>`,
      act: () => to(opts[name] >= hi - step / 2 ? lo : opts[name] + step), left: () => to(opts[name] - step), right: () => to(opts[name] + step) };
  };
  const go = (label, screen) => ({ label: () => `${label}<b>&rsaquo;</b>`, act: () => sub(screen) });
  const back = () => ({ label: () => "back", act: goBack });

  const kn = (a) => keyName(opts.keys[a]);
  const HOW_KEYS = () => [
    [["forward", "left", "back", "right"].map(kn).join(" "), "walk"], [kn("run"), "run. it is loud"], [kn("sneak"), "sneak. slow, and quiet"], ["mouse", "look"], [kn("use") + " / click", "use what you are looking at"],
    [kn("phone"), "your phone: the time, and tonight's list"], ["esc", "pause"],
  ];
  const HOW_PAD = () => { const n = names(); return [
    [n.move, "walk. a little of it is a sneak: slow, and quiet"], [n.run, "run. it is loud"], [n.back, "sneak, held"], [n.look, "look"], [n.use, "use what you are looking at"],
    [n.phone, "your phone: the time, and tonight's list"], [n.pause, "pause"],
  ]; };
  const loadLine = (l) => {
    const k = l.done ? 1 : l.total > 0 ? clamp(l.loaded / l.total, 0, 0.99) : 0;
    return `<p class="load ${l.failed ? "failed" : l.done ? "done" : "wait"}"><span>${esc(l.name)}</span><b class="bar">${bar(k)}</b><s>${l.failed ? "failed" : l.done ? "" : l.total > 0 ? Math.floor(k * 100) + "%" : ""}</s></p>`;
  };

  // the name, set as three lines (its look is .g2p in index.html)
  // (the designed title, trailer/logo/final, as an image; the words are kept in the page for whoever reads it as text)
  const NAME = `<span class="g2p-art"><img src="${asset("title/got2pee.png")}" alt="" draggable="false"><span class="g2p-text">GOT 2 PEE</span></span>`;
  const SCREENS = {
    title: () => {
      const loads = api.loads(), bad = loads.filter((l) => l.failed);
      if (bad.length) return {
        mark: "it did not load", title: esc(bad.map((l) => l.name).join(", ")),
        body: "<p>part of the floor never arrived. the connection, or the file.</p><p class=\"dim\">nothing is saved here that you can lose by trying again.</p>",
        items: [{ label: () => "try again", act: () => api.retry ? api.retry() : location.reload() }],
      };
      if (!api.ready()) return {
        big: NAME, sub: "4:07 am. the restroom is at the end of the hall.",
        body: '<p class="dim loadhead">loading</p>' + loads.map(loadLine).join(""), items: [], foot: "",
      };
      const r = api.records?.(), best = r && (r.best ?? r.bestTime ?? null);
      return {
        big: NAME, sub: "4:07 am. the restroom is at the end of the hall.",
        // (once you have been further than the first night, "begin" asks which: the one you have reached is already under your hand)
        items: [{ label: () => "begin", act: () => { const far = Math.min(r?.reached ?? 0, NIGHT_NAMES.length - 1); if (far >= 1 && !api.scripted?.() && api.beginAt) { sub("nights"); F.sel = far; } else api.begin(); } },
          { label: () => "how to play", act: () => sub("how") }, { label: () => "options", act: () => sub("options") }, { label: () => "free roam", act: api.free },
          { label: () => "records", act: () => sub("records") }, { label: () => "credits", act: () => { sub("credits", null); F.guard = 350; } }],      // (the key that chose them must not also end them)
        foot: "headphones. lights off." + (best ? `<span class="best">best night ${esc(typeof best === "number" ? mmss(best) : best)}</span>` : ""),
      };
    },
    // which night: any you have got back to bed from, and the one after
    nights: () => {
      const far = Math.min(api.records?.()?.reached ?? 0, NIGHT_NAMES.length - 1);
      return { mark: "which night", items: [
        ...NIGHT_NAMES.slice(0, far + 1).map((name, level) => ({ label: () => `${name}${level === far ? "<b>go on</b>" : ""}`, act: () => api.beginAt(level) })),
        back(),
      ], foot: "the nights are not the same as each other. the ones after these have to be reached." };
    },
    how: () => ({
      mark: "how to play",
      body: (pad() ? HOW_PAD() : HOW_KEYS()).map(([k, v]) => `<p class="row"><kbd>${k}</kbd>${v}</p>`).join("") +
        '<p class="gap">three things live on this floor at night. one watches. two listen.</p><p>you have to pee. it will not be simple. the night ends when you are back in bed.</p><p class="dim">r turns the lights on. that is for looking at the place, not for getting through it.</p>',
      items: [back()],
    }),
    // what the floor remembers of you (src/game/records.js). Numbers first; then the twelve things there are to earn, each in its place:
    // the ones you have, by name and with their line; the ones you have not, withheld.
    records: () => {
      const r = api.records?.() ?? null, d = r?.deaths ?? {}, n = (x) => (x > 0 ? String(x) : "&mdash;");
      const row = (label, v) => `<p${v === "&mdash;" ? ' class="none"' : ""}><span>${label}</span><b>${v}</b></p>`;
      const have = new Set((r?.earned ?? []).map((a) => a.id)), beds = (r?.washed ?? 0) + (r?.unwashed ?? 0);
      return {
        mark: "records",
        body: '<div class="rec"><div>' + row("nights", n(r?.nights)) + row("back in bed", n(r?.survived)) + row("best night", r?.bestText ? esc(r.bestText) : "&mdash;")
          + row("most in a row", n(r?.longest)) + row("hands washed", beds ? `${r.washed} of ${beds}` : "&mdash;") + '</div><div><p class="head">what got you</p>'
          + row("his eyes", n(d["anderson-stare"])) + row("his hands", n(d["anderson-close"])) + row("the sword", n(d.bill)) + row("the floor", n(d.ethan)) + "</div></div>"
          + `<p class="head">earned &nbsp;${have.size} of ${ACHIEVEMENTS.length}</p><div class="ach">`
          + ACHIEVEMENTS.map((a) => (have.has(a.id) ? `<p><b>${esc(a.name)}</b><span>${esc(a.text)}</span></p>` : '<p class="not"><b>&mdash;</b><span>not yet.</span></p>')).join("") + "</div>",
        items: [back()],
        foot: r?.nights ? "kept on this machine, and nowhere else." : "nothing yet. the restroom is still at the end of the hall.",
      };
    },
    // the four that have always been here, then three doors to the rest
    options: () => ({ mark: "options", items: [
      flip("sound", "sound"), flip("bob", "head bob"),
      slide("sens", "mouse", 0.22),
      pick("quality", "picture", QUALITY),
      go("audio", "audio"), go("display", "display"), go("controls", "controls"), back(),
    ] }),
    audio: () => ({ mark: "options &nbsp;/&nbsp; audio", items: [
      slide("volume", "volume", 0.1, (v) => Math.round(v * 100)),
      flip("captions", "captions"),
      back(),
    ], foot: "captions put the sounds that matter into words, with where they come from." }),
    display: () => ({ mark: "options &nbsp;/&nbsp; display", items: [
      { label: () => `brightness<b>${opts.bright.toFixed(2)} &rsaquo;</b>`, act: () => sub("calibrate") },
      slide("fov", "field of view", 2, (v) => Math.round(v)),
      flip("calm", "reduce motion"),
      flip("clear", "readable text"),
      pick("text", "text size", TEXT),
      { label: () => `fullscreen<b>${document.fullscreenElement ? "on" : "off"}</b>`, act: () => api.fullscreen?.(), left: () => api.fullscreen?.(), right: () => api.fullscreen?.() },
      back(),
    ], foot: "reduce motion stills your head, steadies the lights, and takes the flashes and the jolts down. readable text puts the writing in a pale ink: the red is hard on some eyes." }),
    controls: () => ({ mark: "options &nbsp;/&nbsp; controls", items: [
      flip("invert", "invert look"),
      pick("sneak", "sneak", MODES), pick("run", "run", MODES),
      go("keys", "keys"),
      flip("raw", "raw mouse"),
      slide("stick", "controller look", 0.22),
      flip("rumble", "controller rumble"),
      back(),
    ], foot: (pad() ? "a controller is in your hands." : "a controller works too: plug one in and press anything on it.") + " raw mouse takes the system's pointer acceleration out, where the browser can." }),
    // which key does what: choose a line, then press the key it should have. A key something else has is swapped with it.
    keys: () => ({ mark: "options &nbsp;/&nbsp; controls &nbsp;/&nbsp; keys", items: [
      ...Object.keys(KEYS).map((a) => ({ label: () => `${KEY_LABELS[a]}<b>${F.binding === a ? "press a key" : esc(keyName(opts.keys[a]))}</b>`, act: () => { F.binding = a; } })),
      { label: () => "as they were", act: () => { F.binding = null; set("keys", { ...KEYS }); } },
      back(),
    ], foot: F.binding ? "esc leaves it as it is." : "the mouse looks, and its button uses. esc pauses. those two stay." }),
    // the brightness card: every screen is different in the dark, and this game is nearly all dark
    calibrate: () => ({
      mark: F.data?.first ? "before you start" : "options &nbsp;/&nbsp; display", title: "brightness",
      body: `<div class="cal"><span><i style="background:${markColour("a", opts.bright)}"></i>this one, only just</span><span><i style="background:${markColour("b", opts.bright)}"></i>this one, not at all</span></div>` +
        "<p>turn it until you can only just make out the first mark, and the second is lost in the dark.</p><p class=\"dim\">do it in the room you will play in, with the lights as they will be. left and right change it.</p>",
      items: [slide("bright", "brightness", 0.05, (v) => v.toFixed(2)), { label: () => (F.data?.first ? "that is it" : "back"), act: () => (F.data?.first ? afterBright() : goBack()) }],
    }),
    // what the game does to your eyes and ears, said once before the first night, with the one switch that takes most of
    // it out there to be thrown. (Nothing in it is for effect: the screens do stutter, the picture does go white when you
    // are caught, and the sting when it happens is the loudest thing in the game.)
    notice: () => ({
      mark: "before you start", title: "it flickers",
      body: "<p>the lights in this flicker, the picture flashes when something has you, and some of the sound is sudden and loud.</p>" +
        "<p class=\"dim\">reduce motion steadies the lights and takes the flashes and the jolts down. it is under options, display, whenever you want it.</p>",
      items: [flip("calm", "reduce motion"), { label: () => "go on", act: doneFirst }],
    }),
    // and then one quiet card before the title
    ready: () => ({ credits: ["", "headphones. lights off.", "then any key."], items: [] }),
    pause: () => ({
      mark: "paused", sub: F.data?.clock ?? "", behind: F.data?.behind, foot: F.data?.why ?? "",
      items: [{ label: () => "go on", act: api.resume }, { label: () => "how to play", act: () => sub("how") }, { label: () => "options", act: () => sub("options") }, { label: () => "give up", act: api.toTitle }],
    }),
    dead: () => ({
      mark: F.data.mark, title: F.data.title, behind: F.data.behind, body: F.data.lines.map((l, i) => `<p${i ? ' class="tip"' : ""}>${l}</p>`).join(""), foot: F.data.foot,
      items: [{ label: () => "wake up again", act: api.again }, { label: () => "give up", act: api.toTitle }],
    }),
    end: () => ({
      mark: F.data.mark, title: F.data.title, behind: F.data.behind, sub: F.data.sub, body: F.data.lines.map((l) => `<p>${l}</p>`).join(""), foot: F.data.foot,
      items: [{ label: () => "go on", act: () => show("credits", F.data) }, { label: () => "do it again", act: api.again }],
    }),
    // the credits: a few cards out of the black, one at a time, and then the title. Any key ends them. (From the title's own
    // line they are a screen on top of it, and end back on that line.)
    credits: () => ({ credits: CREDITS(F.data)[Math.max(0, F.card)] ?? null, items: [] }),
  };
  const SUBS = new Set(["how", "options", "audio", "display", "controls", "keys", "calibrate", "records", "nights"]);   // screens that sit on top of another and go back to it
  // each card: [the small line above, the line itself, what is under it...]
  const PLACE_CARD = 2;      // which of these says the place is real
  const CREDITS = (d) => [
    ["", NAME, d?.sub ?? "4:07 am"],
    ["sounds", "real recordings, cc0", "from bigsoundbank (joseph sardin) and opengameart."],
    ["the place", "is real", "captured as gaussian splats. drawn with three.js and spark."],
    ["", "thanks for playing", "go back to sleep."],
  ];

  function draw() {
    const s = SCREENS[F.screen]();
    F.items = s.items ?? [];
    F.sel = clamp(F.sel, 0, Math.max(0, F.items.length - 1));
    el.big.textContent = s.behind ?? "";
    el.mark.innerHTML = s.mark ?? ""; el.mark.style.display = s.mark ? "" : "none";
    el.title.innerHTML = s.big ?? s.title ?? ""; el.title.className = s.big ? "big" : ""; el.title.style.display = s.big || s.title ? "" : "none";
    el.sub.innerHTML = s.sub ?? ""; el.sub.style.display = s.sub ? "" : "none";
    el.body.innerHTML = s.body ?? ""; el.body.style.display = s.body ? "" : "none";
    el.items.innerHTML = F.items.map((it, i) => `<li data-i="${i}"${i === F.sel ? ' class="sel"' : ""}>${it.label()}</li>`).join("");
    el.foot.innerHTML = s.foot ?? ""; el.foot.style.display = s.foot ? "" : "none";
    root.dataset.screen = F.screen;
    root.dataset.card = s.credits !== undefined ? "1" : "";
    if (s.credits !== undefined) {
      const c = s.credits ?? ["", ""];
      el.mark.innerHTML = c[0]; el.mark.style.display = c[0] ? "" : "none";
      el.title.innerHTML = c[1]; el.title.className = c[1] === NAME ? "big" : ""; el.title.style.display = "";
      el.sub.innerHTML = c.slice(2).join("<br>"); el.sub.style.display = c.length > 2 ? "" : "none";
    }
    fit();
  }
  // A screen taller than the window (the biggest text size, in a small window) is drawn smaller, not cut off top and
  // bottom: the column is scaled about its left middle, which is where it already sits.
  function fit() {
    el.col.style.transform = "";
    const h = el.col.offsetHeight, room = innerHeight * 0.97;
    if (h > room && room > 0) { el.col.style.transformOrigin = "left center"; el.col.style.transform = `scale(${(room / h).toFixed(3)})`; }
  }
  function put(screen, data, guard) {
    F.screen = screen; F.data = data; F.sel = screen === "calibrate" || screen === "notice" ? 1 : 0; F.shownAt = performance.now(); F.guard = guard; F.ct = 0; F.card = screen === "credits" ? 0 : -1;      // (on the brightness card the way on is what is chosen: enter, pressed without reading, changes nothing)
    clearTimeout(F.gone); root.style.visibility = "visible";
    draw(); root.classList.add("on"); root.style.opacity = "";
    try { document.exitPointerLock?.(); } catch { /* fine */ }
  }
  // guard: milliseconds before anything can be chosen (a death card must not be clicked through by the click that was meant for the game)
  function show(screen, data = null, guard = 0) {
    if (!SUBS.has(screen)) { F.base = screen; F.baseData = data; F.stack.length = 0; }
    put(screen, data, guard);
  }
  // a screen on top of another (how to play, the options and their pages): back returns to where you were, on the line you left
  function sub(screen, data = undefined) { F.stack.push({ screen: F.screen, sel: F.sel, data: F.data }); put(screen, data === undefined ? F.data : data, 0); }
  function goBack() {
    const p = F.stack.pop();
    if (p) { put(p.screen, p.data, 0); F.sel = p.sel; draw(); } else put(F.base ?? "title", F.baseData, 0);
  }
  // the credits are over, or were ended: back to the title's line if that is where they were asked for, or else the night is over and it is the title
  function endCredits() { el.col.style.opacity = ""; api.creditsPlace?.(-1); root.dataset.place = ""; if (F.stack.length) goBack(); else api.toTitle(); }
  // the first time anyone opens the game: the brightness card, then what it does to your eyes and ears, then one quiet
  // line, then the title. (Someone who went through the first of those before there was a second gets the second, once.)
  function firstRun() {
    if (F.screen !== "title" || (opts.seen && opts.told)) return false;
    show(opts.seen ? "notice" : "calibrate", { first: true }); F.base = "title"; return true;
  }
  function afterBright() { set("seen", true); if (opts.told) return doneFirst(); show("notice", { first: true }); F.base = "title"; }
  function doneFirst() { set("seen", true); set("told", true); show("ready"); F.base = "title"; }
  // (it fades out in CSS; once that is over it is taken off the screen altogether, so nothing of it can linger over the night)
  // now: off the screen at once, with no fade (a night that starts without a title in front of it)
  function hide(now = false) {
    if (F.screen === "credits") { api.creditsPlace?.(-1); root.dataset.place = ""; }
    F.screen = null; F.stack.length = 0; root.classList.remove("on"); root.style.opacity = ""; el.col.style.opacity = "";
    clearTimeout(F.gone);
    if (now) root.style.visibility = "hidden"; else F.gone = setTimeout(() => { if (!F.screen) root.style.visibility = "hidden"; }, 650);
  }
  // once a tick of the game: the credits keep their own time, the loading list redraws as the bytes come in
  function update(dt) {
    if (F.screen === "title" && !api.ready()) { F.lt += dt; if (F.lt > 0.2) { F.lt = 0; draw(); } return; }
    if (F.screen === "ready") { F.ct += dt; if (F.ct > 9) show("title"); return; }
    if (F.screen !== "credits") return;
    const each = api.creditsCard ?? 5, n = CREDITS(F.data).length;
    F.ct += dt;
    const i = Math.floor(F.ct / each), k = F.ct / each - i;
    if (i >= n) { endCredits(); return; }
    if (i !== F.card) { F.card = i; draw(); }
    el.col.style.opacity = Math.min(1, k * each / 0.9, (1 - k) * each / 0.9).toFixed(3);
    // the card that says the place is real shows it: the black behind the words opens on the capture, lights on, and
    // closes again before the card goes (the game does the lights and the camera: api.creditsPlace)
    const shown = api.creditsPlace?.(i === PLACE_CARD ? k : -1);
    root.dataset.place = shown && k > 0.04 && k < 0.86 ? "1" : "";
  }
  const live = () => performance.now() - F.shownAt >= F.guard;
  function choose(i, how = "act") { const it = F.items[i]; if (!it || !it[how] || !live()) return; F.sel = i; api.sound?.("ui_pick"); it[how](); if (F.screen) draw(); }

  root.addEventListener("mousemove", (e) => { const li = e.target.closest?.("li"); if (li && +li.dataset.i !== F.sel) { F.sel = +li.dataset.i; draw(); } });
  root.addEventListener("mousedown", (e) => { const li = e.target.closest?.("li"); if (li) { e.stopPropagation(); choose(+li.dataset.i); } });
  addEventListener("mousedown", () => {
    if (F.screen === "credits" && live()) endCredits();
    else if (F.screen === "ready" && live() && F.ct > 0.4) show("title");
  });
  document.addEventListener("fullscreenchange", () => { if (F.screen === "display") draw(); });
  addEventListener("resize", () => { if (F.screen) fit(); });

  return {
    show, hide, update, opts, state: F, firstRun,
    // The keys page is waiting to be told a key: this is it, as the keyboard named it (src/main.js asks before anything
    // else hears the key). true = taken. Esc leaves the line as it was; a key another line has changes places with it.
    takeKey(code, repeat = false) {
      if (F.screen !== "keys" || !F.binding) { F.binding = null; return false; }
      if (repeat) return true;                              // (Enter still held from choosing the line is not the key you mean)
      const a = F.binding; F.binding = null;
      if (code !== "Escape" && !NOT_FOR_BINDING.has(code) && /^[A-Za-z0-9]{1,24}$/.test(code)) {
        const k = { ...opts.keys }, other = Object.keys(k).find((b) => b !== a && k[b] === code);
        if (other) k[other] = k[a];
        k[a] = code; set("keys", k); api.sound?.("ui_pick");
      }
      draw(); return true;
    },
    get open() { return !!F.screen; },
    get screen() { return F.screen; },
    refresh() { if (F.screen) draw(); },
    // an ending's card comes up out of the black: the game drives it (0..1)
    fade(k) { if (F.screen) root.style.opacity = clamp(k, 0, 1).toFixed(3); },
    text() { return root.innerText; },
    // true = the menu took the key
    onKey(code) {
      if (!F.screen) return false;
      if (F.screen === "credits") { if (live() && code !== "Mouse0") endCredits(); return true; }
      if (F.screen === "ready") { if (code !== "Mouse0") show("title"); return true; }
      const n = F.items.length;
      if (code === "ArrowUp" || code === "KeyW") { if (n) { F.sel = (F.sel + n - 1) % n; draw(); api.sound?.("ui_move"); } }
      else if (code === "ArrowDown" || code === "KeyS") { if (n) { F.sel = (F.sel + 1) % n; draw(); api.sound?.("ui_move"); } }
      else if (code === "ArrowLeft" || code === "KeyA" || code === "ArrowRight" || code === "KeyD") {
        const how = code === "ArrowLeft" || code === "KeyA" ? "left" : "right";
        // (the brightness card: left and right are the slider's wherever you are on it, and do not move you off the way on)
        if (F.screen === "calibrate") { const it = F.items[0]; if (it?.[how] && live()) { it[how](); draw(); } } else choose(F.sel, how);
      }
      else if (code === "Enter" || code === "Space" || code === "KeyE" || code === "NumpadEnter") choose(F.sel);
      else if (code === "Escape") {
        if (F.screen === "calibrate" && F.data?.first) afterBright();
        else if (F.screen === "notice") doneFirst();
        else if (SUBS.has(F.screen)) goBack();
        else if (F.screen === "pause") api.resume();
      }
      return true;
    },
  };
}
