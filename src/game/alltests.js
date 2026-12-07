// Every check there is, in one go: open the game with ?test in the address (dev servers only: the tests are not part of
// a shipped build). It runs, in order,
//
//   the rules      src/game/selftest.js     scripted nights and cases, stepped by hand
//   the interface  src/game/uitest.js       menus, options, keys, controller, records
//   the sound      src/game/soundtest.js    every sound rendered and measured
//   a soak         src/game/soaktest.js     a random player for `soak` simulated minutes (default 60; ?test&soak=300 for more)
//
// and puts what happened on the page and in window.__tests ({ done, pass, suites: [{ name, pass, cases, failed: [...] }] }).
// Nothing a test does is kept: records and options are put back as they were.
const el = (tag, css, text = "") => { const d = document.createElement(tag); d.style.cssText = css; d.textContent = text; return d; };

export async function runAll(o = {}) {
  const g = window.__game, T = window.__tests = { done: false, pass: null, suites: [], started: performance.now() };
  const box = el("div", "position:fixed;left:2vw;top:2vh;z-index:99;max-width:60vw;max-height:92vh;overflow:auto;font:max(12px,0.78vw)/1.5 ui-monospace,Consolas,monospace;color:#d8d0c8;background:rgba(8,2,2,0.92);border:1px solid #522;padding:12px 16px;white-space:pre-wrap");
  document.body.appendChild(box);
  const line = (text, colour = "#d8d0c8") => { const p = el("div", "color:" + colour, text); box.appendChild(p); return p; };
  line("GOT 2 PEE: every check");
  const failedOf = (res) => Object.entries(res).filter(([, v]) => v && typeof v === "object" && v.pass === false).map(([k]) => k);
  const countOf = (res) => Object.values(res).filter((v) => v && typeof v === "object" && "pass" in v).length;
  const suite = async (name, fn) => {
    const row = line(name + " ..."), t0 = performance.now();
    let s;
    try { s = { name, ...(await fn()) }; } catch (e) { s = { name, pass: false, cases: 0, failed: ["it threw: " + String(e && e.message || e).slice(0, 160)] }; }
    s.seconds = +((performance.now() - t0) / 1000).toFixed(1);
    T.suites.push(s);
    row.textContent = `${s.pass ? "pass" : "FAIL"}  ${name}  (${s.cases} ${s.what ?? "cases"}, ${s.seconds} s)` + (s.failed.length ? "\n      " + s.failed.join("\n      ") : "") + (s.note ? "\n      " + s.note : "");
    row.style.color = s.pass ? "#9c9" : "#f77";
  };
  g.scripted = true; g.front.show("title");
  await suite("the rules", async () => { const r = (await import("./selftest.js")).run(); return { pass: !!r.allPass, cases: countOf(r), failed: failedOf(r) }; });
  await suite("the interface", async () => { g.showTitle(); const r = await (await import("./uitest.js")).run(); return { pass: !!(r.pass ?? r.allPass), cases: countOf(r), failed: failedOf(r) }; });
  await suite("the sound", async () => {
    const r = await (await import("./soundtest.js")).run(), checks = r.checks ?? {};
    const bad = Object.entries(checks).filter(([, v]) => v === false || (v && v.pass === false)).map(([k]) => k).concat((r.problems ?? []).map((p) => (typeof p === "string" ? p : JSON.stringify(p)).slice(0, 120)));
    return { pass: !!r.pass, cases: Array.isArray(r.table) ? r.table.length : Object.keys(r.table ?? {}).length, what: "sounds", failed: bad };
  });
  await suite("a soak", async () => {
    const minutes = o.soak ?? 60, S = (await import("./soaktest.js")).start({ minutes, seed: o.seed ?? Math.floor(performance.now()) % 9973, careful: 0.6 });
    while (!S.done) await new Promise((res) => setTimeout(res, 250));
    const kinds = Object.keys(S.kinds);
    return { pass: kinds.length === 0, cases: S.nights, what: `nights in ${minutes} simulated minutes`, failed: kinds, note: `ended: ${Object.entries(S.ends).map(([k, v]) => k + " " + v).join(", ")}` };
  });
  T.pass = T.suites.every((s) => s.pass); T.done = true; T.seconds = +((performance.now() - T.started) / 1000).toFixed(0);
  line(T.pass ? `\nall of it passes (${T.seconds} s).` : "\nsomething failed: see above.", T.pass ? "#9c9" : "#f77");
  g.scripted = false; g.showTitle();
  return T;
}
