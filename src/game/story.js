// The night as Jensen tells it.
//
// Three voices, and they never mix:
//   thoughts   what goes through your head, first person, lower case, one quiet line at the bottom
//              of the screen. Rules are taught here too, in the same voice: no tooltips.
//   things     what is written in the world (the note, the notice, the board, the slip): shown as
//              the thing itself (src/game/errands.js).
//   cards      the title, the chapter marks, how a night ended: second person, upper case
//              (src/game/front.js).
//
// Nothing here says anything about the people on the floor beyond what you can see them do. They are
// the watcher, the one with the sword, the one who wrote the note, the RA behind his door.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// key -> a line, or [first night, any later night]. Rule lines ("pri 1") come back every night;
// passing remarks ("pri 0") are only worth hearing once a night too, but give way to anything else.
export const LINES = {
  // waking
  wake: ["4:07. i fell asleep on the couch again. the monitors are still on.", "4:07. again."],
  pee: ["and i have to pee.", "i still have to pee."],
  hall: ["the restroom is past the lifts. two doors after the trash room.", "past the lifts. two doors after the trash room."],
  // the watcher
  eyes: ["there is someone standing in the hall.", "he is there again."],
  gaze: "don't hold his eyes.",
  creepSeen: "looking at him is not enough. his eyes.",
  creep: "he comes closer when i am not looking at him.",
  closer: "he was further away a second ago.",
  stops: "he stops when i meet his eyes. i cannot do that for long.",
  door: ["he is at my door. looking in.", "my door. his eyes. three seconds."],
  ritual: "don't look away.",
  gone: "gone. for now.",
  bored: "he got tired of waiting. he has not gone far.",
  // the one with the sword
  loudBag: "too loud. it is the bag. stand still.",      // (creeping does not quiet the bag: TUNE.sneakBag)
  loud: "too loud. stand still, or hold {sneak} and creep.",      // ({sneak}: whatever sneaks tonight: the key it has been given, or the pad's button. src/game.js keyed)
  bill: ["metal, dragging on the floor. something heard me.", "the sword. he heard me."],
  room: "my room. he does not come in.",
  roomIn: "further in.",
  swing: "back. now.",
  miss: ["he missed. past him, before he has it up again.", "he missed. past him. now."],
  blocked: "he fills the hall. there is no way round him while he is standing.",
  past: "past him. do not look back.",
  // the one on the floor
  floor: ["there is someone on the floor in there. too many elbows.", "he is on the floor in there again."],
  floorQuiet: "he is still. hold {sneak}, and keep wide of him.",      // (not "he has not moved": it is also said once he has lain down again)
  floorUp: ["there is someone on the floor in there. too many elbows, and he is up.", "he is up, in there."],
  hiss: ["he heard that. walk. away from him.", "he heard that. walk."],
  hissFar: ["that came from the lifts.", "the lifts. he heard that."],
  hissBag: ["that came from the lifts. something heard the bag.", "the lifts. he heard the bag."],
  hissLoud: "he is not the only one who heard that.",
  floorDown: "he is down again.",
  bagDown: "it will not go down quietly.",
  sprang: "that was the length of him.",
  floorOut: "he stops where the lobby stops.",
  // errands
  noteAfter: "three weeks is generous.",
  bag: "it rustles. loud, even at a walk. running will drop it.",
  dropped: "dropped it. of course.",
  trashDone: "one thing done.",
  lockedAfter: "of course it is.",
  lockedBoard: "locked. the board is behind me.",
  lockedRa: "locked. the RA. last door.",
  boardAfter: "knock like i mean it. at four in the morning.",
  knock1: "nothing. again, before he drifts off.",
  knock2: "again. the whole floor can hear this.",
  knockSoon: "too soon.",
  knock3: "something moves behind the door.",
  raAsleep: "nothing. he went back to sleep.",
  slipOut: "a slip of paper comes under the door.",
  slipAfter: "0420. sure.",
  noPaper: "the tree by the lifts. of course it is.",
  stillNoPaper: "there is still no toilet paper in there.",
  roll: "festive. back to the restroom.",
  notWithHim: "not with him out here.",
  after: "he is coming. bed.",
  afterClean: "clean hands. he is coming. bed.",
  bedPee: "i still have to pee.",
  bedBag: "not with the trash in my hand.",
  bedTrash: "the trash first. it will not take itself out.",
  bedNote: "there is a note on my door.",
  bedBill: "not while he is out there.",
  bedDoor: "not with him at the door.",
  home: "door. couch. do not think about it.",
  // the next night: the code has gone up in the lift, and it wants initials (src/game/errands.js, NIGHTS)
  liftAfter: "they put it in the lift.",
  lockedLift: "locked. the code is in the lift, apparently.",
  liftCalled: "it is coming. it is not quick.",
  liftHere: "there is a slip on the floor of it.",
  liftGone: "it went. i will have to call it again.",
  liftSlipAfter: "initialled. at four in the morning.",
  slipAfter1: "initials. that is all that was.",
  noPaperHome: "my desk. all the way back.",
  stillNoPaperHome: "the roll is on my desk. i am not there.",
  rollHome: "from last night. back to the restroom.",
  rollEarly: "from last night. i am not doing the tree again.",
  notTree: "not the tree. not twice. there is one on my desk.",
  // the night after that: the trash room is shut, and the code is passed from notice to notice
  closedAfter: "closed. for cleaning. at 4 am.",
  closedBag: "closed. and i am holding the bag.",
  trashLift: "one thing done. it is the lift's problem now.",
  bedTrashLift: "the trash first. by the lift, tonight.",
  boardAfter2: "the trash room. to read another notice.",
  boardKnown: "i have read that one. the RA, then.",
  part2After: "the RA. last door. again.",
  lockedPart2: "locked. the next notice is at the trash room.",
  slipAfter2: "it was 0420 the whole time.",
  // the floor, doing things of its own (src/game/director.js)
  dSlam: "a door. behind me.",
  dFeet: "feet. ahead of me, in the dark.",
  dMonitors: "the monitors were on when i left.",
  dTree: "i am taking it anyway.",
  dRoll: "that is not mine.",
  dKnock: "he knocked back.",
  dTrash: "the pile moved. it has been three weeks.",
  dBattery: "two per cent.",
  dPipes: "pipes. it is only the heating.",
  dLift: "i did not call that.",
};

// chapter marks: a numeral and two words, top left, for a few seconds when the night turns
export const CHAPTERS = {
  go: ["i", "gotta pee"], board: ["ii", "res life"], ra: ["iii", "the last door"], tp: ["iv", "no paper"], pee: ["v", "finally"], bed: ["vi", "bed"],
  // steps only later nights have (their numerals are counted out by errands.js, since the chain is a different length)
  lift: ["ii", "going up"], home: ["iv", "no paper"], part2: ["iii", "closed for cleaning"],
};

export const line = (key, night = 1) => { const l = LINES[key]; return Array.isArray(l) ? l[night > 1 ? 1 : 0] : l ?? key; };

// One line at a time. A new line waits its turn unless it matters more than the one showing.
export function createVoice(el) {
  // One line at a time, three kinds of promise kept:
  //   - a rule that was asked for is read. It waits its turn, in front of the remarks; it is not wiped by something
  //     urgent; and if it never reaches the screen its once-a-night key comes back, so asking again says it.
  //   - nothing is said after it has stopped being true. A line may carry `ok`: a question asked when its turn comes,
  //     and while it is up. "he has not moved" is not said of someone who has; "too loud" not once the sword is out.
  //   - a "now" line is about a moment. If it has to wait, it waits alone (a newer one takes its place) and not for
  //     long (STALE seconds), and one that is cut off on the screen is not said again.
  // met: the keys of LINES that have actually been drawn (src/game.js chooses a line's shorter second form by it)
  const V = { cur: null, queue: [], said: {}, met: {}, t: 0 };
  const CAP = 4, STALE = 3;
  const show = (l) => { V.cur = { ...l, age: 0 }; el.textContent = l.text; if (l.key) V.met[l.key] = true; };
  const bare = (c) => ({ text: c.text, seconds: c.seconds, pri: c.pri, once: c.once, key: c.key, ok: c.ok, born: V.t });
  // a line that was never drawn gives its key back
  const lose = (l) => { if (l && l.once) delete V.said[l.once]; };
  const wait = (l, first = false) => {
    if (l.pri >= 2) { for (const q of V.queue) if (q.pri >= 2) lose(q); V.queue = V.queue.filter((q) => q.pri < 2); first = true; }      // (one "now" waits, the newest)
    if (V.queue.length >= CAP) {
      // full: the least of what is waiting (the newest of those) makes room, if the newcomer matters more
      let k = V.queue.length - 1; for (let i = V.queue.length - 1; i >= 0; i--) if (V.queue[i].pri < V.queue[k].pri) k = i;
      if (!first && V.queue[k].pri >= l.pri) return lose(l);
      lose(V.queue.splice(k, 1)[0]);
    }
    // (a rule waits in front of the remarks: "don't hold his eyes." used to stand behind "and i have to pee." and the
    // way to the restroom, and reach the screen ten seconds after the stare it was about had begun)
    if (first) V.queue.unshift(l); else { let i = V.queue.length; while (i > 0 && V.queue[i - 1].pri < l.pri) i--; V.queue.splice(i, 0, l); }
  };
  // text; seconds (default: by length); once: a key that lets it be said one time a night; pri: 0 remark, 1 rule, 2 now
  // (something you did: a knock, a dropped bag), 3 now and about one of the three who can hurt you; key: its key in
  // LINES; ok: () => is it still so
  V.say = (text, seconds = null, once = null, pri = 1, key = null, ok = null) => {
    if (once) { if (V.said[once]) return false; V.said[once] = true; }
    const l = { text, seconds: seconds ?? clamp(1.4 + 0.058 * text.length, 2.4, 9), pri, once, key, ok, born: V.t };
    const c = V.cur, unread = !!c && c.age < c.seconds * 0.6;
    // a rule cuts in over a remark; the remark comes back afterwards if it had barely been read
    if (c && pri > c.pri && pri < 2) { if (unread) wait(bare(c), true); show(l); return true; }
    // anything else waits for what is up to be read (a remark for a remark, a rule for a rule), or for something that matters more
    if (c && pri < 2 && (c.pri > pri || unread)) { wait(l); return true; }
    // a "now" about something you did does not talk over an unread "now" about one of them: it is next
    if (pri === 2 && c && c.pri >= 3 && unread) { wait(l); return true; }
    if (pri >= 2) {
      // Right now. Remarks that were waiting are dropped; rules go on waiting, and a rule it cuts off unread goes back
      // to the front. A "now" it cuts off has been on the screen: that was its moment.
      for (const q of V.queue) if (q.pri < 1) lose(q);
      V.queue = V.queue.filter((q) => q.pri >= 1);
      if (unread && c.pri === 1) wait(bare(c), true);
    }
    show(l); return true;
  };
  // a line that is waiting, by its once-key, is said now (what it was about has become urgent). False if it is not waiting.
  V.hurry = (once) => {
    const i = V.queue.findIndex((q) => q.once === once); if (i < 0) return false;
    const l = V.queue.splice(i, 1)[0], c = V.cur;
    if (c && c.age < c.seconds * 0.6 && c.pri === 1) wait(bare(c), true);
    show({ ...l, pri: 3 }); return true;
  };
  // a line is taken back, waiting or on the screen (what it said is no longer so); its key with it unless it had been read
  V.drop = (once) => {
    const i = V.queue.findIndex((q) => q.once === once), c = V.cur;
    if (i >= 0) lose(V.queue.splice(i, 1)[0]);
    if (c && c.once === once) { if (c.age < c.seconds * 0.6) lose(c); V.cur = null; }
    return i >= 0 || (!!c && c.once === once);
  };
  V.update = (dt) => {
    V.t += dt;
    const c = V.cur;
    if (c) { c.age += dt; if (c.age >= c.seconds) V.cur = null; else if (c.ok && !c.ok()) { if (c.age < c.seconds * 0.6) lose(c); V.cur = null; } }
    while (!V.cur && V.queue.length) { const l = V.queue.shift(); if ((l.ok && !l.ok()) || (l.pri >= 2 && V.t - l.born > STALE)) lose(l); else show(l); }
    const k = V.cur; el.style.opacity = k ? (Math.min(1, k.age / 0.35, (k.seconds - k.age) / 0.8) * 0.92).toFixed(3) : 0;
  };
  V.clear = () => { for (const q of V.queue) lose(q); V.cur = null; V.queue.length = 0; el.style.opacity = 0; };
  V.newNight = () => { V.clear(); V.said = {}; };
  Object.defineProperty(V, "text", { get: () => (V.cur ? V.cur.text : "") });
  return V;
}
