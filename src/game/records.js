// A night that remembers.
//
// What is kept between sessions (localStorage, and nothing else): how many nights you have started
// and survived, your best time, who got you how often, whether you wash your hands, and a handful of
// things you have earned by how you played. The titles are dry on purpose; none of them is a reward
// for anything but paying attention, or not.
//
//   const R = createRecords();          // reads what is stored (a broken or missing store is an empty one)
//   R.started();                        // a night began
//   R.died("bill");                     // ...and how it ended
//   R.won(summary) -> { earned: [{ id, name, text }], best: true | false }
//   R.data                              // plain data, for the title and the end card (see data() below)
//
// summary (src/game.js builds it when you lie down): { seconds, tries, washed, knocks, drops, ran (seconds
// of running), stareMax (0..1: the most his eyes ever had of you out in the corridor), calls (times the
// sword came because of noise you made, the flush not counted), misses (cuts that missed you), level,
// ethWoke (times the one on the floor was woken; null on a night he was not in) }.
// Only nights begun from the menu are recorded: a scripted night (tests, automation) passes save: false.
export const KEY = "gottap.records.v1";

export const ACHIEVEMENTS = [
  { id: "first", name: "first try", text: "nobody will believe you.", test: (n) => n.tries === 1 },
  { id: "clean", name: "hygiene", text: "you washed your hands with something in the hall.", test: (n) => n.washed },
  { id: "noted", name: "it has been noted", text: "three nights, and not once the tap.", test: (n, r) => !n.washed && r.unwashed >= 3 },
  { id: "walker", name: "indoor voice", text: "you never ran. not even then.", test: (n) => n.ran < 0.25 },
  { id: "eyesDown", name: "eyes down", text: "he never had your eyes out there. only at the door.", test: (n) => n.stareMax < 0.12 },
  { id: "silent", name: "not a sound", text: "the only thing that called him was the flush.", test: (n) => n.calls === 0 },
  { id: "knocker", name: "he counted", text: "nine knocks, at four in the morning.", test: (n) => n.knocks >= 9 },
  { id: "fingers", name: "butterfingers", text: "the trash hit the floor three times before the trash room.", test: (n) => n.drops >= 3 },
  { id: "tiptoe", name: "tiptoe", text: "a whole night, and the one on the floor never heard you.", test: (n) => n.ethWoke === 0 },
  { id: "twice", name: "twice lucky", text: "the blade missed you twice in one night.", test: (n) => n.misses >= 2 },
  { id: "again", name: "the next night", text: "you went back out there. it was harder.", test: (n) => n.level >= 1 },
  { id: "regular", name: "regular", text: "five nights survived. the floor knows you.", test: (n, r) => r.survived >= 5 },
  { id: "thorough", name: "thorough", text: "his eyes, his hands and the sword have each had you.", test: (n, r) => r.deaths["anderson-stare"] > 0 && r.deaths["anderson-close"] > 0 && r.deaths.bill > 0 },
];

const EMPTY = () => ({ nights: 0, survived: 0, best: null, deaths: { "anderson-stare": 0, "anderson-close": 0, bill: 0, ethan: 0 }, washed: 0, unwashed: 0, longest: 0, reached: 0, earned: {} });
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const num = (x, d = 0) => ((typeof x === "number" || (typeof x === "string" && x.trim() !== "")) && Number.isFinite(+x) && +x >= 0 ? +x : d);      // ("" and false are not 0: an empty best night is no best night)

export function createRecords(key = KEY) {
  function parse(text) {
    const r = EMPTY();
    try {
      const o = JSON.parse(text ?? "null");
      if (o && typeof o === "object") {
        r.nights = num(o.nights); r.survived = num(o.survived); r.best = o.best === null || o.best === undefined ? null : num(o.best, null);
        for (const k of Object.keys(r.deaths)) r.deaths[k] = num(o.deaths?.[k]);
        r.washed = num(o.washed); r.unwashed = num(o.unwashed); r.longest = num(o.longest);
        r.reached = num(o.reached, r.longest);          // (kept since the nights became different from each other; before that, the longest run is how far you had been)
        for (const a of ACHIEVEMENTS) if (o.earned?.[a.id]) r.earned[a.id] = true;
      }
    } catch { /* an unreadable store is an empty one */ }
    return r;
  }
  const load = () => { let text = null; try { text = localStorage.getItem(key); } catch { /* no storage: an empty one */ } return parse(text); };
  let R = load(), unsaved = false;
  const save = () => { try { localStorage.setItem(key, JSON.stringify(R)); unsaved = false; return true; } catch { unsaved = true; return false; } };
  // The game open in two tabs: each used to count from what it had read when it loaded, and write all of that back, so
  // a night in one undid the other's (a death uncounted, a thing earned gone). What is stored is the truth: it is read
  // again before anything is added to it, and when another tab writes. (With no storage to read, or after a write
  // that failed, what this tab remembers is all there is, and it is kept.)
  const fresh = () => { if (unsaved) return; let text; try { text = localStorage.getItem(key); } catch { return; } R = parse(text); };
  try { addEventListener("storage", (e) => { if (e.key === key || e.key === null) fresh(); }); } catch { /* not a page */ }
  const out = (a) => ({ id: a.id, name: a.name, text: a.text });
  return {
    key,
    // plain data: { nights, survived, best (seconds | null), bestText ("4:31" | null), deaths: { "anderson-stare", "anderson-close", bill },
    //               washed, unwashed, longest (most nights survived in a row), reached (the furthest night survived, from one), earned: [{ id, name, text }], total (how many there are to earn) }
    get data() {
      return { nights: R.nights, survived: R.survived, best: R.best, bestText: R.best === null ? null : mmss(R.best), deaths: { ...R.deaths },
        washed: R.washed, unwashed: R.unwashed, longest: R.longest, reached: R.reached, earned: ACHIEVEMENTS.filter((a) => R.earned[a.id]).map(out), total: ACHIEVEMENTS.length };
    },
    started(o = {}) { if (o.save === false) return; fresh(); R.nights++; save(); },
    died(cause, o = {}) { if (o.save === false) return; fresh(); if (cause in R.deaths) R.deaths[cause]++; save(); },
    // the night ended in bed. Returns what is new: the things earned tonight for the first time, and whether the time is a best.
    won(n, o = {}) {
      const keep = o.save !== false; if (keep) fresh();
      const r = keep ? R : JSON.parse(JSON.stringify(R));        // (a night that is not kept is still judged, against a copy)
      r.survived++; if (n.washed) r.washed++; else r.unwashed++;
      // reached: the furthest night you have got back to bed from, counted from one (so it is also which night comes next: the
      // title lets you start at any night up to it). longest: the most nights survived one after another, in one sitting.
      r.reached = Math.max(r.reached, (n.level ?? 0) + 1);
      r.longest = Math.max(r.longest, n.streak ?? (n.level ?? 0) + 1);
      const best = r.best === null || n.seconds < r.best; if (best) r.best = Math.round(n.seconds * 10) / 10;
      const earned = [];
      for (const a of ACHIEVEMENTS) { let ok = false; try { ok = !!a.test(n, r); } catch { ok = false; } if (ok && !r.earned[a.id]) { r.earned[a.id] = true; earned.push(out(a)); } }
      if (keep) save();
      return { earned, best, bestText: mmss(r.best) };
    },
    reload() { R = load(); },
    clear() { R = EMPTY(); try { localStorage.removeItem(key); } catch { /* nothing to remove */ } },
  };
}
