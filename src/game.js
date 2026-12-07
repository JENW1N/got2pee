// GOT 2 PEE: the game on top of the viewer.
//
// You are Jensen. You fall asleep on the couch, wake at 4:07 am, and have to pee. The restroom is at
// the far end of the corridor, and nothing about getting to use it is simple (src/game/errands.js:
// the trash, a locked door, the RA, no toilet paper, a flush that wakes the floor). The night ends
// when you are back in bed. Two things live on the floor (a third, Ethan, comes later):
//
//   Anderson  watches. He stands in the corridor between you and the restroom. Hold his gaze out
//             there and he gets you. Look away and he comes: creeping while he is in front of your
//             eyes, in quick dashes when he is not. Only meeting his eyes stops him. The only way
//             to be rid of him: go back to your room, let him come to your door and lean round it,
//             and meet his eyes there for three seconds. Then he leaves, for a while.
//   Bill      hears. Run, or keep moving too long without stopping, and he comes out of the dark
//             with the sword. Your room is the only place he will not follow; he stands at your
//             door a few seconds and goes. Let him get close and he cuts: the blade goes back over
//             his shoulder first, and that is your moment to get out from under it. If it misses he
//             is slow to gather himself. If it does not, that is the end of the night.
//
// Who does what:
//   main.js            the world, the camera, the creatures' bodies. Each tick it calls
//                      before(dt) -> walks the player -> update(dt) -> orderBill() / orderAnderson().
//   this file          the rules, and the flow from title to bed.
//   game/errands.js    the night's business, the phone, the things you read, the restroom.
//   game/story.js      every line Jensen thinks, and the voice that says them one at a time.
//   game/front.js      the title, the menus, the options, the cards a night ends on.
//   game/body.js       head bob, what your body does when you do something, the rest of having one
//                      (drawn on the camera only).
//   game/hands.js      what you are carrying, where you can see it (drawn on the camera only).
//   game/sound.js      everything you hear.
//   game/director.js   the floor doing things of its own: a handful of authored moments a night, none of
//                      which touches a rule (a door slams behind you, the tree goes out, the monitors are dark).
//   game/records.js    what is kept between sessions: nights, best time, who got you, what you have earned.
// Get back to bed and the next night is a notch harder (LATER, below); the first night is TUNE as written.
// Everything is in the room frame: u runs across the corridor, v along it (your door is at
// v ~5.1, the lift lobby at v ~18.5, the restroom at v ~34.1).
import * as THREE from "three";
import { createSound } from "./game/sound.js";
import { createErrands } from "./game/errands.js";
import { createBody } from "./game/body.js";
import { createVoice, line, CHAPTERS } from "./game/story.js";
import { createFront, loadOptions, saveOptions, keyName } from "./game/front.js";
import { createHands } from "./game/hands.js";
import { createDirector } from "./game/director.js";
import { createRecords, KEY as RECORDS_KEY, ACHIEVEMENTS } from "./game/records.js";

export const PLACES = {
  // The restroom. The user: "the bathroom was supposed to be down here 2 doors down from that
  // trash room". The trash room is the open doorway on the far wall (v 29.13..30.13); two doors on
  // is this one, on the same wall. The user confirmed this door (2026-11-18).
  restroom: { u: 6.02, v: [33.665, 34.865] },
  trashRoom: { v: [29.13, 30.13] },
  door: { u: 3.69, v: [4.85, 5.65] },      // your doorway: corridor face of the wall, and its two jambs
  roomEdge: 3.08,                          // u below this = inside your room
  corridorU: 4.62, andersonU: 4.45,        // the lines they walk
  corridorEnd: 36.03,                       // the dark end past the restroom
  lobby: { exitV: 18.68, spawn: [7.53, 18.68] },
  couch: { sit: [-0.25, 4.2, 0.92], look: [0.3, 6.6, 1.0], stand: [-0.2, 4.75] },
  monitors: [0.2, 6.6, 1.1],               // the desk: where the fans and the monitor hum come from (u, v, y)
  // the errands (src/game/errands.js)
  note: [2.95, 4.9],                       // your roommate's note, on your door (the leaf stands open against the wardrobe)
  bag: [2.3, 5.58],                        // the trash bag, on the floor of the passage by your door
  board: { u: 3.8, v: 35.2 },              // the notice board, on the dorm-side wall across from the restroom
  ra: { u: 5.17, v: 37.5 },                // the RA's door, in the end wall
  tree: [10.37, 16.87],                    // the Christmas tree in the lift lobby (replaced by world.json's lamp at run time)
  // Ethan's floor (the lift lobby): the corner he lies in when nothing has woken him, and how far the middle of him
  // goes. (The lobby's walkable floor is u 6.42..9.42, v 16.165..20.165. He is over a metre across the elbows and his
  // head is half a metre in front of the middle of him: held to these, his head stops 0.75 m short of the corridor's wall: where his floor ends, so does his reach.)
  // mouthV: the stretch of v, level with the lobby's mouth, where he may come right up to its edge. Beside it the
  // wall between lobby and corridor stands at u 6.42, and the middle of him keeps 0.6 m further in (ethMinU in game.js).
  // inU: how far toward the corridor the middle of him comes beside the mouth (half of him short of the wall's face).
  ethan: { nest: [8.85, 19.5], u: [6.38, 8.9], v: [16.75, 19.55], mouth: [6.42, 18.665], mouthV: [17.95, 19.44], inU: 7.05 },
  noticeProud: 0.03,                       // metres the restroom notice stands off the door (measured: it sinks into the leaf between +0.015 and -0.03)
};

export const TUNE = {
  walkSpeed: 1.05, runSpeed: 1.9,          // m/s (the user's viewer speeds, unchanged)
  // noise, 0..1: Bill comes at 1
  noiseRun: 1.6,                           // seconds of running that fill it
  noiseWalk: 40,                           // seconds of walking that fill it (was 50, and 70 before that: the walk needed no care)
  sneakSpeed: 0.55,                        // m/s, holding space: slow enough that he does not hear it
  sneakDrain: 16,                          // seconds of sneaking that empty the line (standing still is four times quicker)
  sneakBag: 45,                            // ...but with the trash in your hand even sneaking fills it, in this many seconds
  stepSneak: 0.5, sneakDrop: 0.27,         // metres per step, and how far your eyes come down, when you sneak
  noiseDrain: 4,                           // seconds of standing still that empty it
  // Anderson
  stareFill: 4.0,                          // seconds of mutual gaze, out in the corridor, and he has you
  stareDrain: 3.0,                         // seconds for it to let go once you look away
  stareSight: 7.5,                         // metres: further than this you cannot see his eyes (LOOK.glowReach[1])
  ritualTime: 3.0,                         // seconds of eye contact at your door (the user's number)
  ritualContact: 0.35,                     // how square the gaze must be to count (0..1)
  ritualDrain: 0.5,                        // looking away costs this many seconds per second
  andersonCatch: 0.9,                      // metres: this close and he has you
  andersonBlockV: 11.13,                    // where he first stands (6 m from your door: his eyes just show)
  // the creep (the user: "i wish anderson noticably creeped closer"). Out in the corridor he comes for you
  // whenever you are not meeting his eyes, and he does not stop short.
  creepSeen: 0.32,                         // m/s while he is in front of your eyes but you are not meeting his: a slow patter you can watch
  creepHold: [0.15, 0.6],                  // eye contact (0..1) over which that slows to nothing: you have to really look at him
  creepDart: [0.5, 0.9], creepRest: [1.0, 1.8],     // out of your sight: seconds of dash (at his full scurry, about a metre), seconds of stillness between
  creepNear: [1.2, 3.5],                   // metres over which the dashes shorten to half: the last of it takes longest
  creepFar: 7.0,                           // further behind you than this he simply follows
  creepSight: 9.0,                         // metres at which you could make him out at all
  creepStop: 0.5,                          // metres along the corridor he closes to (inside andersonCatch: he does not stop)
  creepLobbyGap: 2.2,                      // ...unless you are in the lift lobby: he waits at its mouth, this far to his side of you
  creepStartle: 0.6,                       // metres nearer than when you last saw him that makes you start
  doorDelay: 0.8,                          // seconds you are inside before he starts for your door
  andersonAway: 55,                        // seconds he stays gone after the door (was 75: one ritual bought the whole trip)
  leanPatience: 14,                        // seconds he will lean at your door being ignored before he gives up on it
  sulkAway: 8,                             // ...and how long he is gone when he does (he comes back to blocking)
  andersonAfterBill: 25,                   // seconds after Bill has gone before he is back
  andersonAhead: 9,                        // metres ahead of you he reappears (out of sight)
  // Bill
  billHuntSpeed: 1.25,                     // m/s: faster than your walk, slower than your run
  billLeaveSpeed: 0.85,
  billSwingRange: 1.5,                     // metres: this close, and facing you, he cuts
  billPivot: 3.2,                          // rad/s he turns at when you are at arm's length and he is out of the corridor (a run round him at 0.75 m is 2.5)
  billSwingCone: 0.3,                      // radians off his nose you may be for him to start one
  billBladeHit: 0.22,                      // metres between the blade (or the arm behind it) and the middle of you that counts as cut
  billSwingRest: 0.35,                     // seconds after a miss before he may start another (on top of his own recovery)
  // his body (collide(), below). He is solid: you cannot walk or run through him. The one time you can get by is
  // while he is spent after a cut that missed: bowed over the blade, and for billSwingRest after, you can shoulder past.
  billBody: 0.55,                          // metres between his middle and yours when you are against him
  billBodyAcross: 0.95,                    // ...and how far across the corridor he reaches: its walkable strip is 0.9 m, so he fills it
  billPush: 3.2,                           // m/s at most that being against him moves you (faster than you run: he cannot be pushed into, and nothing snaps)
  billPassReach: 0.8,                      // metres from him inside which shouldering past slows you...
  billPassSlow: 0.62,                      // ...to this much of your speed
  billPassBody: 0.42,                      // metres to the side of his middle that you go round him at (as far as the wall lets you)...
  billPassLong: 0.7,                       // ...starting this far short of him and ending this far beyond
  billPassFor: 1.7,                        // seconds at most that a shoulder past him lasts: stay in him longer and he is solid again, and free to cut
  billShoved: 0.5,                         // seconds after you have shouldered past before he can start a cut
  struckBeat: 0.8,                         // seconds from the blade landing to black
  billGiveUp: 4.0,                         // seconds he stands at your door before he goes
  billGiveUpFar: 40.0,                     // ...or seconds you have been inside, if he never got there
  billReady: 4.5,                          // metres: the sword comes up
  billLobbyUntil: 10.63, billEndUntil: 26.63, // where you are (v) decides where he comes from: lobby / far end / lobby again
  billGone: 10,                            // metres from you at which a leaving Bill is taken out of the world
  // Ethan: the one on the floor. He keeps to the lift lobby, and he goes by what he hears.
  // (5.3, the corridor-side face of the wall, until a review measured it: his head gets to about u 6.2, so someone
  // standing at 5.3 to 5.5 was "on his floor" and out of his reach, and he stood hissing at them for as long as they liked.)
  ethFloor: 5.6,                           // u past which you are on his floor: where his reach begins, in the lobby's mouth
  ethSafe: 5.3,                            // u short of which he never has you, whatever else: the corridor, and the first step of the mouth (the wall's corridor face)
  ethHearRun: 6.5, ethHearWalk: 3.25, ethHearSneak: 1.4, ethHearStill: 1.0,      // metres from his head inside which he hears you: running, walking, sneaking, standing
  // (walk: 3.25, not 3.4. The corridor's lobby-side edge is 3.4 m from his head, and his head sways: at 3.4 a plain
  // walk along that edge woke him one pass in four.)
  ethHearBag: 1.5,                         // ...times this with the trash in your hand: it rustles
  ethHearFor: 0.25,                        // seconds of being heard before he is up
  ethLoud: 6.5,                            // metres inside which a bang wakes him at once: a dropped bag, a knock, the lift's doors
  ethStir: 1.1, ethStirAgain: 0.5,         // seconds between his hiss and his coming: the warning (and the shorter one, if he had not lain down again yet)
  ethHissNoise: 0.2,                       // what his hiss adds to the noise line: the one who listens hears it too
  ethSpeed: 0.94,                          // m/s on average: he scuttles above it and freezes. Your walk leaves him behind; your sneak does not
  // The spring. It covers 1.1 m in under half a second and goes for where you are, not where you will be: from this
  // far off it lands his head 0.3 to 0.6 m from where you stood. Standing, or creeping, that is on you. At a walk,
  // straight away from him, you are 0.3 m clear of it; across him, or toward him, you are not.
  ethLunge: [1.4, 1.7], ethLungeCone: 0.6, ethLungeRest: 2.2,      // metres from his head to you between which he springs; radians off his nose; seconds between springs
  ethLungeRun: 0.5, ethLead: 0.5,          // ...at a run: from this near, and at where you will be this many seconds on (the time a spring takes)
  ethLungeConeRun: 1.0, ethLungeRestRun: 0.8,      // ...from further off his nose (he comes round to it as he coils), and sooner again
  ethEdgeHiss: 3.2, ethShow: 3.0,          // at the edge of his floor with you off it: seconds between hisses, and how near you must be for him to bother
  ethCatch: 0.75,                          // metres from his head, or the middle of him, at which he has you
  ethWait: 4.0,                            // seconds he waits at the edge of his floor once you are off it
  ethSight: 3.8,                           // metres at which you can make him out in there (looked at in the dark: at 2.3 m he is a shape, at 4.5 there was nothing to point at)
  ethBeat: 1.3, ethDown: 0.62,             // seconds from his hands on you to black; how far above the floor your eyes end up
  // your body (src/game/body.js): all of it is drawn on top of the camera the rules use. bob: false
  // turns it off (H in the game), for anyone it makes queasy.
  bob: true,
  stepWalk: 0.66, stepRun: 0.78,           // metres per step
  bobWalk: 0.016, bobRun: 0.03,            // metres the eye drops at each footfall
  swayWalk: 0.007,                         // metres side to side
  rollWalk: 0.0035,                        // radians of roll per step
  leanStrafe: 0.012, leanTurn: 0.0035,     // radians of lean: at a full sideways run; per radian a second of turning
  fovRun: 3.5,                             // degrees wider at a run
  walkAccel: 9, walkStop: 12,              // per second: how quickly you get going, and how quickly you stop (stopping is the crisper of the two)
  ritualFov: 13,                           // degrees the world narrows by as the three seconds at your door fill
  ritualBars: 8.5,                         // ...and per cent of the screen each black bar has taken by the end of them
  landDip: 0.014,                          // metres you sink when you stop from a run
  breathLift: 0.0035, breathPitch: 0.0028, // metres / radians of breathing when you stand
  shakeStep: 0.011,                        // Bill's foot landing at your feet (falls off with distance)
  shakeBlade: 0.012, bladeKick: 0.03,      // a missed blade going past your head: shake, and radians of flinch
  // how you feel
  fearRise: 3.0, fearFall: 0.35,           // per second: your heart climbs fast and comes down slowly
  windRun: 5.0, windRest: 9.0,             // seconds of running to be out of breath; seconds of standing to get it back
  blinkAfter: [14, 26], blinkTime: 0.34,   // stand still this long (seconds, random in the range) and you blink; how long a blink takes
  dreadNear: 2.0, dreadFar: 9.0,           // metres from Anderson at which the monitors are at their worst / untouched
  flickerDread: 0.85,                      // how far that can pull the monitors down (0..1)
  // endings
  deathSilence: 1.8,                       // seconds of nothing at all after the cut to black
  winDark: 1.6, winCard: 3.8,              // the last scene (bed): eyes shut by; the card shown at
  // the errands
  bagNoise: 3,                             // carrying the trash: each walking second counts this many times
  bagDropSpeed: 1.3,                       // m/s: faster than this with the bag and you drop it
  dropNoise: 0.3, tossNoise: 0.2,          // noise from dropping the bag; from throwing it in the trash room
  readTime: 3.5,                           // seconds of looking at the notice board
  knockNoise: 0.5,                         // each knock on the RA's door (three raps)
  knockEvery: 0.8, knockGap: 1.7,          // seconds: the soonest you can knock again; the longest gap before he drifts off and the count starts over
  knocksNeeded: 3, slipDelay: 2.2,         // knocks in a row to wake him; seconds until the slip comes under the door
  peeTime: 8,                              // seconds of holding E
  washTime: 4,                             // seconds to wash your hands (nothing puts you out of the restroom: you leave when you choose to)
  billFlushFrom: 10,                       // metres up the corridor he starts from when it was the flush that called him: you are behind a door, so he can
                                           // be nearer than he ever is in sight. At his pace his feet are in the light under that door about as the tap goes off.
  billDoorRest: 0.6,                       // seconds after you step out of the restroom before he may start a cut (the picture is coming up from black)
  // the lift, when you call it (later nights: src/game/errands.js)
  liftWait: 8, liftMotor: 3.4,             // seconds from the button to the doors opening; how long before that its motor is heard
  liftStay: 9, liftNoise: 0.3,             // seconds it stands open; how much noise its doors make opening
  // the rest
  legendTime: 14,                          // seconds the key legend stays up on the first night (after that it lives in the pause menu)
  chapterTime: 5.5,                        // seconds a chapter mark is on screen
  adaptDark: 1.22, adaptTime: 3.5,         // your eyes: how much more you see in the corridor once they have opened up, and how long that takes
  caughtBeat: 1.75,                        // seconds from his hand on you to black: you are turned, drawn in, and his eyes are all there is
  caughtPull: 0.2,                         // metres he draws you toward him in that time
  creditsCard: 5.2,                        // seconds each card of the credits is up
  clockStart: 4 * 60 + 7,                  // 4:07 am
};

// Later nights. Get back to bed and the next night is the same floor a notch harder: LATER[0] is the
// night after your first one, LATER[1] the one after that, and LATER[2] every night from then on (the
// cap). The first night is TUNE exactly as written above. What tightens, and nothing else: he stays
// away a shorter time after the door; walking fills the noise line sooner; he waits less between
// dashes when you are not looking; his stare takes you a little faster; the sword walks a little
// faster (never as fast as you can run).
export const LATER = [
  { andersonAway: 48, noiseWalk: 36, stareFill: 3.7, billHuntSpeed: 1.3, creepRest: [0.9, 1.6] },
  { andersonAway: 42, noiseWalk: 33, stareFill: 3.4, billHuntSpeed: 1.35, creepRest: [0.8, 1.45] },
  { andersonAway: 38, noiseWalk: 30, stareFill: 3.4, billHuntSpeed: 1.35, creepRest: [0.72, 1.3] },
];
const LATER_NAMES = ["the next night", "the night after that", "another night"];

const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep, lerpN = THREE.MathUtils.lerp;
const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const clockText = (min) => `${Math.floor(min / 60)}:${String(Math.floor(min % 60)).padStart(2, "0")} am`;

// ---------------------------------------------------------------- the overlay
function createUI() {
  const el = (id, cls = "") => { const d = document.createElement("div"); d.id = id; if (cls) d.className = cls; document.body.appendChild(d); return d; };
  const ui = {
    vig: el("g-vig"), lidTop: el("g-lid-top", "g-lid"), lidBot: el("g-lid-bot", "g-lid"), veil: el("g-veil"),
    ring: el("g-ring"), noise: el("g-noise"), hint: el("g-hint"), card: el("g-card"), chapter: el("g-chapter"),
    bars: [el("g-bar-top", "g-bar"), el("g-bar-bot", "g-bar")], flash: el("g-flash"),
  };
  ui.setBars = (pct) => { const h = Math.max(0, pct).toFixed(2) + "%"; ui.bars[0].style.height = h; ui.bars[1].style.height = h; };
  ui.bars[1].innerHTML = "<i></i>"; ui.fill = ui.bars[1].firstChild;          // the three seconds, as a line along the edge of the lower bar
  // the blade landing: a cold flash, then red (under the black veil, so the cut to black covers it)
  ui.hit = document.createElement("div"); ui.hit.id = "g-hit";
  document.body.insertBefore(ui.hit, ui.veil);
  ui.noise.innerHTML = "<i></i>";
  ui.ring.innerHTML = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/></svg>';
  ui.arc = ui.ring.querySelector("circle");
  ui.setCard = (title, lines = []) => {
    ui.card.innerHTML = (title ? `<h1>${title}</h1>` : "") + lines.map((l) => `<p>${l}</p>`).join("");
    ui.card.style.opacity = title || lines.length ? 1 : 0;
  };
  return ui;
}

// ---------------------------------------------------------------- the game
export function createGame(ctx) {
  const { camera, U, V, ANG, EYE, HALL_FLOOR, fromRoom, keys } = ctx;
  const ui = createUI(), sound = createSound(), body = createBody(TUNE), voice = createVoice(ui.hint);
  const T = TUNE, P = PLACES;
  // the options (src/game/front.js keeps them in localStorage); apply() is the one place they take effect
  const opts = loadOptions();
  let soundOn = true;
  // text size: the page works every size of writing out from one number on its root (index.html --text)
  function setText() { document.documentElement.dataset.text = { large: "1", larger: "2" }[opts.text] ?? ""; }
  const setSound = (on) => { if (on !== soundOn) { sound.toggle(); soundOn = on; } };
  function apply(name) {
    if (name === "sound") { sound.start(); setSound(opts.sound); }
    else if (name === "bob" || name === "calm") { T.bob = opts.bob && !opts.calm; T.calm = opts.calm; }      // reduce motion stills your head whatever head bob says, and softens the jolts
    else if (name === "sens") ctx.setSens?.(opts.sens);
    else if (name === "quality") ctx.film?.setQuality?.(opts.quality);
    else if (name === "volume") sound.setVolume?.(opts.volume);
    else if (name === "fov") { FOV = opts.fov; setFov(FOV); }                       // (scenes pull the camera from FOV and put it back to FOV)
    else if (name === "clear") document.body.classList.toggle("clear", !!opts.clear);    // readable text: the writing only (index.html)
    else if (name === "text") setText();
    ctx.onOption?.(name);                                                           // the ones that act out past the rules: src/game/interface.js
  }
  T.bob = opts.bob && !opts.calm; T.calm = opts.calm; ctx.setSens?.(opts.sens); setSound(opts.sound); ctx.film?.setQuality?.(opts.quality); sound.setVolume?.(opts.volume);
  camera.fov = opts.fov; camera.updateProjectionMatrix();
  document.body.classList.toggle("clear", !!opts.clear);
  setText();
  let FOV = camera.fov;                                                     // the camera's own (the field-of-view option); scenes that pull it put it back
  const setFov = (f) => { if (camera.fov !== f) { camera.fov = f; camera.updateProjectionMatrix(); } };
  // the picture itself takes a blow (src/film.js): "cold" the blade, "white" his eyes, "thud" a jolt. false = the film cannot do that yet
  const kick = (k, kind = "thud") => { if (ctx.film?.kick) { ctx.film.kick(k, kind); return true; } return false; };
  const yawAlong = (sign) => (sign > 0 ? ANG : ANG + Math.PI);          // facing +v / -v
  const uOf = (p) => p.dot(U), vOf = (p) => p.dot(V);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const _f = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _eu = new THREE.Euler(0, 0, 0, "YXZ");
  const inCorridor = () => uOf(camera.position) > P.door.u - 0.3;
  const sneakHeld = () => (keys.has("Space") || keys.has("KeyC")) && !keys.has("ShiftLeft") && !keys.has("ShiftRight");
  const rnd = (k) => { const s = Math.sin((G.t + k * 7.31) * 91.7) * 43758.5453; return s - Math.floor(s); };   // repeatable: a scripted night plays the same twice
  // is a point in front of your eyes (on the screen, give or take the width of a body)?
  const onScreen = (p) => {
    _a.copy(p).sub(camera.position).applyQuaternion(_q.copy(camera.quaternion).invert());
    if (_a.z > -0.2) return false;
    const ty = Math.tan(camera.fov * Math.PI / 360);
    const aspect = camera.aspect > 0 ? camera.aspect : 1.6;                    // (a window with no size yet has none)
    return Math.abs(_a.x) < -_a.z * ty * aspect + 0.3 && Math.abs(_a.y) < -_a.z * ty + 0.9;
  };
  const newAnd = (state) => ({ state, back: 0, aware: false, met: false, inRoomT: 0, fleeT: 0, leanT: 0, watch: "none", contact: 0, dartT: 0, darting: false, lastSeen: null, unseen: false });
  const newBill = () => ({ state: "away", inRoomT: 0, atDoorT: 0, leaveT: 0, path: [], home: [], restT: 0, live: false, pA: new THREE.Vector3(), pB: new THREE.Vector3(), swings: 0, misses: 0, struckThis: false,
    open: false, closing: 0, passing: false, passT: 0, passSide: 1, hitIt: false, shovedT: 0, mySide: 0, touching: false, touchT: 0, passes: 0, blocks: 0 });      // his body: see collide()

  // Ethan. nest: lying still in his corner. stir: woken, hissing. crawl: coming. return: going back. away: not in the world.
  const newEth = (state = "nest") => ({ state, t: 0, hear: 0, wait: 0, edgeT: 0, lungeT: 0, stepT: 0, woken: 0, byYou: 0, lunges: 0, seen: false, homeYaw: 0 });      // woken: times he has been woken tonight; byYou: of those, by your feet or something you did

  const G = {
    mode: ctx.free ? "free" : "title", ready: false, rawReady: false, paused: false,
    // the night
    t: 0, runs: 0, tries: 0, deaths: {}, cause: null, who: null, endT: 0, ct: 0, endData: null, log: [],      // tries: goes at this night since it was last got through (giving up to the title does not wipe it: runs, which the cards count by, it does)
    // level: nights survived in a row this session (0 = the first night; see LATER). real: begun from the menu (so it is recorded)
    // scripted: a test or other automation is driving (nothing it does is recorded, however the night was begun)
    level: 0, real: false, scripted: false, stats: { ran: 0, stareMax: 0, calls: 0 },
    // the intro and the title
    ti: 0, short: false, introOn: false, titleT: 0,
    // the rules' meters
    noise: 0, stare: 0, ritual: 0,
    and: newAnd("away"), bill: newBill(), eth: newEth("away"), hit: null,
    // what you feel, see and hear
    fear: 0, heart: 0, pulse: 0, wind: 0, dread: 0, contact: 0, near: 0, nearPos: new THREE.Vector3(), sneak: false, kick: 0, adapt: 1, hum: 1,
    blur: 0, dir: { sight: false, past: false, white: false },              // the director: which of the night's moments have been played
    blink: { t: 0, next: 18, k: -1 }, chapT: 0, legendT: 0,
    scrape: { gain: 0, pos: new THREE.Vector3() }, fwd: new THREE.Vector3(0, 0, -1), winQ: new THREE.Quaternion(), winP: new THREE.Vector3(),
  };
  const note = (what) => { G.log.push([+G.t.toFixed(2), what]); if (G.log.length > 200) G.log.shift(); };

  // ---- Jensen's voice (src/game/story.js). text: a key of LINES, or the words themselves.
  // once: a key that lets a line be said one time a night; pri: 0 a remark, 1 a rule, 2 right now (something you did),
  // 3 right now and about one of the three who can hurt you (a 2 waits for a 3 to be read).
  // A line that names a key names the one that does it now: sneak may have been given to another key (options /
  // controls / keys), or there is a controller in your hands. ({sneak} is the only key any line names.)
  const keyed = (s) => String(s).replace("{sneak}", () => (ctx.device?.() === "pad" ? (ctx.padKind?.() === "ps" ? "○" : "b") : keyName(opts.keys?.sneak ?? "Space")));
  // (A line with two forms has a shorter one for someone who has read the first. It used to be chosen by which try at the
  // night this is: die once to the watcher and the first words ever said about the one on the floor were "he is on the
  // floor in there again." Now: the second form once the first has been drawn, this run of tries.)
  function hint(text, seconds = null, once = null, pri = 1, ok = null) { return voice.say(keyed(line(text, G.runs > 1 && voice.met[text] ? 2 : 1)), seconds, once, pri, text, ok); }
  // a line of LINES, once a night. ok: () => is it still so (asked when its turn comes: a line that waited is not said of something that has changed)
  const think = (key, pri = 1, ok = null) => voice.said[key] ? false : hint(key, null, key, pri, ok);
  const billAway = () => G.bill.state === "away", billOut = () => G.bill.state === "hunt";
  const ethDown = () => G.eth.state === "nest", ethUp = () => G.eth.state === "stir" || G.eth.state === "crawl";
  const clock = () => clockText(T.clockStart + G.t / 60);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  // a chapter mark, top left: the night turning
  function chapter(step, numeral = null) {      // numeral: a later night's chain is a different length, and counts its own (src/game/errands.js)
    const c = CHAPTERS[step]; if (!c) return;
    ui.chapter.innerHTML = `<b>${numeral ?? c[0]}</b>${c[1]}<i>${clock()}</i>`; G.chapT = T.chapterTime; extra("chapter");
  }

  // ---- where the player is
  const inRoom = () => uOf(camera.position) < P.roomEdge;
  // ---- the errands: what you are doing out there (they call win() and billEmerges() below)
  const errands = createErrands({
    camera, fromRoom, U, V, EYE, HALL_FLOOR, keys, velocity: ctx.velocity, P, T, G, sound, hint, think, chapter, clock, note, ui,
    extra: (name, o) => extra(name, o), body, kick, hands: () => hands, quiet: () => voice.clear(), door: ctx.door,
    out: () => { G.bill.restT = Math.max(G.bill.restT ?? 0, T.billDoorRest); },      // stepping out of the restroom
    billDist: () => { const b = ctx.bill(); return b && !b.hidden && G.bill.state !== "away" ? flat(b.anim.root.pos, camera.position) : Infinity; },
    scene: ctx.scene, LOOK: ctx.LOOK, tree: ctx.tree, isRaw: ctx.isRaw, inCorridor, lift: ctx.lift,
    win: (lines) => win(lines), billEmerges: () => billEmerges(),
    moment: (id) => director.moment(id),               // something just happened that the floor may answer (src/game/director.js)
    // a sudden noise (a knock, a dropped bag): if it fills the line, he has heard it, now
    addNoise(x) { G.noise = Math.min(1, G.noise + x); if (x >= 0.15) ethanHears(camera.position); if (G.noise >= 1 && G.bill.state !== "hunt") billEmerges(); },
    loud: (pos) => ethanHears(pos, "the lift"),         // a bang that is somewhere other than where you stand (the lift's doors)
  });
  // no wall between you and a point in the corridor. Two walls count: your room's, and the one between the corridor
  // and the lift lobby, which has the lobby's mouth in it. (That one did not: from up in the lobby, with him waiting
  // round the corner, his eyes could be "met" through it and the stare filled on nobody. Measured, drawing him and
  // not: he shows when the line from your eyes to him passes both faces of that wall inside the mouth, give or take
  // 15 cm for the width of him, and not otherwise.)
  const LOBBY_WALL = [5.3, 6.42];      // u of its two faces
  // (A position the floor has clamped sits on the wall's lobby face to the last bit, 6.42 less nothing you could
  // measure: taken as it came, that face was "between" someone backed against it and anyone in the lobby with them,
  // crossed at their own v, which is not in the mouth. So Ethan could not take anyone standing against that wall.
  // Beside the mouth, a point on that face is in the lobby.)
  const lobbySide = (u, v) => (Math.abs(u - LOBBY_WALL[1]) < 0.03 && (v < MOUTH[0] + 0.115 || v > MOUTH[1] - 0.115) ? LOBBY_WALL[1] + 0.03 : u);
  const sees = (p) => {
    const cv = vOf(camera.position), pv = vOf(p), cu = lobbySide(uOf(camera.position), cv), pu = lobbySide(uOf(p), pv);
    if (!(cu > P.door.u - 0.15 || pu < P.roomEdge)) return false;
    for (const u of LOBBY_WALL) if ((cu - u) * (pu - u) < 0) {
      const v = cv + (pv - cv) * (u - cu) / (pu - cu);
      if (v < MOUTH[0] - 0.15 || v > MOUTH[1] + 0.15) return false;
    }
    return true;
  };
  // what you carry, where you can see it: hung on the camera as drawn, after your body has been put on it
  const hands = createHands({ props: errands.props });
  body.after = (cam, yaw) => hands.place(cam, yaw);
  // the monitors' light on whatever is in your hand: there in your room, gone a few steps into the corridor
  const monitorsAt = fromRoom(P.monitors[0], P.monitors[1], P.monitors[2]), cold = [0, 0, 0];
  function coldHere() {
    const d = camera.position.distanceTo(monitorsAt), k = (inRoom() ? 0.34 : 0.05) * G.hum / (1 + (d / 1.7) ** 2), c = ctx.LOOK.cold;
    cold[0] = c.x * k; cold[1] = c.y * k; cold[2] = c.z * k; return cold;
  }

  // sounds that have been asked for but may not exist yet (the sound engine ignores a name it does not know;
  // this keeps them out of its counts too): ui_move, ui_pick, phone, chapter
  const extra = (name, o) => { if (sound.SOUNDS[name]) sound.play(name, o); };
  // ---- the floor doing things of its own, and what is remembered from one session to the next
  const director = createDirector({
    G, T, P, camera, fromRoom, U, V, HALL_FLOOR, sound, extra, kick, think, body, errands, note, velocity: ctx.velocity,
    anderson: () => ctx.anderson(), tree: ctx.tree ? [ctx.tree.dot(U), ctx.tree.dot(V)] : P.tree,
    lift: ctx.lift,      // the lift by the tree: its doors are a piece of the capture that slides (src/main.js)
    loud: (pos) => ethanHears(pos, "the lift"),         // its doors, when it comes on its own, are a bang like any other
  });
  const records = createRecords();
  // the numbers a later night tightens (LATER), put back to the first night's before each one is applied
  const BASE = Object.fromEntries(Object.keys(LATER[0]).map((k) => [k, Array.isArray(T[k]) ? T[k].slice() : T[k]]));
  function applyLevel(level) {
    const set = (o) => { for (const [k, v] of Object.entries(o)) T[k] = Array.isArray(v) ? v.slice() : v; };
    set(BASE); if (level > 0) set(LATER[Math.min(level, LATER.length) - 1]);
  }
  // ---- the front end (src/game/front.js)
  const loads = (ctx.loads ?? []).map((l) => ({ name: l.name, done: false, promise: l.promise }));
  const front = createFront({
    opts, apply, ready: () => G.ready, loads: () => ctx.loadState?.() ?? loads, sound: (name) => extra(name),
    // out past the rules (src/main.js, src/game/interface.js): which device is in your hands, and what is remembered between sessions
    device: () => ctx.device?.() ?? "keys", padKind: () => ctx.padKind?.() ?? "xbox", fullscreen: () => ctx.fullscreen?.(), records: () => records.data,
    begin: () => begin(), free: () => goFree(), resume: () => resume(), toTitle: () => showTitle(), again: () => begin(true),
    // a night you have already reached, chosen on the title (src/game/front.js "nights"); a script's Enter on "begin" is never asked which
    beginAt: (level) => { G.level = Math.max(0, level | 0); G.startLevel = G.level; begin(); }, scripted: () => !!G.scripted,
    creditsCard: T.creditsCard,
    // "the place / is real": while that card of the credits is up, the lights are on (see creditsPlace below)
    creditsPlace: (k) => creditsPlace(k),
  });
  for (const l of loads) l.promise.then(() => { l.done = true; if (G.mode === "title") front.refresh(); }).catch(() => {});
  const LEGEND = "<b>wasd</b> move &nbsp; <b>shift</b> run &nbsp; <b>space</b> sneak &nbsp; <b>e</b> use &nbsp; <b>tab</b> phone &nbsp; <b>esc</b> pause";
  // ---- the picture goes soft behind anything you are reading: a menu, the pause, your phone, a sheet
  // of paper. It eases on the screen's own clock, because a paused night does not tick.
  function blurWant() {
    if (front.open && front.screen === "calibrate") return 0;                 // the brightness card is judged against the real picture
    if (front.open) return G.paused ? 1 : G.mode === "title" && front.screen !== "title" ? 0.75 : 0;
    if (G.mode !== "play") return 0;
    return errands.reading ? 0.62 : errands.phoneUp ? 0.26 : 0;
  }
  function soften(steps = 1) {
    for (let i = 0; i < steps; i++) { const want = blurWant(); G.blur += (want - G.blur) * 0.16; if (Math.abs(want - G.blur) < 0.004) G.blur = want; }
    if (ctx.film?.setBlur) ctx.film.setBlur(G.blur);
    else if (ctx.canvas) { const f = G.blur > 0.03 ? `blur(${(G.blur * 7).toFixed(1)}px)` : ""; if (ctx.canvas.style.filter !== f) ctx.canvas.style.filter = f; }   // (until the film can do it itself)
  }
  (function loop() { soften(); requestAnimationFrame(loop); })();

  // "the place is real." The credits say so; for the length of that card they also show it: the capture with the lights
  // on, from where the title looks into your room (the same picture the night began on, before you shut your eyes).
  // k: how far through the card (0..1), or anything below 0 when the card is over. Returns whether the place is showing.
  // Nothing happens if the lit capture has not arrived yet, or the lights are already on.
  const place = { on: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), veil: "0", lids: 0, from: null, to: null };
  function creditsPlace(k) {
    if (k >= 0 && !place.on) {
      if (!G.rawReady || ctx.isRaw()) return false;
      place.on = true; place.pos.copy(camera.position); place.quat.copy(camera.quaternion);
      place.veil = ui.veil.style.opacity || "0"; place.lids = G.mode === "won" ? 1 : 0;
      place.from = place.from ?? fromRoom(1.75, 5.3, EYE); place.to = place.to ?? fromRoom(-0.6, 6.3, 1.05);
      ctx.setRaw(true); ui.veil.style.transition = ""; ui.veil.style.opacity = 0; setLids(0);
    }
    if (k >= 0 && place.on) { camera.position.copy(place.from).lerp(place.to, 0.09 * ease(k)); camera.lookAt(place.to); ui.veil.style.opacity = 0; }
    if (k < 0 && place.on) {
      place.on = false; ctx.setRaw(false);
      camera.position.copy(place.pos); camera.quaternion.copy(place.quat); ui.veil.style.opacity = place.veil; setLids(place.lids);
    }
    return place.on;
  }
  // ================================================================ flow
  const setPlaying = (on) => document.body.classList.toggle("play", on);     // (the cursor goes while you are in the night)
  function clearSight() {
    ui.vig.style.opacity = 0; ui.noise.style.opacity = 0; ui.ring.style.opacity = 0; ui.hit.style.opacity = 0; ui.chapter.style.opacity = 0; G.chapT = 0;
    ui.setBars(0); ui.fill.style.width = 0; ui.flash.style.opacity = 0; setFov(FOV);
  }
  function unpause() { document.body.classList.remove("paused"); if (G.paused) { G.paused = false; sound.setPaused(false); } }
  function showTitle() {
    const gaveUp = G.mode === "play";
    unpause();
    if (gaveUp) sound.silence(1.5);                                // (whatever was sounding, the flush above all, does not ring on over the title)
    if (G.mode !== "won" && G.mode !== "free") { G.level = 0; G.startLevel = 0; }      // (back from the credits the nights go on, and from a look round; giving up starts them over)
    hands.reset(); director.stop(); errands.end(); errands.clear(); G.legendT = 0;
    G.mode = "title"; G.titleT = 0; G.runs = 0; G.deaths = {}; G.endData = null;
    ui.setCard(""); ui.veil.style.transition = ""; ui.veil.style.opacity = 0; setLids(0); clearSight();
    voice.clear(); errands.hideUI(); hideCreatures(); ctx.velocity.set(0, 0, 0);
    ctx.setRaw(false);      // (also when they are only asked for and still loading: they must not come on later, over a night)
    ctx.hud.innerHTML = ""; setPlaying(false);
    front.show("title");
  }
  function goFree() {
    unpause();
    try { errands.reset(); } catch { errands.end(); }       // (the place as a night finds it: the bag, the note, the rolls on the tree. The title had cleared them.)
    G.legendT = 0;
    G.mode = "free";
    ui.setCard(""); ui.veil.style.transition = ""; ui.veil.style.opacity = 0; setLids(0); clearSight(); voice.clear(); errands.hideUI();
    front.hide(); setPlaying(true); ctx.lock?.();
    ctx.hud.innerHTML = ctx.freeLegend; ctx.hud.style.opacity = 1;
    ctx.placeFree();
  }
  function hideCreatures() {
    ctx.bill()?.setVisible(false); ctx.anderson()?.setVisible(false); ctx.ethan?.()?.setVisible(false);
    const an = ctx.anderson(); if (an) an.eyeGlow = 1;
    G.bill.state = "away"; G.and.state = "away"; G.and.back = Infinity; G.eth.state = "away";
  }
  // A night begins: out through black (the title goes, or the last night does), then the intro.
  function begin(short = false) {
    sound.start(); setSound(opts.sound); unpause();
    wantLit(); if (ctx.litHere?.()) G.rawReady = true;      // (it may have come since by another way: R asks for it too)
    front.hide(); setPlaying(true); ctx.lock?.();
    if (G.triesLevel !== G.level) { G.tries = 0; G.triesLevel = G.level; }      // (a different night is a different count)
    G.mode = "intro"; G.short = short || !G.rawReady; G.runs++; G.tries++; G.endData = null; G.real = !G.scripted;
    ui.setCard(""); voice.newNight(); errands.reset(); clearSight(); hands.reset();      // (reset lays tonight's things out: the intro already looks at your room)
    hideCreatures();
    ctx.hud.innerHTML = ""; ctx.velocity.set(0, 0, 0);
    ui.veil.style.transition = "opacity 0.45s"; ui.veil.style.opacity = 1;
    G.ti = -0.5; G.introOn = false;
  }
  function enterPlay() {
    unpause(); creditsPlace(-1); ctx.unlatch?.();
    G.mode = "play"; G.t = 0; G.noise = 0; G.stare = 0; G.ritual = 0; G.cause = null; G.fear = 0; G.log.length = 0;
    G.heart = 0; G.wind = 0; G.dread = 0; G.contact = 0; G.blink.t = 0; G.blink.k = -1; G.scrape.gain = 0; G.kick = 0; G.adapt = 1; body.reset(); hands.reset();
    G.dir = { sight: false, past: false, white: false };
    G.stats = { ran: 0, stareMax: 0, calls: 0 };
    applyLevel(G.level);                               // the first night as written; later ones a notch harder (LATER)
    records.started({ save: G.real });
    ui.setCard(""); ui.veil.style.transition = ""; ui.veil.style.opacity = 0; setLids(0); clearSight();
    front.hide(); setPlaying(true); voice.newNight();
    ctx.setRaw(false);
    camera.position.copy(fromRoom(P.couch.stand[0], P.couch.stand[1], EYE));
    ctx.velocity.set(0, 0, 0);
    // the keys, for the first seconds of the first night; after that they are in the pause menu
    ctx.hud.innerHTML = LEGEND; ctx.hud.style.opacity = G.runs <= 1 ? 1 : 0; G.legendT = G.runs <= 1 ? T.legendTime : 0;
    // Anderson is already out there. Bill is not, yet.
    G.bill = newBill(); G.hit = null;
    ctx.bill()?.setVisible(false);
    // (a night that ended on the floor leaves the camera on its side)
    _eu.setFromQuaternion(camera.quaternion); _eu.z = 0; _eu.x = THREE.MathUtils.clamp(_eu.x, -1.2, 1.2); camera.quaternion.setFromEuler(_eu);
    G.and = newAnd("block"); G.near = 0; G.sneak = false;
    const an = ctx.anderson();
    if (an) { an.anim.teleport(fromRoom(P.andersonU, T.andersonBlockV, HALL_FLOOR), yawAlong(-1)); an.setVisible(true); an.eyeGlow = 1; }
    // ...and the one on the floor is where he is every night: the far corner of the lift lobby, facing its mouth
    const et = ctx.ethan?.();
    G.eth = newEth(et && !G.noEthan ? "nest" : "away");
    if (et) {
      const at = fromRoom(P.ethan.nest[0], P.ethan.nest[1], HALL_FLOOR);
      G.eth.homeYaw = yawTo(at, fromRoom(P.ethan.mouth[0], P.ethan.mouth[1], HALL_FLOOR));
      et.anim.teleport(at, G.eth.homeYaw); et.anim.want.look = null; et.anim.want.rear = 0; et.anim.want.speed = 0;
      et.setVisible(G.eth.state !== "away");
    }
    errands.reset();
    // which of the floor's own moments tonight has: the same ones on a first night, a different hand after that
    director.reset(G.level, G.real ? records.data.nights : 1 + G.level);
    chapter("go");
    if (G.runs <= 1) voice.met = {};                   // (a first try: nothing has been read yet)
    think("wake", 0);                                  // (a remark: anything that is a rule goes in front of it. "and i have to pee." is asked in update, until it has been said.)
    note("play");
  }
  function caught(who, why) {
    if (G.mode !== "play") return;
    body.bake(camera);
    G.mode = "caught"; G.cause = why; G.ct = 0; G.who = who;
    note("caught: " + why);
    sound.play("sting"); sound.play("gasp", { gain: 0.9 });
    ctx.velocity.set(0, 0, 0); errands.hideUI(); voice.clear();
    kick(0.4, who === "ethan" ? "thud" : "white"); G.dir.white = false;       // (white is Anderson's eyes; nothing of Ethan's is light)
    ctx.hud.style.opacity = 0; G.legendT = 0; ui.chapter.style.opacity = 0; G.chapT = 0; ui.noise.style.opacity = 0; ui.ring.style.opacity = 0; ui.fill.style.width = 0;
    G.hit = { q: camera.quaternion.clone(), p: camera.position.clone() };      // where you were when he took hold of you
    // he is in your face: an arm's length away, wherever you were looking
    camera.getWorldDirection(_f); _f.y = 0; if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1); _f.normalize();
    const all = { bill: ctx.bill(), anderson: ctx.anderson(), ethan: ctx.ethan?.() }, c = all[who];
    for (const k in all) if (k !== who) all[k]?.setVisible(false);
    if (who === "ethan") {
      // He is not put anywhere: he is at your feet already. He comes up off the floor at you, and you go down to him.
      if (c) { c.anim.want.speed = 0; c.anim.want.look = camera.position; c.anim.want.rear = 1; c.hiss(); extra("eth_hiss", { pos: c.headWorld(_e), gain: 1.8 }); }      // (asked for here: the night's own block, which hears his events, does not run once you are caught)
      G.eth.state = "kill";
      return;
    }
    if (c) {
      const pos = camera.position.clone().addScaledVector(_f, who === "bill" ? 0.95 : 0.6); pos.y = c.anim.root.pos.y;
      c.anim.teleport(pos, Math.atan2(-_f.x, -_f.z)); c.setVisible(true);
      c.anim.want.speed = 0; c.anim.want.look = camera.position;
    }
    if (who === "bill") G.bill.state = "kill"; else G.and.state = "kill";
  }
  // The blade landed. Nothing is moved or turned for you: you saw it come, and now you go where it sends you.
  function struck(travel) {
    if (G.mode !== "play") return;
    body.bake(camera);
    G.mode = "struck"; G.cause = "bill"; G.ct = 0; G.who = "bill"; G.bill.state = "kill";
    note("struck");
    sound.play("bill_hit"); sound.play("sting", { gain: 0.55, delay: 0.03 });
    ctx.velocity.set(0, 0, 0);
    ctx.anderson()?.setVisible(false);
    // which side of you it came from decides which way you fall: with the blade
    camera.getWorldDirection(_f); _f.y = 0; _f.normalize();
    const right = _c.crossVectors(_f, camera.up).normalize();
    travel.y = 0; if (travel.lengthSq() < 1e-6) travel.copy(right); travel.normalize();
    const side = travel.dot(right) >= 0 ? 1 : -1;
    G.hit = { q: camera.quaternion.clone(), p: camera.position.clone(), dir: travel.clone(), side, floor: HALL_FLOOR + 0.24, film: kick(1, "cold") };
    errands.hideUI(); voice.clear();
    ctx.hud.style.opacity = 0; G.legendT = 0; ui.chapter.style.opacity = 0; G.chapT = 0; ui.noise.style.opacity = 0; ui.setBars(0); ui.fill.style.width = 0;
  }
  // How a night ends badly: [the card's title, what happened, what to do about it]
  const ENDS = {
    "anderson-stare": ["he saw you see him", "you held his eyes too long.", "meet them to stop him, and only for a moment. he leaves from one place: your door. meet his eyes there. three seconds."],
    "anderson-close": ["too close", "he reached you.", "he comes whenever you are not meeting his eyes, and he will not move for you. he only leaves from your door. meet his eyes there. three seconds."],
    past: ["no way round", "he does not let you by.", "he keeps to the far side of you and will not move for you. the way home is yours. the way round him is not. he only leaves from your door. meet his eyes there. three seconds."],
    bill: ["he heard you", "the blade did not miss.", "walk, or hold {sneak} and sneak. stand still and let it go quiet. if he comes, your room is the only place he will not follow. when the blade goes back over his shoulder, get out from under it. if it misses, go past him before he has it up again."],
    ethan: ["on the floor", "he was quicker along it than you.", "he lies still by the lifts until he hears something: a step, the bag, a bang, the lift's doors. hold {sneak} in there, and keep wide of him. if he hisses, walk straight out, away from him: he stops where the lobby stops. running brings the sword."],
  };
  function die() {
    G.mode = "dead"; G.endT = 0;
    sound.silence(T.deathSilence);                 // the cut is to black and to nothing
    hideCreatures(); errands.end(); clearSight(); voice.clear(); ctx.hud.innerHTML = ""; hands.reset();
    ui.veil.style.transition = ""; ui.veil.style.opacity = 1;
    director.stop(); records.died(G.cause, { save: G.real });
    G.deaths[G.cause] = (G.deaths[G.cause] ?? 0) + 1;
    // (the same death, for the records; but he did not creep up on you, you tried to go round him, and the card says that)
    const [title, what, tip] = (G.past && G.cause === "anderson-close" ? ENDS.past : ENDS[G.cause]) ?? ["you did not make it", "", ""]; G.past = false;
    G.endData = { mark: `night ${G.runs}`, title, behind: String(G.runs).padStart(2, "0"), lines: [what, keyed(tip)].filter(Boolean),
      foot: `${clock()} &nbsp;&middot;&nbsp; awake ${mmss(G.t)} &nbsp;&middot;&nbsp; ${errands.X.peed ? "you had peed" : "you had not peed"}` };
  }
  // Bed. The only way the night ends well. lines: what the errands have to say about you.
  function win(lines = []) {
    if (G.mode !== "play") return;
    body.bake(camera);
    G.mode = "won"; G.endT = 0;
    note("won");
    hideCreatures(); errands.end(); clearSight(); voice.clear(); ctx.hud.innerHTML = ""; hands.reset();
    ctx.velocity.set(0, 0, 0); extra("blanket", { delay: 0.35 });
    const d = G.deaths, eyes = (d["anderson-stare"] ?? 0) + (d["anderson-close"] ?? 0), sword = d.bill ?? 0, floor = d.ethan ?? 0;
    const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : n + " times");
    const how = [eyes ? `the one who watches got you ${times(eyes)}` : "", sword ? `the sword, ${times(sword)}` : "", floor ? `the one on the floor, ${times(floor)}` : ""].filter(Boolean).join(". ");
    const verdict = G.t < 300 ? "under five minutes. suspicious." : G.t > 900 ? "a quarter of an hour, to pee." : "";
    // what the night goes down as (src/game/records.js): kept only if it was begun from the menu
    director.stop();
    const X = errands.X, night = { seconds: G.t, tries: G.tries, washed: X.washed, knocks: X.knockTotal, drops: X.drops, ran: G.stats.ran, stareMax: G.stats.stareMax, calls: G.stats.calls, misses: G.bill.misses, level: G.level, streak: G.level - (G.startLevel ?? 0) + 1, ethWoke: ctx.ethan?.() && !G.noEthan ? G.eth.byYou : null };      // (what you woke him by: not the lift's doors)
    const got = records.won(night, { save: G.real });
    const earned = got.earned.length ? `earned: ${got.earned.map((a) => a.name).join(". ")}.` : "";
    G.endData = { mark: G.level > 0 ? LATER_NAMES[Math.min(G.level, LATER_NAMES.length) - 1] : G.runs > 1 ? `night ${G.runs}` : "the night", title: "back in bed", behind: clock().replace(" am", ""), sub: `${clockText(T.clockStart)} &rarr; ${clock()}`,
      lines: [...lines, Math.max(G.runs, G.tries) > 1 ? `it took ${Math.max(G.runs, G.tries)} nights.${how ? " " + how + "." : ""}` : "first try. nobody will believe you.", verdict, earned].filter(Boolean),
      foot: `awake ${mmss(G.t)} &nbsp;&middot;&nbsp; ${got.best ? "your best" : "best " + got.bestText}`,
      earned: got.earned, best: got.best, night };
    // you lie down where you woke up, look at the ceiling, and your eyes close
    const c = P.couch;
    G.winP.copy(fromRoom(c.sit[0], c.sit[1], c.sit[2] - 0.2));
    G.winQ.setFromRotationMatrix(_m.lookAt(G.winP, fromRoom(c.look[0], c.look[1], c.look[2] + 2.2), camera.up));
  }

  // ---- pause: Esc, or the browser taking the mouse back
  // why: a line under the menu when it was not you who stopped the night (the controller went away: src/game/interface.js)
  function pause(why = null) {
    if (G.mode !== "play" || G.paused) return;
    G.paused = true; keys.clear(); ctx.velocity.set(0, 0, 0); setPlaying(false); document.body.classList.add("paused");     // (what was over the picture steps back while the menu is up)
    front.show("pause", { clock: `${clock()} &nbsp;&middot;&nbsp; night ${G.runs}`, behind: clock().replace(" am", ""), why: typeof why === "string" ? why : null });
    sound.setPaused(true);
  }
  function resume() {
    if (!G.paused) return;
    G.paused = false; front.hide(); setPlaying(true); ctx.lock?.(); keys.clear(); ctx.velocity.set(0, 0, 0);     // you come back standing still, with nothing held
    document.body.classList.remove("paused");
    sound.setPaused(false);
  }
  let hadLock = false;
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement) hadLock = true;
    else if (hadLock) { hadLock = false; pause(); }
  });

  // ---- intro: the couch, daylight; eyes close; 4:07 am; eyes open in the dark; stand up
  const INTRO = { day: 3.4, dark: 4.9, clock: [5.2, 7.3], open: [7.3, 9.0], stand: [9.0, 10.4] };
  function setLids(k) { const h = (k * 51).toFixed(2) + "%"; ui.lidTop.style.height = h; ui.lidBot.style.height = h; }
  function introCamera(k) {
    const c = P.couch, a = fromRoom(c.sit[0], c.sit[1], c.sit[2]), b = fromRoom(c.stand[0], c.stand[1], EYE);
    camera.position.lerpVectors(a, b, ease(k));
    const sway = Math.sin(G.ti * 0.7) * 0.05;
    camera.lookAt(fromRoom(c.look[0] + sway, c.look[1], c.look[2] + 0.25 * ease(k) + 0.03 * Math.sin(G.ti * 0.45)));
  }
  function intro(dt) {
    const s0 = G.ti; G.ti += dt; const s = G.ti;
    if (s < 0) return;                               // still going out through black
    if (!G.introOn) {
      G.introOn = true; ui.veil.style.transition = ""; ui.veil.style.opacity = 1;
      if (G.short) { ctx.setRaw(false); setLids(1); G.ti = INTRO.dark; } else { ctx.setRaw(true); setLids(0); G.ti = 0; }
      introCamera(0); return;
    }
    if (s0 < 1.1 && s >= 1.1 && s < INTRO.dark) voice.say("just resting my eyes.", 2.2, null, 2);
    if (s < INTRO.dark) {
      // daylight. A heavy blink, then they stay shut.
      ui.veil.style.opacity = 1 - ease(s / 0.9);
      const d = INTRO.day;
      setLids(s < d ? 0 : s < d + 0.3 ? 0.7 * ease((s - d) / 0.3) : s < d + 0.65 ? 0.7 - 0.5 * ease((s - d - 0.3) / 0.35) : 0.2 + 0.8 * ease((s - d - 0.65) / 0.7));
    }
    if (s0 < INTRO.dark && s >= INTRO.dark) { ctx.setRaw(false); ui.veil.style.opacity = 1; setLids(1); }
    if (s >= INTRO.dark) {
      const [c0, c1] = INTRO.clock, [o0, o1] = INTRO.open;
      if (s >= c0 && s0 < c0) ui.setCard(clockText(T.clockStart), G.runs > 1 ? [`night ${G.runs}`] : G.level > 0 ? [LATER_NAMES[Math.min(G.level, LATER_NAMES.length) - 1]] : []);
      if (s >= c0 && s < c1) ui.card.style.opacity = Math.min(ease((s - c0) / 0.5), 1 - ease((s - (c1 - 0.5)) / 0.5));
      if (s >= c1 && s0 < c1) { ui.setCard(""); ui.veil.style.opacity = 0; }
      // the eyes come open slowly, and not all at once
      if (s >= o0 && s0 < o0) extra("yawn");
      if (s >= INTRO.stand[0] && s0 < INTRO.stand[0]) extra("blanket");
      if (s >= o0) { const k = (s - o0) / (o1 - o0); setLids(1 - (k < 0.35 ? 0.45 * ease(k / 0.35) : k < 0.5 ? 0.45 - 0.2 * ease((k - 0.35) / 0.15) : 0.25 + 0.75 * ease((k - 0.5) / 0.5))); }
    }
    introCamera((s - INTRO.stand[0]) / (INTRO.stand[1] - INTRO.stand[0]));
    if (s >= INTRO.stand[1]) enterPlay();
  }

  // ================================================================ rules, once a frame
  function before(dt) {
    if (G.mode === "intro") intro(dt);
    else if (G.mode === "title") {
      // the room at night, held: the camera barely breathes, and drifts across the desk and back
      const t = (G.titleT += dt);
      camera.position.copy(fromRoom(TITLE.at[0] + 0.1 * Math.sin(t * 0.09), TITLE.at[1] + 0.05 * Math.sin(t * 0.13 + 1), TITLE.at[2] + 0.012 * Math.sin(t * 0.23)));
      camera.lookAt(fromRoom(TITLE.look[0], TITLE.look[1] + 0.3 * Math.sin(t * 0.045), TITLE.look[2] + 0.035 * Math.sin(t * 0.17)));
    }
  }
  const TITLE = { at: [1.75, 5.3, EYE - 0.08], look: [-0.3, 7.9, 1.0] };
  const feel = { camera, velocity: ctx.velocity, active: false, walkSpeed: T.walkSpeed, runSpeed: T.runSpeed, wind: 0, fear: 0 };
  const heard = { playing: false, fear: 0, wind: 0, camera: camera.position, forward: G.fwd, inRoom: true, hum: 1, contact: 0, scrape: null, humPos: null, farPos: null };
  // somewhere a long way down the corridor, for the building's own noises
  const farPos = (r) => fromRoom(P.corridorU + 0.6, clamp(vOf(camera.position) + (r < 0.5 ? -1 : 1) * (8 + 7 * r), -4, 40), 1.2);
  // where he would come from if you called him now (the same choice billEmerges makes)
  const stir = { lobby: null, end: null };
  function stirAt() {
    stir.lobby = stir.lobby ?? fromRoom(P.lobby.spawn[0], P.lobby.spawn[1], 1.0); stir.end = stir.end ?? fromRoom(P.corridorU, P.corridorEnd, 1.0);
    const pv = vOf(camera.position);
    return pv >= T.billLobbyUntil && pv < T.billEndUntil ? stir.end : stir.lobby;
  }
  function listen(dt, playing, fear) {
    camera.getWorldDirection(G.fwd);
    heard.playing = playing; heard.fear = fear; heard.wind = G.wind; heard.inRoom = inRoom(); heard.hum = G.hum; heard.contact = playing ? G.contact : 0;
    heard.sneak = G.sneak; heard.noise = playing && G.mode === "play" ? G.noise : 0; heard.billOut = G.bill.state !== "away";
    heard.inside = !!errands.inside; heard.dripPos = errands.stall.tap ?? null; heard.title = G.mode === "title" || G.mode === "intro";          // the restroom is its own small tiled room; the title has the room's fan under it, and so
                                                                         // has the black before you wake (it was five seconds of nothing at all: found by recording a played night)
    heard.stirPos = stirAt(); heard.near = G.mode === "play" ? G.near : 0; heard.nearPos = heard.near > 0 ? G.nearPos : null;
    heard.scrape = G.scrape.gain > 0.01 ? G.scrape : null; heard.humPos = heard.humPos ?? fromRoom(P.monitors[0], P.monitors[1], P.monitors[2]); heard.farPos = farPos;
    sound.update(dt, heard);
  }
  function update(dt) {
    // your body: worked out every tick, worn only when a frame is drawn (see src/game/body.js)
    feel.active = G.mode === "play" || G.mode === "free"; feel.wind = G.wind; feel.fear = G.heart;
    G.sneak = G.mode === "play" && sneakHeld(); feel.sneak = G.sneak;
    front.update(dt);
    errands.frame(G.mode === "play" ? coldHere() : null, director.lights.tree, G.hum ?? 1);
    feel.active = feel.active && !errands.inside;
    // the door: as the three seconds fill, the world narrows onto his face. Reading: you lean in.
    feel.focus = G.mode === "play" && G.ritual > 0.02 ? 0.25 + 0.75 * clamp(G.ritual / T.ritualTime, 0, 1) : 0;
    feel.lean = G.mode === "play" && errands.reading ? 1 : 0;
    const walked = body.update(dt, feel);
    camera.getWorldDirection(_f);
    hands.update(dt, { active: G.mode === "play" && !errands.inside, bag: errands.carrying, roll: errands.holdingRoll, slip: errands.holdingSlip,
      velocity: ctx.velocity, yaw: Math.atan2(-_f.x, -_f.z), phase: body.phase, move: body.move });
    if (walked.steps > 0 && feel.active) {
      if (G.sneak && !walked.running) sound.play(sound.SOUNDS.step_sneak ? "step_sneak" : "step_walk", { gain: (sound.SOUNDS.step_sneak ? 0.8 : 0.22) + 0.2 * Math.random() });
      else sound.play(walked.running ? "step_run" : "step_walk", { gain: walked.running ? 1 : 0.55 + 0.3 * Math.random() });
      if (G.mode === "play" && errands.carrying) sound.play("rustle", { gain: 0.8 + 0.4 * Math.random() });
      G.kick = Math.max(G.kick, (walked.running ? 1 : G.sneak ? 0.12 : 0.45) * (errands.carrying ? 1.6 : 1));     // the line jumps at every footfall: you can see what he hears
    }
    voice.update(dt);
    if (G.chapT > 0) { G.chapT -= dt; ui.chapter.style.opacity = (clamp(Math.min((T.chapterTime - G.chapT) / 0.8, G.chapT / 1.4), 0, 1) * 0.9).toFixed(3); }
    if (G.legendT > 0) { G.legendT -= dt; if (G.legendT <= 0) ctx.hud.style.opacity = 0; }
    if (G.mode === "caught") {
      // He has you. Three things happen, in order, and you can do nothing about any of them: you are
      // turned to face him; he draws you in, and the picture closes on his eyes as they come up; white.
      G.ct += dt;
      const floored = G.who === "ethan", beat = floored ? T.ethBeat : T.caughtBeat;
      const c = G.who === "bill" ? ctx.bill() : floored ? ctx.ethan?.() : ctx.anderson(), k = clamp(G.ct / beat, 0, 1), h = G.hit;
      const pull = ease((k - 0.12) / 0.78), white = floored ? 0 : ease((k - 0.7) / 0.3);
      if (c) {
        if (G.who === "bill") _e.copy(c.anim.root.pos).setY(c.anim.root.pos.y + 1.62); else if (floored) c.headWorld(_e); else c.eyeWorld(_e);
        if (floored) {
          // Ethan: your legs go from under you. You come down to where he is, and the last thing is his face coming up.
          _d.copy(_e).sub(h.p).setY(0); const far = _d.length(); if (far > 1e-4) _d.multiplyScalar(1 / far);
          camera.position.copy(h.p).addScaledVector(_d, Math.max(0, far - 0.5) * pull);
          camera.position.y = lerpN(h.p.y, HALL_FLOOR + T.ethDown, pull * pull) + 0.007 * pull * Math.sin(G.ct * 57);
        } else if (G.who !== "bill") {
          // His eyes come up, and only his eyes: the lens flares on them (the film's "white"), his face stays in the
          // dark. (Turning his eyeGlow up lit the skin round them red: the user, 2026-11-19: "only his eyes should glow!")
          c.eyeGlow = 1;
          if (k > 0.2 && white <= 0) { const f = 0.1 + 0.5 * ease((k - 0.2) / 0.5); G.dir.flare = Math.max(G.dir.flare ?? 0, f); kick(f, "white"); }
          _d.copy(_e).sub(h.p).setY(0); const far = _d.length(); if (far > 1e-4) _d.multiplyScalar(1 / far);
          camera.position.copy(h.p).addScaledVector(_d, Math.min(T.caughtPull, Math.max(0, far - 0.32)) * pull);
          camera.position.y = h.p.y - 0.035 * pull + 0.006 * pull * Math.sin(G.ct * 61);        // and down a little: his hand is on your face
        }
        _q.setFromRotationMatrix(_m.lookAt(camera.position, _e, camera.up));
        camera.quaternion.slerp(_q, 1 - Math.exp(-dt * 22));
      }
      setFov(FOV - (floored ? 9 : 20) * ease(k / 0.85));
      ui.setBars(T.ritualBars * ease(k / 0.2));
      if (floored) {
        // no white: the dark closes from the edges, red, the way it does under the blade
        const red = ease((k - 0.45) / 0.55);
        ui.hit.style.background = `radial-gradient(ellipse at 50% 62%, rgba(120,6,5,${(0.35 * red).toFixed(3)}) 0%, rgba(40,0,0,${red.toFixed(3)}) 68%)`;
        ui.hit.style.opacity = red > 0 ? 1 : 0;
      }
      if (white > 0 && !G.dir.white) { G.dir.white = true; kick(1, "white"); }
      ui.flash.style.opacity = (white * (ctx.film?.kick ? 0.55 : 0.95) * (T.calm ? 0.33 : 1)).toFixed(3);      // (reduce motion: a third of it, as the film's own jolts are)
      ui.vig.style.opacity = 1; ui.vig.style.setProperty("--hole", (62 - 26 * ease(k / 0.7)).toFixed(1) + "%"); G.fear = 1;
      if (G.ct >= beat) die();
    } else if (G.mode === "struck") {
      // the cut carries you over: thrown sideways, the floor comes up, the world goes red
      G.ct += dt;
      const h = G.hit, k = clamp(G.ct / T.struckBeat, 0, 1), fall = k * k, out = 1 - (1 - k) ** 3, snap = 1 - (1 - clamp(G.ct / 0.16, 0, 1)) ** 2;
      camera.position.copy(h.p).addScaledVector(h.dir, 0.42 * out);
      camera.position.y = lerpN(h.p.y, h.floor, fall);
      _q.setFromAxisAngle(_a.set(0, 1, 0), -h.side * (0.5 * snap + 0.25 * out));                       // the head goes with the blade
      camera.quaternion.copy(_q).multiply(h.q);
      camera.quaternion.multiply(_q.setFromAxisAngle(_a.set(0, 0, 1), -h.side * (0.35 * snap + 1.0 * fall)));   // and over, onto your side
      camera.quaternion.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), -0.12 * snap + 0.3 * fall));
      const cold = Math.max(0, 1 - G.ct / 0.09), red = Math.min(1, G.ct / 0.07) * (0.5 - 0.3 * k);
      ui.hit.style.background = cold > 0.02 && !h.film ? `rgba(190,235,255,${(0.75 * cold).toFixed(3)})` : `radial-gradient(ellipse at ${h.side > 0 ? 30 : 70}% 45%, rgba(150,8,6,${red.toFixed(3)}) 0%, rgba(60,0,0,${Math.min(1, red * 1.25).toFixed(3)}) 70%)`;
      ui.hit.style.opacity = 1;
      ui.vig.style.opacity = 1; G.fear = 1;
      if (G.ct >= T.struckBeat) die();
    } else if (G.mode === "dead" || G.mode === "won") {
      G.endT += dt;
      if (G.mode === "won" && !place.on) {            // (not while the credits have the lights on: creditsPlace)
        camera.quaternion.slerp(G.winQ, 1 - Math.exp(-dt * 3.2)); camera.position.lerp(G.winP, 1 - Math.exp(-dt * 1.4));
        setLids(ease((G.endT - 0.5) / (T.winDark - 0.5))); ui.veil.style.opacity = ease((G.endT - T.winDark) / 0.8);
      }
      // the card comes up out of the black once the silence has had its moment
      if (!front.open && G.endData && G.endT >= (G.mode === "won" ? T.winCard : 0.9)) {
        front.show(G.mode === "won" ? "end" : "dead", G.endData, 500); setPlaying(false);
        if (G.mode === "won") { G.runs = 0; G.tries = 0; G.deaths = {}; G.level++; }           // the next night starts its own count, and is a notch harder (LATER)
      }
    }
    const ending = G.mode === "caught" || G.mode === "struck";
    if (G.mode !== "play") {
      G.heart = ending ? 1 : Math.max(0, G.heart - dt * T.fearFall); G.scrape.gain = 0; G.contact = 0;
      ctx.film?.setStress(ending ? 1 : 0);
      // the room is still there in the dark before you open your eyes, and until the last door shuts
      listen(dt, ending || (G.mode === "intro" && G.ti >= INTRO.dark) || (G.mode === "won" && G.endT < T.winDark), ending ? 1 : 0);
      return;
    }
    G.t += dt;
    const cam = camera.position, pu = uOf(cam), pv = vOf(cam), speed = ctx.velocity.length();
    errands.update(dt, speed);
    if (G.mode !== "play") return;                 // you lay down
    director.update(dt);                           // the floor's own moments (they touch no rule)
    if (speed > 1.3) G.stats.ran += dt;
    if (G.t < 90) think("pee", 0);                  // (the premise: asked until it has been on the screen. Asked once, a rush for the door lost it for the night.)
    if (pu > 1.9) think("hall", 0);                 // (on your way across the room: said at the threshold it was still on the screen when the first rule line was due)
    if (pu > P.door.u - 0.25 && !errands.X.knowTrash) think("bedNote", 0, () => !errands.X.knowTrash);      // through your own door without reading what is on it
    if (errands.X.flushed && pu < P.roomEdge && G.bill.state !== "away") think("home", 0);
    // your eyes: they open up out in the corridor, and the monitors glare when you come back to them
    G.adapt += ((pu < P.roomEdge ? 1 : T.adaptDark) - G.adapt) * Math.min(1, dt / T.adaptTime);

    // ---- noise
    const running = speed > 1.3;
    if (G.bill.state === "hunt") G.noise = 1;
    else if (running) G.noise += dt / T.noiseRun;
    else if (speed > 0.3 && G.sneak) G.noise += errands.carrying ? dt / T.sneakBag : -dt / T.sneakDrain;      // slow enough to be quiet (the bag still rustles)
    else if (speed > 0.3) G.noise += dt / T.noiseWalk * (errands.carrying ? T.bagNoise : 1);
    else G.noise -= dt / T.noiseDrain;
    G.noise = clamp(G.noise, 0, 1);
    G.wind = clamp(G.wind + (running ? dt / T.windRun : speed > 0.3 ? -dt / (T.windRest * 2.5) : -dt / T.windRest), 0, 1);
    if (G.noise > 0.72 && G.bill.state === "away") think(errands.carrying ? "loudBag" : "loud", 1, billAway);
    if (errands.X.spot?.id === "liftBag" && G.eth.state === "nest") think("bagDown", 1, () => errands.carrying);      // about to put the bag down in his lobby
    if (G.noise >= 1 && G.bill.state !== "hunt") billEmerges();

    // ---- Anderson: the stare, the door, and being too close
    const an = ctx.anderson(), A = G.and;
    let contact = 0, fearA = 0;
    A.watch = "none"; A.contact = 0;
    if (an && !an.hidden && A.state !== "away" && !errands.inside) {
      const ap = an.anim.root.pos, dist = flat(ap, cam), pk = an.anim.peeking;
      camera.getWorldDirection(_f);
      const leaning = (pk === "in" || pk === "hold") && an.peekAmount > 0.6;
      if (leaning && A.state === "door") {
        // the one place his gaze is safe
        contact = an.eyeContact(cam, _f);
        if (contact > T.ritualContact) { G.ritual += dt; think("ritual", 3, () => G.and.state === "door"); }
        else G.ritual = Math.max(0, G.ritual - T.ritualDrain * dt);
        G.stare = Math.max(0, G.stare - dt / T.stareDrain);
        if (G.ritual >= T.ritualTime) andersonLeaves(T.andersonAway, "ritual");
        // ignore him long enough and he stops waiting: gone a few seconds, then out there again, in your way
        A.leanT += dt;
        if (A.state === "door" && A.leanT > T.leanPatience && G.ritual < 0.3) { andersonLeaves(T.sulkAway, "bored"); hint("bored"); }
      } else {
        G.ritual = 0;
        const visible = (A.state === "block" || A.state === "trail" || A.state === "door") && pk === "none" && dist < T.stareSight && sees(ap);
        contact = visible ? an.eyeContact(cam, _f) : 0;
        if (contact > 0.05) { G.stare += dt * contact / T.stareFill; if (G.stare > 0.25) { if (!think("gaze", 3)) voice.hurry("gaze"); } else if (contact > 0.5) think("gaze"); }      // (a quarter of the way to being taken, it is the only thing worth saying)
        else G.stare -= dt / T.stareDrain;
        G.stare = clamp(G.stare, 0, 1); G.stats.stareMax = Math.max(G.stats.stareMax, G.stare);
        if (G.stare >= 1) return caught("anderson", "anderson-stare");
        // Is he in front of your eyes at all? He moves on that: still while your eyes are on his,
        // creeping while he is merely in view, dashing when he is not (orderAnderson).
        const inView = pk === "none" && dist < T.creepSight && sees(ap) && onScreen(an.eyeWorld(_e));
        A.contact = contact; A.watch = !inView ? "none" : contact > T.creepHold[0] ? "eyes" : "seen";
        // in view is not enough: he comes on, slowly, until it is his eyes you are looking at
        // (measured as how far he has come, not as the gap closing: your own step toward him is not his)
        if (A.watch === "seen" && A.state === "trail") { A.seenAt = A.seenAt ?? ap.clone(); if (flat(ap, A.seenAt) > 0.8) think("creepSeen"); } else A.seenAt = null;
        if (inView) {
          // the first time tonight: you stop where you are
          if (dist < T.stareSight && think("eyes") && !G.dir.sight) {
            G.dir.sight = true; note("first sight");
            body.gesture("startle"); kick(0.22, "thud"); extra("sight"); sound.play("gasp", { gain: 0.5, delay: 0.08 });
            G.fear = Math.max(G.fear, 0.55); G.heart = Math.max(G.heart, 0.5);
          }
          // you look round, and he is nearer than he was
          if (A.unseen && A.lastSeen !== null && A.lastSeen - dist > T.creepStartle && A.state === "trail") {
            const k = clamp((A.lastSeen - dist) / 4, 0, 1), close = 1 - smooth(dist, 1.5, 4.5);
            sound.play("and_closer", { gain: 0.15 + 0.8 * k + 0.55 * close });
            if (close > 0.3) sound.play("gasp", { gain: 0.35 + 0.5 * close, delay: 0.05 });
            G.fear = Math.max(G.fear, 0.45 + 0.5 * close); G.heart = Math.max(G.heart, 0.35 + 0.5 * close);
            note("closer: " + A.lastSeen.toFixed(1) + " -> " + dist.toFixed(1));
            think("closer", 3); think("stops");
          }
          A.lastSeen = dist; A.unseen = false;
        } else A.unseen = true;
      }
      if (A.state !== "flee" && dist < T.andersonCatch) return caught("anderson", "anderson-close");
      fearA = Math.max(G.stare, A.state === "flee" ? 0 : 0.75 * (1 - smooth(dist, 1.2, 6.5)));
      G.contact = contact;
      G.near = A.state === "flee" ? 0 : 1 - smooth(dist, 1.5, 8); an.eyeWorld(G.nearPos);
      G.dread += ((A.state === "flee" ? 0 : 1 - smooth(dist, T.dreadNear, T.dreadFar)) - G.dread) * Math.min(1, dt * 2);
    } else { G.stare = Math.max(0, G.stare - dt / T.stareDrain); G.ritual = 0; G.contact = 0; G.near = 0; G.dread = Math.max(0, G.dread - dt * 0.6); }

    // ---- Bill
    const b = ctx.bill(), B = G.bill;
    let fearB = 0;
    if (b && !b.hidden && (B.state === "hunt" || B.state === "leave")) {
      const dist = flat(b.anim.root.pos, cam);
      // The cut. While the blade is live, sweep it from where it was last frame to where it is now and
      // see whether it passes through you: a standing body, floor to just over your head.
      b.bladeWorld(_a, _b); b.elbowWorld(_c);
      _a.lerp(_c, 0.999);                                         // from his elbow to the tip: up close it is the fist that lands
      // (...and on the one frame after it stops being live, the last of the way it came. The blade is live for a fixed
      // stretch of the stroke; tested only on frames that found it live, the end of that stretch went unswept, a
      // frame's worth of it: on his free-hand side the cut reached 6 cm less far than it should at 240 frames a second
      // and 23 cm less at 30. The same cut is now the same cut at any frame rate.)
      if (b.swingLive || B.live) {
        const y0 = HALL_FLOOR + 0.3, y1 = cam.y + 0.2;
        let near = 9;
        for (let i = B.live ? 1 : 4; i <= 4; i++) {
          const u = i / 4, ax = lerpN(B.pA.x, _a.x, u), ay = lerpN(B.pA.y, _a.y, u), az = lerpN(B.pA.z, _a.z, u), bx = lerpN(B.pB.x, _b.x, u), by = lerpN(B.pB.y, _b.y, u), bz = lerpN(B.pB.z, _b.z, u);
          for (let j = 0; j <= 12; j++) {
            const w = j / 12, x = ax + (bx - ax) * w, y = ay + (by - ay) * w, z = az + (bz - az) * w, dy = Math.max(y0 - y, 0, y - y1);
            near = Math.min(near, Math.hypot(x - cam.x, z - cam.z, dy));
          }
        }
        // (Nearer to him than his own body lets you stand, which only a wall at your back can hold you to, you are
        // inside his elbow: the sweep from elbow to tip went round you, and pinned in a lobby corner with him against
        // you every cut missed, for as long as you stood there. In front of him at that range it is his arm that lands.)
        if (dist < T.billBody - 0.1) { const hp = b.anim.root.pos, hy = b.anim.root.yaw; if ((cam.x - hp.x) * Math.sin(hy) + (cam.z - hp.z) * Math.cos(hy) > 0) near = 0; }
        B.near = Math.min(B.near ?? 9, near);
        if (near < T.billBladeHit) { B.struckThis = true; return struck(_d.copy(_b).sub(B.live ? B.pB : _b)); }
      }
      B.live = b.swingLive; B.pA.copy(_a); B.pB.copy(_b);
      for (const e of b.events) {
        if (e.type === "footfall") { sound.play("bill_step", { pos: e.pos ?? b.anim.root.pos, gain: 2.2 * (e.strength ?? 1) }); body.thump(dist, e.strength ?? 1); }
        if (e.type === "swingStart") { B.swings++; B.near = 9; B.side = Math.sign(pv - vOf(b.anim.root.pos)) || 1; note("bill swings"); think("swing", 3); sound.play("gasp", { gain: 0.5 }); }      // (your own gasp was louder than the blade: 0.8 until a played night was listened to)
        if (e.type === "swingStrike") sound.play("bill_whoosh", { pos: _b, gain: 3.2 });
        if (e.type === "swingSpent" && !B.struckThis) {
          B.misses++; note("bill misses by " + ((B.near ?? 9) - T.billBladeHit).toFixed(2)); think("miss", 3);
          sound.play("bill_thud", { pos: _b, gain: 3.2 });
          // the blade went past your head: you flinch away from the side it came down on
          camera.getWorldDirection(_f); _d.copy(_b).sub(cam);
          body.wind(Math.max(0, (B.near ?? 9) - T.billBladeHit), _f.x * _d.z - _f.z * _d.x > 0 ? 1 : -1);
          body.gesture("jolt"); kick(0.45, "thud");
          B.open = true; B.closing = 0;                               // bowed over it: for now there is a way past him
        }
        if (e.type === "swingEnd") { B.restT = T.billSwingRest; if (B.open) B.closing = T.billSwingRest; }
      }
      if (B.open && !B.closing && !b.swinging) B.closing = T.billSwingRest;  // (however that cut ended)
      if (B.closing > 0 && (B.closing -= dt) <= 0) B.open = false;         // he has the blade up again: he is in the way again
      if (B.shovedT > 0) B.shovedT -= dt;
      if (B.passing && (B.passT -= dt) <= 0) B.passing = false;            // you stayed in him: no grace for that
      // he is spent, and you have gone past him: the way home is open
      if (B.state === "hunt" && B.misses && !G.dir.past && B.side && Math.sign(pv - vOf(b.anim.root.pos)) === -B.side && Math.abs(pv - vOf(b.anim.root.pos)) > 0.5) { G.dir.past = true; note("past him"); think("past", 3); }
      fearB = B.state === "hunt" ? 0.45 + 0.55 * (1 - smooth(dist, 1.5, 9)) : 0.25 * (1 - smooth(dist, 2, 9));
      if (B.state === "hunt") {
        think("room", 1, billOut);                     // (asked for as he came; asked again here in case it was never drawn)
        // "my room" begins 0.6 m inside the door's face: standing in the doorway is still the corridor, and he still cuts
        G.doorT = pu >= P.roomEdge && pu < P.door.u + 0.15 ? (G.doorT ?? 0) + dt : 0;
        if (dist < 4.5 && G.doorT > 0.4) think("roomIn", 3, billOut);
      }
      if (b.swinging === "windup" || b.swinging === "strike") fearB = 1;
      G.scrape.gain = clamp((b.anim.sword?.scrape ?? 0) / 1.2, 0, 1); G.scrape.pos.copy(_b);
    } else G.scrape.gain = 0;
    if (an && !an.hidden) for (const e of an.events) {
      if (e.type === "footfall") sound.play("and_step", { pos: e.pos ?? an.anim.root.pos, gain: 3.2 * (e.strength ?? 1) });
      if (e.type === "peekFull") { sound.play("and_peek", { pos: an.eyeWorld(_e), gain: 1.4 }); sound.play("gasp", { gain: 0.5, delay: 0.12 }); think("door"); }
    }

    // ---- Ethan: what he hears, and being within his reach
    const et = ctx.ethan?.(), E = G.eth;
    let fearE = 0;
    if (et && !et.hidden && E.state !== "away" && !errands.inside) {
      const head = et.headWorld(_e), dH = flat(head, cam), dist = Math.min(dH, flat(et.anim.root.pos, cam)), mine = pu > T.ethFloor;
      if ((E.state === "nest" || E.state === "return") && !billOnHisFloor()) {
        // He goes by what he hears, and how far off he hears you depends on what your feet are doing. (On his way back
        // to his corner he has given you up: he has to hear you again, like any other time. With the sword in his lobby
        // he hears nothing: without that he was up, down and hissing every three quarters of a second.)
        const moving = speed > 0.3;
        // (Standing is only heard by him lying still. On his way back it turned him round a quarter of a second after
        // he gave up, for as long as you stood in the first step of the mouth: 125 hisses in five minutes.)
        const reach = (running ? T.ethHearRun : moving ? (G.sneak ? T.ethHearSneak : T.ethHearWalk) : E.state === "nest" ? T.ethHearStill : 0) * (moving && errands.carrying ? T.ethHearBag : 1);
        E.hear = clamp(E.hear + (dH < reach ? dt : -dt) / T.ethHearFor, 0, 1);
        if (E.hear >= 1) ethanWakes("heard you");
      }
      // the first time tonight you make him out in there
      // (The lines are asked for whenever he is in sight, not once: asked once, "hold {sneak}, and keep wide of him."
      // was lost to the hiss on any night you walked in on him, and never said at all if you first saw him already up.)
      if (dH < T.ethSight && sees(head) && onScreen(head)) {
        if (!E.seen) { E.seen = true; note("sees ethan"); if (E.state === "nest") { G.fear = Math.max(G.fear, 0.4); G.heart = Math.max(G.heart, 0.35); } }
        if (E.state === "nest") { if (!voice.said.floorUp) think("floor", 1, ethDown); think("floorQuiet", 1, ethDown); } else if (!voice.said.floor) think("floorUp", 1, ethUp);      // (first made out already up: at the edge of his floor, after the bag or a run woke him)
      }
      // (...with no wall between: `sees`, the same test his being seen uses. He had people standing in the mouth from
      // round the corner of the wall beside it, 0.7 m of wall on the line.)
      // (And by where he is, not by whose floor it is called: anywhere past the corridor's wall, T.ethSafe. Held to
      // "on his floor", his head came within 0.65 m of someone standing a hand's width short of it, and nothing happened.)
      if (pu > T.ethSafe && ((dH < T.ethCatch && sees(head)) || (flat(et.anim.root.pos, cam) < T.ethCatch && sees(et.anim.root.pos)))) return caught("ethan", "ethan");
      if (E.stepT > 0) E.stepT -= dt;
      for (const e of et.events) {
        // (eight hands and feet: a patter, not footsteps. One tap at most every twentieth of a second.)
        if (e.type === "step" && E.stepT <= 0) { E.stepT = 0.05; const k = e.strength ?? 0.3; extra("eth_step", { pos: e.pos ?? head, gain: k < 0.15 ? 0.7 : 8 * k }); }      // (0.7 for a limb only settling: hardly heard, and under the caption's floor; a step in a scuttle 2.4 to 4, which as played is about what one of Anderson's is)
        if (e.type === "hiss") extra("eth_hiss", { pos: head, gain: 1.4 });      // (a long dense sound: at 2.8 it was 5 dB over the blade on the floor, the loudest thing in the night. Now a little under it.)
        if (e.type === "lungeStart") { note("ethan springs at " + dH.toFixed(2)); extra("eth_spit", { pos: head, gain: 0.9 }); }
        if (e.type === "lungeLand") {
          extra("eth_step", { pos: e.pos ?? head, gain: 3.4 }); extra("eth_step", { pos: e.pos ?? head, gain: 2.8, delay: 0.045 }); body.thump(dist, 0.8);      // (all of him coming down at once)
          if (dist < 1.8) { body.gesture("jolt"); kick(0.3, "thud"); sound.play("gasp", { gain: 0.55 }); think("sprang", 3); }
        }
      }
      const up = E.state === "stir" || E.state === "crawl";
      fearE = up ? (mine ? 0.5 + 0.5 * (1 - smooth(dist, 1, 5)) : 0.35 * (1 - smooth(dist, 1.5, 6))) : mine ? 0.45 * (1 - smooth(dist, 1.2, 4.5)) : 0;
      if (et.lunging && mine) fearE = 1;
      if (up && !mine && E.wait > 0.6 && E.seen && dH < T.ethSight + 1 && sees(head) && onScreen(head)) think("floorOut", 0, ethUp);      // (only of someone you are looking at: said blind, it was about nobody)
    }

    // ---- what you feel
    G.fear += (Math.max(fearA, fearB, fearE) - G.fear) * Math.min(1, dt * 3);
    // the heart: up at once, down slowly. It is what you hear, and what the edges of your sight beat to.
    const want = Math.max(G.fear, 0.3 * G.wind);
    G.heart += (want - G.heart) * Math.min(1, dt * (want > G.heart ? T.fearRise : T.fearFall));
    G.pulse += dt * (62 + 88 * G.heart) / 60;
    const beat = Math.max(0, Math.sin(G.pulse * Math.PI * 2)) ** 6;
    const closeB = fearB > 0.45 ? (fearB - 0.45) / 0.55 : 0;                    // Bill within a few metres, or mid-swing
    ui.vig.style.opacity = clamp(0.95 * G.stare + 0.3 * fearB + 0.25 * closeB + 0.3 * Math.max(0, fearE - 0.45) + 0.3 * G.near * G.near + 0.12 * beat * G.heart * 3 + 0.7 * ease(body.focus), 0, 1);
    ui.vig.style.setProperty("--hole", (62 - 34 * G.stare - 12 * closeB - 6 * beat * G.heart - 16 * ease(body.focus)).toFixed(1) + "%");
    ctx.film?.setStress(Math.max(G.stare, 0.6 * G.heart));
    // stand still long enough, calm, and you blink: slow, and for a moment you see nothing
    const K = G.blink;
    if (K.k >= 0) { K.k += dt / T.blinkTime; setLids(K.k >= 1 ? 0 : Math.sin(Math.PI * K.k) ** 0.6); if (K.k >= 1) { K.k = -1; K.t = 0; K.next = T.blinkAfter[0] + Math.random() * (T.blinkAfter[1] - T.blinkAfter[0]); } }
    else if (speed < 0.1 && G.heart < 0.2) { K.t += dt; if (K.t > K.next) K.k = 0; }
    else K.t = Math.max(0, K.t - dt);
    G.kick *= Math.exp(-dt * 6);
    ui.noise.style.opacity = Math.max(G.noise > 0.02 ? 0.25 + 0.55 * G.noise : 0, 0.55 * G.kick);
    ui.noise.firstChild.style.width = (Math.min(1, G.noise + 0.06 * G.kick) * 100).toFixed(1) + "%";
    ui.noise.firstChild.style.transform = `scaleY(${(1 + 5 * G.kick).toFixed(2)})`;
    ui.noise.dataset.loud = G.noise > 0.72 ? "1" : "";
    const fz = ease(body.focus);
    ui.setBars(T.ritualBars * fz);
    ui.ring.style.opacity = G.ritual > 0.02 ? 0.5 + 0.35 * fz : 0;
    ui.ring.style.transform = `translate(-50%, -50%) scale(${(1 + 0.5 * fz).toFixed(3)})`;
    ui.fill.style.width = G.ritual > 0.02 ? (clamp(G.ritual / T.ritualTime, 0, 1) * 34).toFixed(2) + "vw" : 0;
    ui.arc.style.strokeDashoffset = (106.8 * (1 - clamp(G.ritual / T.ritualTime, 0, 1))).toFixed(1);
    listen(dt, true, G.heart);
  }

  // ================================================================ Ethan
  // He lies in the far corner of the lift lobby and goes by what he hears. Woken, he comes up off the floor and
  // hisses: that is the warning. Then he comes, in scuttles, a little slower than you walk, and from a body length
  // off he springs at where you are. He does not leave the lobby: once you are off his floor he waits at the edge
  // of it, then goes back to his corner and lies down again. (All of it mine: the user's words are "a floor zombie
  // that crawls like a creepy rigged spider", "you must keep your distance", "make him hiss".)
  const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
  const turnTo = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  // how far toward the corridor the middle of him may be, at this v: to the lobby's edge level with its mouth, 0.6 m
  // short of the wall beside it (half of him: his head and hands were in that wall, and he took people through its corner)
  const ethMinU = (v) => (v > P.ethan.mouthV[0] && v < P.ethan.mouthV[1] ? P.ethan.u[0] : P.ethan.inU);
  // with the sword hunting in there the floor is the sword's: he goes to his corner, and he does not hear you until it has gone
  const billOnHisFloor = () => { const b = ctx.bill(); return !!b && !b.hidden && G.bill.state === "hunt" && uOf(b.anim.root.pos) > T.ethFloor; };
  function ethanWakes(why) {
    const et = ctx.ethan?.(), E = G.eth;
    if (!et || et.hidden || (E.state !== "nest" && E.state !== "return") || G.mode !== "play" || billOnHisFloor()) return;
    const again = E.state === "return";                  // (not yet lain down: he is quicker about it)
    E.state = "stir"; E.t = again ? T.ethStir - T.ethStirAgain : 0; E.hear = 0; E.wait = 0; E.edgeT = 0;
    if (!again) { E.woken++; if (why !== "the lift") E.byYou++; }
    note(again ? "ethan turns back: " + why : "ethan wakes: " + why);
    et.hiss();
    const near = flat(et.anim.root.pos, camera.position) < 6;
    if (near && !again) { body.gesture("startle"); kick(0.2, "thud"); sound.play("gasp", { gain: 0.45, delay: 0.1 }); }      // (you jump once a waking)
    if (near) { G.fear = Math.max(G.fear, 0.6); G.heart = Math.max(G.heart, 0.5); }
    voice.drop("floor"); voice.drop("floorQuiet"); voice.drop("floorDown");      // (lines about him lying still, if they are up or waiting)
    // The one who listens hears it too. Once a waking: turning back before he has lain down is the same waking.
    // (Counted every time, one walk past his lobby with the bag put four hisses' worth on the line.)
    const billWas = G.bill.state, far = uOf(camera.position) <= T.ethFloor - 0.3, fills = !again && G.noise + T.ethHissNoise >= 1 && billWas !== "hunt";
    // What is said, and in what order. In there with him the hiss is what matters this second, and if it is also what
    // brings the sword, the sword's line is next. From the corridor it is only a sound from the lifts: the sword's line
    // comes first and the hiss's waits, and it never talks over one of theirs. (If the bag did it, it says so.)
    if (!far) think("hiss", 3);
    if (!again) G.noise = Math.min(1, G.noise + T.ethHissNoise);
    if (G.noise >= 1 && G.bill.state !== "hunt") billEmerges(far ? 3 : 2);
    if (far) think(errands.carrying ? "hissBag" : "hissFar", fills ? 1 : 2);
    if (!again && !fills && billWas === "away") think("hissLoud", 1, billAway);      // (only when it is so: the line has gone up, and he has not come yet)
  }
  // a bang, somewhere: does it reach him?
  function ethanHears(pos, why = "a bang") {
    const et = ctx.ethan?.();
    if (et && !et.hidden && (G.eth.state === "nest" || G.eth.state === "return") && flat(et.headWorld(_c), pos) < T.ethLoud) ethanWakes(why);
  }
  // main.js asks: what should he do this frame? false = he is not in the world
  function orderEthan(et, dt) {
    const E = G.eth, a = et.anim, W = a.want, cam = camera.position, Z = P.ethan;
    if (G.mode === "caught" && E.state === "kill") { W.speed = 0; W.look = cam; W.rear = 1; W.face = true; W.yaw = yawTo(a.root.pos, cam); return true; }
    if (G.mode !== "play" || E.state === "away") return false;
    const pu = uOf(cam), pv = vOf(cam), eu = uOf(a.root.pos), ev = vOf(a.root.pos);
    const mine = pu > T.ethFloor && !errands.inside;
    // toward a place on his floor (room frame), no further than the middle of him goes; returns how far off it is
    // (He goes where his nose points, and he cannot turn tightly at speed: asked only to "go there" he ran past the
    // place by a hand's width and swung wide coming round, a quarter of a metre off his floor in its corners. So:
    // near the place, or at the edge of his floor and pointing off it, he turns on the spot first.)
    const go = (u, v, speed, stop) => {
      // (the place on his floor nearest that one. His floor is two rectangles: all of the lobby 0.6 m in from the wall,
      // and a strip out to the lobby's edge level with its mouth. Clamped as one, someone against a jamb of the mouth
      // sent him to stand behind the wall beside it, 0.9 m off and no nearer, for as long as they stood there.)
      const va = clamp(v, Z.v[0], Z.v[1]), ua = clamp(u, Z.inU, Z.u[1]), vb = clamp(v, Z.mouthV[0], Z.mouthV[1]), ub = clamp(u, Z.u[0], Z.u[1]);
      const inner = Math.hypot(ua - u, va - v) <= Math.hypot(ub - u, vb - v);
      let tu = inner ? ua : ub, tv = inner ? va : vb;
      const far = Math.hypot(tu - eu, tv - ev);              // how far off the place itself is: what is answered, whichever way round he goes
      // (...and between the strip and the floor beside it he goes round by the strip's inner end, not across the end of
      // the wall: into it by a place a hand's width inside, out of it straight back first. The place used to be 2 cm
      // inside and he stops 5 cm short of anywhere: he never got in, and stood at the corner a metre from whoever was
      // against the jamb.)
      const beside = ev < Z.mouthV[0] + 0.04 || ev > Z.mouthV[1] - 0.04;
      const round = (tu < Z.inU - 0.02 && eu > Z.inU - 0.05 && beside) || (eu < Z.inU - 0.05 && (tv < Z.mouthV[0] || tv > Z.mouthV[1]));
      if (round) { tu = Z.inU + 0.05; tv = clamp(eu < Z.inU - 0.05 ? ev : tv, Z.mouthV[0] + 0.12, Z.mouthV[1] - 0.12); }
      const du = tu - eu, dv = tv - ev, d = Math.hypot(du, dv);
      if (!round && d <= stop) { W.speed = 0; return far; }
      W.yaw = Math.atan2(U.x * du + V.x * dv, U.z * du + V.z * dv);
      const off = Math.abs(turnTo(W.yaw, a.root.yaw)), fx = Math.sin(a.root.yaw), fz = Math.cos(a.root.yaw), fu = fx * U.x + fz * U.z, fv = fx * V.x + fz * V.z;
      const leaving = (eu < Z.u[0] && fu < 0) || (eu > Z.u[1] && fu > 0) || (ev < Z.v[0] && fv < 0) || (ev > Z.v[1] && fv > 0);
      if (leaving || (d < 0.7 && off > 0.5)) { W.speed = 0; W.face = false; } else W.speed = speed * clamp((round ? far : d) / 0.6, 0.3, 1);
      return far;
    };
    const billIn = billOnHisFloor();
    E.t += dt; if (E.lungeT > 0) E.lungeT -= dt;
    W.rear = 0; W.steady = false; W.face = true;
    const done = () => { E.px = cam.x; E.pz = cam.z; return true; };      // (where you were, for how far you moved by the next tick)
    if (E.state === "nest") {
      // Still. If you are in there with him his head finds you, and the rest of him does not move.
      W.speed = 0; W.yaw = E.homeYaw; W.face = false;
      W.look = mine && flat(a.root.pos, cam) < 5.5 ? cam : null;
    } else if (E.state === "stir") {
      W.speed = 0; W.look = cam; W.rear = 1; W.yaw = yawTo(a.root.pos, cam);
      if (E.t >= T.ethStir) { E.state = "crawl"; E.t = 0; E.wait = 0; E.edgeT = 0; note("ethan comes"); }
    } else if (E.state === "crawl") {
      W.look = cam;
      if (a.lunging) return done();                          // (he is in the air: nothing to tell him)
      if (billIn) { E.state = "return"; E.t = 0; note("ethan leaves the floor to the sword"); }
      else if (mine) {
        E.wait = 0; E.edgeT = 0;
        // What he goes for: where you are. At a run, where you will be when a spring gets there. (A walk can be sprung
        // at where it is and, straight away from him, still leave him behind. A run could not be caught at all: round
        // and round him at arm's length, most of a minute, with the sword a quarter of a minute off.)
        // (...by how far you actually moved this tick: the speed you asked for is not zeroed by a wall, and held at a
        // run into the jamb of the mouth it sent him to wait for you inside the wall.)
        const mvx = E.px === undefined || dt <= 0 ? 0 : (cam.x - E.px) / dt, mvz = E.px === undefined || dt <= 0 ? 0 : (cam.z - E.pz) / dt;
        const run = Math.hypot(mvx, mvz) > 1.3, lead = run ? T.ethLead : 0;
        const tx = _d.set(cam.x + mvx * lead, cam.y, cam.z + mvz * lead), tu = uOf(tx), tv = vOf(tx);
        const dH = flat(et.headWorld(_c), tx), aim = yawTo(a.root.pos, tx), dR = flat(a.root.pos, tx);
        // where a spring would set him down: only if that is on his floor
        const len = clamp(dR - (a.P.lungeStop ?? 0.45), 0.12, a.P.lungeLen ?? 1.1), lu = eu + (tu - eu) / Math.max(dR, 1e-4) * len, lv = ev + (tv - ev) / Math.max(dR, 1e-4) * len;
        const fits = lu > ethMinU(lv) - 0.1 && lu < Z.u[1] + 0.1 && lv > Z.v[0] - 0.1 && lv < Z.v[1] + 0.1;
        const near = run ? T.ethLungeRun : T.ethLunge[0];
        if (E.lungeT <= 0 && fits && dH > near && dH < T.ethLunge[1] && Math.abs(turnTo(aim, a.root.yaw)) < (run ? T.ethLungeConeRun : T.ethLungeCone) && et.lunge(tx)) { E.lungeT = run ? T.ethLungeRestRun : T.ethLungeRest; E.lunges++; }
        else go(tu, tv, T.ethSpeed, 0.05);
      } else {
        // You are off his floor. He comes to the lobby's mouth, level with you, where you can see him, and waits. (He
        // used to go to the point of his floor nearest you, which south of the mouth is behind the wall: from there he
        // had people through the corner of it.) Close by, he comes up off the floor at you and says so.
        if (go(Z.u[0] + 0.07, clamp(pv, Z.mouthV[0], Z.mouthV[1]), T.ethSpeed, 0.08) < 0.3) {      // (waiting, he keeps a hand's width back from as far as he can come)
          W.yaw = yawTo(a.root.pos, cam);
          E.wait += dt;                                      // (counted once he is there: counted from when he set off, he stood at the edge for a second)
          if (flat(a.root.pos, cam) < T.ethShow) { W.rear = 1; if ((E.edgeT += dt) > T.ethEdgeHiss) { E.edgeT = 0; et.hiss(); } }
        }
        if (E.wait > T.ethWait || E.t > 16) { E.state = "return"; E.t = 0; note("ethan goes back"); }
      }
    } else if (E.state === "return") {
      W.look = null; W.face = false; W.steady = true;
      if (go(Z.nest[0], Z.nest[1], T.ethSpeed * 0.8, 0.1) <= 0.1) {
        W.yaw = E.homeYaw;
        if (Math.abs(turnTo(E.homeYaw, a.root.yaw)) < 0.12) { E.state = "nest"; E.t = 0; E.hear = 0; note("ethan lies still"); const h = et.headWorld(_c); if (flat(h, cam) < T.ethSight + 1 && sees(h) && onScreen(h)) think("floorDown", 1, ethDown); }      // (a rule, so that the line about creeping past him comes after it)
      }
    }
    return done();
  }

  // ================================================================ Anderson
  function andersonLeaves(seconds, why) {
    const an = ctx.anderson(), A = G.and;
    if (!an || A.state === "away" || A.state === "flee") { A.back = Math.max(A.back, seconds); return; }
    note("anderson leaves: " + why);
    const a = an.anim, pv = vOf(camera.position), av = vOf(a.root.pos);
    if (a.peeking === "go" || a.peeking === "turn") an.cancelPeek();
    if (a.peeking === "in" || a.peeking === "hold") an.leave();                    // snaps back, runs the way he came
    else { a.want.speed = a.P.leaveSpeed; a.want.yaw = yawAlong(av >= pv ? 1 : -1); }
    A.state = "flee"; A.fleeT = 0; A.back = seconds; G.ritual = 0; G.stare = 0;
    voice.drop("door"); voice.drop("ritual");            // (lines about him at your door, up or waiting: he is not there)
    if (why === "ritual") {
      sound.play("and_flee", { pos: an.eyeWorld(_e), gain: 2.8 }); hint("gone", null, null, 2);
      body.gesture("release"); kick(0.3, "thud"); extra("exhale", { delay: 0.25 });       // it lets go of you all at once
    }
  }
  // main.js asks: what should he do this frame? false = he is not in the world
  function orderAnderson(an, dt) {
    const A = G.and, a = an.anim, cam = camera.position;
    if (G.mode === "caught" && A.state === "kill") { a.want.speed = 0; a.want.look = cam; a.want.loom = 1; return true; }
    if (G.mode !== "play") return false;
    const pu = uOf(cam), pv = vOf(cam), av = vOf(a.root.pos), dist = flat(a.root.pos, cam);
    if (A.state === "away") {
      if (G.bill.state === "away") A.back -= dt;
      if (A.back > 0) return false;
      // Back, out of sight, on the far side of you from your room: the way out is his, the way home is
      // always yours. Near the corridor's end there is nothing left beyond you, so he waits until you
      // have walked back toward the lifts, and then he is at the end, behind you.
      const base = pu > P.roomEdge ? pv : P.door.v[1];
      const v = Math.min(Math.max(base + T.andersonAhead, T.andersonBlockV), P.corridorEnd - 0.6);
      if (v - base < T.stareSight + 0.6 || errands.inside) { A.back = 2; return false; }
      a.teleport(fromRoom(P.andersonU, v, HALL_FLOOR), yawAlong(-1)); an.setVisible(true);
      A.state = "block"; A.aware = A.met; A.inRoomT = 0;                        // once he has met you tonight, he does not need to find you again
      A.lastSeen = null; A.unseen = false; A.darting = false; A.dartT = T.creepRest[1];
      note("anderson back at v " + v.toFixed(1));
    }
    a.want.look = cam; a.want.loom = 0;
    if (A.state === "flee") {
      A.fleeT += dt;
      if ((a.peeking === "none" && (dist > T.stareSight + 0.3 || A.fleeT > 4)) || A.fleeT > 6) { an.setVisible(false); A.state = "away"; note("anderson gone"); return false; }
      return true;
    }
    // he knows you have seen him once you have stood in the corridor within sight of him
    if (!A.aware && pu > P.door.u + 0.3 && dist < T.stareSight + 1) { A.aware = true; A.met = true; note("anderson aware"); }
    A.inRoomT = pu < P.roomEdge ? A.inRoomT + dt : 0;
    if (A.state === "door") {
      // on his way to your door, or at it. If you come back out before he has leaned, he stops where he is.
      if ((a.peeking === "go" || a.peeking === "turn") && pu > P.door.u + 0.25) { an.cancelPeek(); A.state = "trail"; }
      return true;
    }
    if (A.aware && A.inRoomT > T.doorDelay) {
      // he comes to your door, from whichever side he is on, and leans round it
      const side = av > (P.door.v[0] + P.door.v[1]) / 2 ? 1 : -1;
      an.peek({ jamb: fromRoom(P.door.u, P.door.v[side > 0 ? 1 : 0], HALL_FLOOR), into: U.clone().negate(), open: V.clone().multiplyScalar(-side) });
      A.state = "door"; A.leanT = 0; note("anderson to the door");
      return true;
    }
    // Out in the corridor he comes for you, on his side of you, and never gives ground. What you are
    // doing with your eyes decides how (A.watch, worked out in update):
    //   meeting his eyes   he is still (and the stare is filling)
    //   he is in view      he creeps: a slow crouched patter you can watch
    //   he is not          stillness, then a dash at full scurry, then stillness: every time you look
    //                      round he is nearer, and you heard it happen
    if (A.aware) A.state = "trail";
    let speed = 0;
    if (A.state === "trail" && !errands.inside) {
      const side = av >= pv ? 1 : -1, gap = Math.abs(av - pv);
      // You do not get past him. In the corridor there is no room to: it is 0.9 m wide, and so is his reach. At the
      // mouth of the lift lobby there was: with him waiting there, out by its far corner, a metre and a bit from
      // him, and he was behind you with the way home his for the rest of the night (or, with the roll in your hand,
      // the restroom yours without the door ever having been his). The side of you he is on is the side he keeps:
      // step back into the corridor beyond him and he has you. (The catch puts him in your face from wherever he
      // was: src/game.js caught().)
      // (Where he is now, not where he was when this tick began: he may have been put back into the corridor this
      // very tick, and the side taken from where he had been parked was the wrong one. And only within the couple of
      // metres a squeeze past him happens in.)
      const avNow = vOf(a.root.pos), sideNow = avNow >= pv ? 1 : -1;
      if (A.sideAt === undefined || G.t - A.sideAt > 0.5) A.side = sideNow;      // (taken when he begins to trail, and again after any other state)
      A.sideAt = G.t;
      // (The corridor's own floor only, u 4.0 and on: "past the edge of your room" took in the first steps of your
      // entry hall, and a sidestep there, with him parked in front of your door, was a catch from 1.3 m.)
      if (sideNow !== A.side && Math.abs(avNow - pv) > 0.05 && flat(a.root.pos, camera.position) < 2.4 && pu > 4.0 && pu < P.corridorU + 0.6) { note("past anderson at the mouth"); G.past = true; caught("anderson", "anderson-close"); return true; }
      const stop = pu < P.corridorU + 0.6 ? T.creepStop : T.creepLobbyGap;
      if (gap > stop) {
        if (A.watch !== "none") { speed = T.creepSeen * (1 - smooth(A.contact, T.creepHold[0], T.creepHold[1])); A.darting = false; A.dartT = T.creepRest[0]; }
        else if (gap > T.creepFar) speed = a.P.walkSpeed;
        else {
          A.dartT -= dt;
          if (A.dartT <= 0) {
            A.darting = !A.darting; const r = A.darting ? T.creepDart : T.creepRest;
            A.dartT = lerpN(r[0], r[1], rnd(A.darting ? 1 : 2)) * (A.darting ? lerpN(0.5, 1, smooth(gap, T.creepNear[0], T.creepNear[1])) : 1);
            if (A.darting && dist < T.creepSight) think("creep");
          }
          speed = A.darting ? a.P.walkSpeed : 0;
        }
        speed = Math.min(speed, (gap - stop) * 6);
        if (speed < 0.1) speed = 0;
      }
      if (speed > 0) a.want.yaw = yawAlong(-side);
      a.want.loom = 1 - smooth(dist, 1.6, 5);
    }
    a.want.speed = speed;
    return true;
  }

  // ================================================================ Bill
  function billEmerges(pri = 3) {
    const b = ctx.bill(), B = G.bill;
    if (!b) return;
    if (B.state === "leave") { B.state = "hunt"; B.inRoomT = 0; B.atDoorT = 0; note("bill turns back"); return; }
    if (!(errands.X.flushT > 2.5)) G.stats.calls++;      // (the flush always brings him: that one is not on you)
    const pv = vOf(camera.position);
    // He comes out of the dark ahead of you, so your room is always behind you, and never closer than
    // about 8 m (you hear him before you see the blade): from the lift lobby while you are well short of
    // it, from the far end after that. On the last stretch there is no "ahead" left, so he comes from the
    // lobby behind you and it is a race to the restroom door.
    // The flush is the one call you make from behind a door: he is already in the corridor, billFlushFrom metres short of it.
    const flushed = errands.X.flushT > 2.5 && errands.inside;
    const fromEnd = !flushed && pv >= T.billLobbyUntil && pv < T.billEndUntil;
    const spot = flushed ? [P.corridorU, Math.max(P.lobby.exitV, pv - T.billFlushFrom)] : fromEnd ? [P.corridorU, P.corridorEnd] : P.lobby.spawn;
    B.home = fromEnd ? [[P.corridorU, P.corridorEnd]] : [[P.corridorU, P.lobby.exitV], P.lobby.spawn];
    b.anim.teleport(fromRoom(spot[0], spot[1], HALL_FLOOR), flushed ? yawAlong(1) : fromEnd ? yawAlong(-1) : Math.atan2(-U.x, -U.z));
    b.setVisible(true);
    B.state = "hunt"; B.inRoomT = 0; B.atDoorT = 0;
    note("bill emerges from " + (flushed ? "the corridor" : fromEnd ? "the end" : "the lobby"));
    voice.drop("loud"); voice.drop("loudBag"); voice.drop("hissLoud");      // (up or waiting: no longer news)
    think("bill", pri); think("room", 1, billOut);
    sound.play("gasp", { gain: 0.6 });
    andersonLeaves(Infinity, "bill");            // Anderson does not share the corridor with him
  }
  // His body. main.js calls this from walk(), after it has moved you and before the floor has its say: pos is where
  // the step left you, vel your velocity. He is solid whenever he is in the world: in the corridor's strip he fills it
  // (you are held on your side of him, however you come at it); anywhere wider he is a circle you slide round. Being
  // against him is not death: the blade is. While a cut that missed has him bowed over it (B.open) the way past is
  // real but slow, a shoulder into him; once you are into that you finish it, and he cannot start a cut until you are
  // through and a moment after.
  const STRIP = [4.0, 5.3], MOUTH = [17.25, 20.08];                       // the corridor's strip (u), and the lift lobby's mouth along it (v), where there is room to go round
  const MOUTH_IN = [17.365 + 0.45, 19.965 - 0.45], LOBBY_IN = 6.42;        // where Bill can come through that mouth (its walkable width in src/world.json, less his own), and where the lobby proper begins (u)
  const MOUTH_JAMBS = [17.365, 19.965], WALL_WALK = [5.07, LOBBY_IN];       // the mouth's own jambs (v), and the two faces of the wall it is in, as the floor has them (u)
  // does the straight line between two points on this floor stay inside the mouth (v from lo to hi) wherever it passes a face of that wall?
  const throughMouth = (u0, v0, u1, v1, faces, lo, hi) => {
    for (const u of faces) if ((u0 - u) * (u1 - u) < 0) { const v = v0 + (v1 - v0) * (u - u0) / (u1 - u0); if (v < lo || v > hi) return false; }
    return true;
  };
  // Pressed against that wall, the floor's clamp leaves you exactly on its face, give or take the last bit of the number:
  // no face was "between" you and him then, and he walked the straight line to you through the wall (or, in the lobby's
  // corner, was sent back to the mouth and out again for as long as you liked). Which side of a wall you are on is a
  // matter of where the wall is: beside the mouth, a point on a face is on the floor's side of it.
  const offWall = (u, v) => (v >= MOUTH_JAMBS[0] && v <= MOUTH_JAMBS[1] ? u : Math.abs(u - WALL_WALK[0]) < 0.03 ? WALL_WALK[0] - 0.03 : Math.abs(u - WALL_WALK[1]) < 0.03 ? WALL_WALK[1] + 0.03 : u);
  function collide(pos, vel, dt) {
    const b = ctx.bill(), B = G.bill;
    if (G.mode !== "play" || !b || b.hidden || B.state === "away" || B.state === "kill") { B.passing = false; B.touching = false; B.mySide = 0; B.open = false; B.closing = 0; return; }
    const p = b.anim.root.pos, bu = uOf(p), bv = vOf(p);
    let pu = uOf(pos), pv = vOf(pos), du = pu - bu, dv = pv - bv;
    const d = Math.hypot(du, dv);
    if (B.open || B.passing) {
      if (d < T.billPassReach) {
        if (!B.passing) {
          // you are going for it. Which side of him: the one you are on if there is room for you there, or the wider one
          B.passing = true; B.passT = T.billPassFor; B.hitIt = false;
          const inHall = bu > STRIP[0] && bu < STRIP[1], roomP = inHall ? P.corridorU + 0.45 - bu : 9, roomM = inHall ? bu - (P.corridorU - 0.45) : 9;
          const fits = (s) => (s > 0 ? roomP : roomM) >= 0.38, mine = Math.abs(du) > 0.15 ? Math.sign(du) : 0;
          b.bladeWorld(_a, _c); const off = -Math.sign(uOf(_c) - bu) || 1;                 // (the side his blade is not on)
          B.passSide = mine && fits(mine) ? mine : fits(off) ? off : roomP >= roomM ? 1 : -1;
        }
        pos.addScaledVector(vel, -dt * (1 - T.billPassSlow));              // (part of the step you just took is taken back)
        // round him, not through him: as you come level you are slid out to that side, as far as his body is wide
        pu = uOf(pos); pv = vOf(pos); du = pu - bu; dv = pv - bv;
        const c = Math.abs(dv) < T.billPassLong ? Math.cos(Math.PI / 2 * dv / T.billPassLong) : 0, lack = T.billPassBody * c * c - du * B.passSide;
        if (lack > 0) pos.addScaledVector(U, B.passSide * Math.min(lack, T.billPush * 0.75 * dt));
        if (!B.hitIt && Math.hypot(du, dv) < T.billBody + 0.08) {
          B.hitIt = true; B.passes++; note("shoulders past");
          camera.getWorldDirection(_f); _d.copy(p).sub(pos);
          body.gesture("shoulder", { side: _f.x * _d.z - _f.z * _d.x > 0 ? 1 : -1 }); kick(0.3, "thud"); body.jar(0.012);       // (the shoulder that is nearer him)
          sound.play("shoulder", { gain: 1 });
          const yaw = b.anim.root.yaw; b.anim.shove?.((pos.x - p.x) * Math.cos(yaw) - (pos.z - p.z) * Math.sin(yaw) > 0 ? 1 : -1);     // and he takes it, on the side you went
        }
      } else if (B.passing) { B.passing = false; if (B.hitIt) B.shovedT = T.billShoved; }
      B.mySide = Math.sign(vOf(pos) - bv) || B.mySide; B.touching = false;
      return;
    }
    let need = 0, nu = 0, nv = 0;                                          // how far out you have to be, and which way out is
    const inStrip = pu > STRIP[0] && pu < STRIP[1] && bu > STRIP[0] && bu < STRIP[1] && !(pv > MOUTH[0] && pv < MOUTH[1]) && !(bv > MOUTH[0] && bv < MOUTH[1]);
    if (inStrip) {
      const side = B.mySide || Math.sign(dv) || 1, k = Math.min(1, Math.abs(du) / T.billBodyAcross);
      need = Math.max(0.2, T.billBody * Math.sqrt(1 - k * k)) - dv * side; nv = side; B.mySide = side;
    } else {
      need = T.billBody - d;
      if (d > 1e-4) { nu = du / d; nv = dv / d; } else nv = B.mySide || 1;
      if (Math.abs(dv) > 0.02) B.mySide = Math.sign(dv);                   // (out here the side you are on is just where you are)
    }
    if (need <= 0) { B.touching = false; return; }
    const push = Math.min(need, T.billPush * dt);
    pos.addScaledVector(U, nu * push).addScaledVector(V, nv * push);
    const into = -(vel.dot(U) * nu + vel.dot(V) * nv);                     // how fast you were going into him
    if (into > 0) vel.addScaledVector(U, nu * into).addScaledVector(V, nv * into);
    if (!B.touching) {
      B.touching = true;
      if (G.t - B.touchT > 0.8) {                                          // (a new meeting, not the same one after a shuffle of feet)
        B.blocks++; note("against bill");
        if (into > 0.5) { body.gesture("stopped"); body.jar(0.006); sound.play("shoulder", { gain: 0.4 }); }     // you walked into him: the same dull sound, a good deal less of it
        if (B.state === "hunt") think("blocked", 1);
      }
    }
    B.touchT = G.t;
  }
  // main.js asks: where is he going this frame? null = he is not in the world
  function orderBill(b, dt) {
    const B = G.bill, a = b.anim, p = a.root.pos, cam = camera.position;
    const face = () => Math.atan2(cam.x - p.x, cam.z - p.z);
    if (G.mode === "caught" && B.state === "kill") return { yaw: face(), speed: 0, ready: 1 };
    if (G.mode === "struck" && B.state === "kill") return { yaw: a.root.yaw, speed: 0, ready: 1 };          // he finishes the cut
    if (G.mode !== "play" || B.state === "away") return null;
    const pu = uOf(cam), pv = vOf(cam), bu = uOf(p), bv = vOf(p), dist = flat(p, cam);
    a.want.look = dist < 11 ? cam : null;
    if (B.state === "hunt") {
      // mid-cut he is committed: nothing here steers him until he has gathered himself
      // In open floor nobody goes round him: as he winds up he follows you at a little more than a run round him comes
      // to at your distance (track), so the only way out of a cut there is out of its reach, as in the corridor. And
      // at his elbow (hug) he keeps following as the blade falls: half a metre off and still going round, it fell
      // behind you every time.
      // ("Open floor" is wherever there is room to go round him: the lobby, its mouth, and the stretch of corridor in
      // front of the mouth, where his body is a round thing and not the width of the hall (collide). It used to mean
      // only "he is past the corridor's edge": stopped a step short of that, at the mouth, he could be walked round for
      // ever, his cuts all falling behind you.)
      const open = bu > WALL_WALK[0] + 0.25 || pu > P.corridorU + 0.6 || (bv > MOUTH[0] && bv < MOUTH[1]);
      // (At his elbow it is so in the corridor too. Against him there, a sidestep timed to each wind-up, the width of
      // the hall being enough at that range, put you 27 degrees off his nose as the blade came live and 52 as it was
      // spent: it missed by a hand's width every time, for as long as you kept the rhythm, and that was true before
      // any of the lobby's rules. A cut is got out of by getting out of its reach; that has not changed.)
      const elbow = dist < 0.85;
      if (a.swinging) return { yaw: a.root.yaw, speed: 0, ready: 1, track: open || elbow ? clamp(1.15 * T.runSpeed / Math.max(dist, 0.5), 1.6, 4.2) : 0, hug: elbow };
      B.restT -= dt;
      // close enough, and in front of him, and not in your room: he cuts
      const off = Math.atan2(Math.sin(face() - a.root.yaw), Math.cos(face() - a.root.yaw));
      // (...and with no wall between the two of you: against the lobby's side of the wall by its mouth he used to cut
      // from the corridor, through it)
      // (With the two of you in the corridor there is no wall to ask about: it is exactly as it always was.)
      const youOut = pu > P.corridorU + 0.6, heOut = bu > WALL_WALK[0] + 0.25, bU = offWall(bu, bv), pU = offWall(pu, pv);
      if (pu >= P.roomEdge && !errands.inside && dist < T.billSwingRange && Math.abs(off) < T.billSwingCone && B.restT <= 0 && !B.passing && !(B.shovedT > 0) && ((!youOut && !heOut) || throughMouth(bU, bv, pU, pv, WALL_WALK, MOUTH_JAMBS[0], MOUTH_JAMBS[1]))) {
        B.struckThis = false; b.swing(cam);
        return { yaw: a.root.yaw, speed: 0, ready: 1 };
      }
      let aim, stop = 0.4, atDoor = false, way = false;
      // The lift lobby is not a place he cannot go. He used to turn back for the corridor the moment he was a step
      // into it, whoever was in there: stand by the tree and he paced at its mouth for ever, the noise line full,
      // Anderson gone, every errand in there done under his nose. Now he comes in after you, and the wall between the
      // corridor and the lobby is a wall to him: wherever he is going (you; your door; back out), if the straight line
      // there does not pass through the mouth he first gets level with the mouth on his own side of the wall, then
      // goes straight across through it, and only then turns for where he is going.
      // (An earlier version walked the corridor until he was level with *you*. Step from one side of the lobby to the
      // other and he shuttled along the corridor for ever. It also stopped short of a point it was only passing
      // through, and stood there. A point he is passing through is never stopped at.)
      const home = pu < P.roomEdge;
      const doorAt = home ? fromRoom(P.corridorU, (P.door.v[0] + P.door.v[1]) / 2, 0) : null;
      const tu = home ? P.corridorU : youOut || heOut ? pU : P.corridorU, tv = home ? (P.door.v[0] + P.door.v[1]) / 2 : pv;      // (you in the corridor and he too: the corridor's own line, as ever)
      const inBand = bv >= MOUTH_IN[0] && bv <= MOUTH_IN[1], inset = Math.min(Math.max(bv, MOUTH_IN[0] + 0.25), MOUTH_IN[1] - 0.25);
      if (!throughMouth(bU, bv, tu, tv, WALL_WALK, MOUTH_IN[0], MOUTH_IN[1])) {
        way = true;
        if (!inBand) aim = fromRoom(bU < WALL_WALK[0] ? P.corridorU : Math.max(bU, LOBBY_IN + 0.5), inset, 0);      // level with the mouth first, on his own side
        else aim = fromRoom(tu > LOBBY_IN ? LOBBY_IN + 0.6 : tu < WALL_WALK[0] ? P.corridorU : tu, inset, 0);          // then straight across through it
      }
      else if (home) { aim = doorAt; atDoor = flat(aim, p) < 0.6; }                             // he does not come in
      else if (!youOut && !heOut && Math.abs(pv - bv) > 1.2) aim = fromRoom(P.corridorU, pv, 0);  // in the corridor: down the middle until he is level with you
      else { aim = cam; stop = 0.7; }
      // your room: he stands at the door a few seconds, and goes
      B.inRoomT = pu < P.roomEdge ? B.inRoomT + dt : 0;
      B.atDoorT = atDoor && pu < P.roomEdge ? B.atDoorT + dt : 0;
      if (B.atDoorT > T.billGiveUp || B.inRoomT > T.billGiveUpFar) {
        B.state = "leave"; B.leaveT = 0; B.path = B.home.map((h) => h.slice()); G.noise = 0;
        G.and.back = T.andersonAfterBill;
        note("bill gives up");
      }
      const far = way || flat(aim, p) > stop;
      // Out of the corridor there is room to walk round him, and he turns like a loaded truck: at arm's length, off
      // his nose, you could circle him for as long as you liked and he never got a cut in. In the open, that close,
      // he rounds on you (src/creatures/bill.js: want.turn).
      return { yaw: far ? Math.atan2(aim.x - p.x, aim.z - p.z) : face(), speed: far ? T.billHuntSpeed : 0, ready: dist < T.billReady ? 1 : 0, turn: open && dist < 1.7 ? T.billPivot : 0 };
    }
    // leaving: back the way he came, and out of the world once he is far enough into the dark
    B.leaveT += dt;
    while (B.path.length && Math.hypot(B.path[0][0] - bu, B.path[0][1] - bv) < 0.45) B.path.shift();
    if (!B.path.length || (dist > T.billGone && B.leaveT > 3)) { b.setVisible(false); B.state = "away"; note("bill gone"); return null; }
    const aim = fromRoom(B.path[0][0], B.path[0][1], 0);
    return { yaw: Math.atan2(aim.x - p.x, aim.z - p.z), speed: T.billLeaveSpeed, ready: 0 };
  }

  // ================================================================ input
  // A click that is not on a menu only ever hurries a scene along.
  function click() {
    if (front.open) return;
    if (G.mode === "intro") { if (G.ti > 1.2) { G.ti = INTRO.stand[1]; enterPlay(); } }
    else if (G.mode === "won" && G.endT > T.winDark) G.endT = Math.max(G.endT, T.winCard);
    else if (G.mode === "dead") G.endT = Math.max(G.endT, 0.9);
  }
  addEventListener("mousedown", click);
  function toggle(name) { opts[name] = !opts[name]; saveOptions(opts); apply(name); }
  // true = the key was the game's and main.js should leave it alone
  function onKey(code) {
    if (front.open) { front.onKey(code); return true; }                                         // a menu takes every key
    if (code === "KeyM") { toggle("sound"); if (G.mode === "play") hint(opts.sound ? "sound on." : "sound off.", 1.5, null, 2); return true; }
    if (code === "Escape") { if (G.mode === "free") showTitle(); else pause(); return true; }
    if (code === "KeyH" && (G.mode === "play" || G.mode === "free")) { toggle("bob"); if (G.mode === "play") hint(opts.bob ? "head bob on." : "head bob off.", 1.5, null, 2); return true; }
    if (G.mode === "play" && errands.onKey(code)) return true;                                  // E (or the left button), and the phone
    if (code === "Mouse0") return true;
    if ((code === "Enter" || code === "Space") && G.mode !== "play" && G.mode !== "free") { click(); return true; }
    if ((code === "KeyB" || code === "KeyN") && G.mode !== "free") return true;                // the demo drivers belong to free roam
    if (code === "KeyR" && G.mode !== "play" && G.mode !== "free") return true;                // the lights are not for endings
    return false;
  }

  ctx.ready.then(() => { G.ready = true; if (G.mode === "title") front.refresh(); });
  // (asked for again at each night's start if it has not come: a load that failed is not failed for good)
  const wantLit = () => { if (!G.rawReady) ctx.preloadRaw?.().then(() => { G.rawReady = true; }).catch(() => {}); };
  wantLit();
  if (G.mode === "title") showTitle(); else goFree();

  return {
    G, ui, sound, body, hands, errands, front, voice, opts, hint, think, kick, soften, PLACES, TUNE,
    get mode() { return G.mode; },
    get paused() { return G.paused; },
    get dread() { return G.mode === "play" ? G.dread : 0; },                      // 0..1: how much he is doing to the monitors
    get exposure() { return G.mode === "play" || G.mode === "caught" || G.mode === "struck" || G.mode === "won" ? G.adapt : 1; },                   // your eyes' own gain on the picture (main.js multiplies it in)
    set hum(v) { G.hum = v; },                                                    // main.js: how bright the monitors are this frame (the hum follows)
    get wearsBody() { return G.mode === "play" || G.mode === "free"; },
    get sneaking() { return G.mode === "play" && sneakHeld(); },
    pause, resume,
    get active() { return G.mode !== "free"; },                                   // the game, not the demo drivers, runs the creatures
    get canWalk() { return (G.mode === "play" && !errands.inside) || G.mode === "free"; },
    get wantsMouse() { return !front.open && G.mode !== "title"; },                          // main.js: may a click on the picture take the mouse?
    get canLook() { return (G.mode === "play" && !G.paused) || G.mode === "free"; },     // the mouse turns your head only while you have one
    get running() { return G.mode === "play"; },
    before, update, orderBill, orderAnderson, orderEthan, onKey, collide,
    sees: (p) => sees(p),                                                         // for tests: is there no wall between your eyes and this point?
    set noEthan(off) { G.noEthan = !!off; },                                      // tests of the other two, in the lobby: he is left out of the next night begun
    begin, enterPlay, goFree, showTitle,
    // the floor's own moments, and what is kept between sessions
    director,
    get lights() { return director.lights; },                                     // main.js: { m1, m2, tree } multiply the monitors and the tree this frame
    get records() { return records.data; },                                       // plain data: see src/game/records.js data()
    get level() { return G.level; },
    Records: { create: createRecords, KEY: RECORDS_KEY, ACHIEVEMENTS, live: records }, LATER,
    // for tests: straight into the night, no intro (never recorded; always a first night unless setLevel says otherwise)
    startPlay(level = 0) { G.runs++; G.ti = INTRO.stand[1]; G.introOn = true; G.real = false; G.level = level; enterPlay(); front.hide(true); },
    setLevel(n) { G.level = Math.max(0, n | 0); applyLevel(G.level); return G.level; },
    get scripted() { return G.scripted; },
    set scripted(on) { G.scripted = !!on; if (on) G.real = false; },
  };
}
