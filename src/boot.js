// The first thing that runs. It checks that the picture can be drawn at all, then brings the game in
// (src/main.js). If either fails it says so in the game's own voice, with a way to try again, instead
// of leaving a black page. Until the game's own title is up, index.html's #boot column is what is on
// the screen: the same column, so nothing flashes.
const el = () => document.getElementById("boot");

// a card in the title's column. retry: offer to load the page again
export function fail(mark, title, lines = [], retry = true) {
  let b = el();
  if (!b) { b = document.createElement("div"); b.id = "boot"; document.body.appendChild(b); }
  b.style.opacity = 1; b.style.pointerEvents = "auto";
  b.innerHTML = `<div><div class="mark">${mark}</div><h1 class="small">${title}</h1>${lines.map((l) => `<p>${l}</p>`).join("")}${retry ? '<a id="boot-retry">try again</a>' : ""}</div>`;
  b.querySelector("#boot-retry")?.addEventListener("click", () => location.reload());
  // (Enter or space, pressed for this: not the repeats of one held since the night, and not used up by any other key,
  // as a once-listener was.)
  if (retry && !fail.keyed) { fail.keyed = true; addEventListener("keydown", (e) => { if ((e.code === "Enter" || e.code === "Space") && !e.repeat) location.reload(); }); }
}

function webgl2() {
  try {
    const c = document.createElement("canvas"), gl = c.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();      // (it was only a question: give it back)
    return true;
  } catch { return false; }
}

// Only fingers: a phone or a tablet with no mouse, no trackpad and no controller. There is nothing on it to walk or look
// with, and the game is about 160 MB to fetch over whatever it is connected by. (?phone in the address shows the card on
// anything, for looking at it.)
function onlyFingers() {
  try {
    if (new URLSearchParams(location.search).has("phone")) return true;
    const mm = (q) => matchMedia(q).matches;
    if (!mm("(pointer: coarse)") || mm("(any-pointer: fine)") || mm("(any-hover: hover)")) return false;
    return ![...(navigator.getGamepads?.() ?? [])].some((p) => p && p.connected !== false);
  } catch { return false; }
}
function start() {
  import("./main.js").then(() => {
    const b = el(); if (!b) return;
    b.style.opacity = 0; b.style.pointerEvents = "none";
    setTimeout(() => { if (el()?.style.opacity === "0") el().remove(); }, 450);
  }).catch((e) => {
    console.error(e);
    fail("it did not start", "something did not load", [String(e?.message ?? e).slice(0, 180).toLowerCase(), "the connection, most likely."]);
  });
}

if (!window.__noBoot) {
  if (!webgl2()) {
    fail("it will not start", "no webgl 2",
      ["this browser, or this machine's graphics, cannot draw the floor.", "a recent chrome, edge or firefox on a machine with a graphics card can."], false);
  } else if (onlyFingers()) {
    // said before anything is fetched, and the choice left with whoever is holding it (a controller paired now is an answer too)
    fail("before it loads", "this is for a computer",
      ["it is played with a keyboard and a mouse, or with a controller. a phone has neither.", "it is also about 160 mb to load."], false);
    const b = el(), a = document.createElement("a"); a.id = "boot-anyway"; a.textContent = "load it anyway"; b.firstElementChild.appendChild(a);
    let gone = false;
    const go = () => { if (gone) return; gone = true; removeEventListener("gamepadconnected", go); b.innerHTML = '<div><h1><span class="g2p"><span>GOT</span> <span class="two">2</span> <span>PEE</span></span></h1><p class="dim">loading</p></div>'; start(); };
    a.addEventListener("click", go); addEventListener("gamepadconnected", go);
  } else start();
}
