// The picture: everything between the splats and the screen.
//
//   scene (half-float, at a render scale that moves to hold the frame rate)
//     -> bloom: light sources spill, wide and soft, with a tight glint at their core (what makes two
//        eyes or a blade edge read as lights) and a breath of red halation round the brightest
//     -> (only while something is up in front of the game) a defocus of the whole frame
//     -> the lens and the film: a little barrel distortion, colour fringing toward the corners,
//        lights drawing short lines when you turn your head fast, a tone curve with a shoulder,
//        the vignette, the red in the blacks, grain
//
// Every number that is a matter of taste is in src/look.js (LOOK.bloom, LOOK.lens, LOOK.grain, ...).
//
// Lights-on mode (setRaw) skips all of it: the capture goes to the screen untouched, at full scale.
//
// API (src/main.js, src/game.js; every call is safe at any time and with any argument):
//   film.render(time, scene?)     draw one frame; time in seconds (drives the grain). scene: something other than
//                                 the world to put through the lens this frame (the restroom: src/game/stall.js)
//   film.setExposure(e)           linear gain before the tone curve
//   film.setStress(k)             0..1 fear: grain crawls, the lens pulls apart, the edges close in
//   film.setRaw(on)               lights on: no film at all
//   film.setSize(w, h)            the window's size in CSS pixels (zero sizes are ignored)
//   film.setBlur(k)               0..1 soft defocus of the whole picture: a menu, the pause screen,
//                                 the phone, something you are reading. Costs nothing at 0.
//   film.kick(k, kind)            a one-off impulse that dies away by itself. kind:
//                                   "cold"   the blade landing: a pale cold flash        (~0.15 s)
//                                   "white"  he has you: his eyes flood the frame        (~0.45 s)
//                                   "thud"   no colour: the lens jolts, exposure dips    (~0.12 s)
//                                 k 0..1 is how hard. A harder kick replaces a fading one.
//   film.setQuality(level)        "low" | "medium" | "high" | "auto" (see QUALITY below)
//   film.quality                  the level that was asked for
//   film.stats()                  { ms, gpu, scale, ratio, quality }: frame interval (ms, smoothed), GPU
//                                 time of our own drawing (ms, or null where the browser will not say),
//                                 scene render scale (0..1 of the canvas), canvas pixel ratio, level
//   film.air                      true when the level wants the extras (dust in the monitor light)
//   film.probe(u, v)              debug: the scene's own linear colour at a point of the picture
//
// Frame rate: the scene is drawn into a corner of a full-size target (its viewport shrinks and grows;
// nothing is reallocated, so it never hitches) and everything after it resamples. The scale follows
// the GPU time of our own frame where the browser reports it (EXT_disjoint_timer_query_webgl2),
// otherwise the interval between frames, with a dead band and cool-downs so it does not pump. Frames
// further apart than a quarter of a second (a hidden pane, a hitch) are not evidence and are ignored.
import * as THREE from "three";

// cap: canvas pixel ratio never above this (nor above the display's own). min: the lowest the scene's
// scale may go. start: scene pixels per CSS pixel to begin at. air: the extras.
export const QUALITY = {
  low: { cap: 1.0, min: 0.5, start: 0.8, air: false },
  medium: { cap: 1.5, min: 0.6, start: 1.25, air: true },
  high: { cap: 2.0, min: 0.75, start: 2.0, air: true },
  auto: { cap: 2.0, min: 0.5, start: 1.5, air: true },
};
const GPU_BUDGET = 10.5;          // ms of GPU for a frame that must fit in 16.7 with room to spare

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
// 13 taps (4 overlapping boxes and a centre): a downsample that does not shimmer when small bright things move
const DOWN13 = /* glsl */ `
  vec3 down13(vec2 uv, vec2 t) {
    vec3 a = pick(uv + t * vec2(-2.0, -2.0)), b = pick(uv + t * vec2(0.0, -2.0)), c = pick(uv + t * vec2(2.0, -2.0));
    vec3 d = pick(uv + t * vec2(-2.0, 0.0)), e = pick(uv), f = pick(uv + t * vec2(2.0, 0.0));
    vec3 g = pick(uv + t * vec2(-2.0, 2.0)), h = pick(uv + t * vec2(0.0, 2.0)), i = pick(uv + t * vec2(2.0, 2.0));
    vec3 j = pick(uv + t * vec2(-1.0, -1.0)), k = pick(uv + t * vec2(1.0, -1.0)), l = pick(uv + t * vec2(-1.0, 1.0)), m = pick(uv + t * vec2(1.0, 1.0));
    return e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
`;
// the scene, cut down to half size. uThresh: x = where light starts to spill, y = knee, z = how much
// harder a real light source (near white-out) spills than its 0..1 value says. uThresh.x < 0: no
// threshold at all (the defocus chain).
const FRAG_FIRST = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel, uScale, uClamp;
  uniform vec3 uThresh;
  varying vec2 vUv;
  vec3 pick(vec2 uv) {
    vec3 c = texture2D(tSrc, clamp(uv, vec2(0.0), uClamp)).rgb;
    if (uThresh.x < 0.0) return c;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), top = max(c.r, max(c.g, c.b));       // (a cold light is mostly blue: its luminance undersells it)
    return c * smoothstep(uThresh.x, uThresh.x + uThresh.y, l) * (1.0 + uThresh.z * smoothstep(0.5, 0.92, top));
  }
  ${DOWN13}
  void main() { gl_FragColor = vec4(down13(vUv * uScale, uTexel), 1.0); }
`;
const FRAG_DOWN = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  vec3 pick(vec2 uv) { return texture2D(tSrc, uv).rgb; }
  ${DOWN13}
  void main() { gl_FragColor = vec4(down13(vUv, uTexel), 1.0); }
`;
// a 3x3 tent of the smaller level, plus this level's own
const FRAG_UP = /* glsl */ `
  uniform sampler2D tLow, tHigh;
  uniform vec2 uTexel;
  uniform vec2 uGain;       // x = the smaller level, y = this one
  varying vec2 vUv;
  void main() {
    vec2 t = uTexel;
    vec3 s = texture2D(tLow, vUv).rgb * 4.0
      + (texture2D(tLow, vUv + vec2(t.x, 0.0)).rgb + texture2D(tLow, vUv - vec2(t.x, 0.0)).rgb + texture2D(tLow, vUv + vec2(0.0, t.y)).rgb + texture2D(tLow, vUv - vec2(0.0, t.y)).rgb) * 2.0
      + texture2D(tLow, vUv + t).rgb + texture2D(tLow, vUv - t).rgb + texture2D(tLow, vUv + vec2(t.x, -t.y)).rgb + texture2D(tLow, vUv + vec2(-t.x, t.y)).rgb;
    gl_FragColor = vec4(s * (uGain.x / 16.0) + texture2D(tHigh, vUv).rgb * uGain.y, 1.0);
  }
`;
const FRAG_FILM = /* glsl */ `
  uniform sampler2D tScene, tBloom, tWide, tGlint, tBlurA, tBlurB;
  uniform vec2 uScale, uClamp, uRes;
  uniform float uTime, uVignette, uGrain, uGrainPx, uAberration, uRaw, uExposure, uBarrel, uBlur, uKnee;
  uniform vec3 uBlackFloor, uHalo, uKick;      // uKick: x = cold, y = white, z = thud
  uniform vec3 uBloom;                         // x = bloom, y = halation, z = glint
  uniform vec4 uBlurT;                         // texel sizes of the two defocus levels
  uniform vec2 uBlurMix;                       // x = how far from the first to the second, y = 1 when the first is the sharp picture itself
  uniform vec2 uStreak;                        // where a light that is here now was a moment ago (uv), when you are turning fast
  varying vec2 vUv;

  vec3 tent9(sampler2D t, vec2 uv, vec2 px) {
    return (texture2D(t, uv).rgb * 4.0
      + (texture2D(t, uv + vec2(px.x, 0.0)).rgb + texture2D(t, uv - vec2(px.x, 0.0)).rgb + texture2D(t, uv + vec2(0.0, px.y)).rgb + texture2D(t, uv - vec2(0.0, px.y)).rgb) * 2.0
      + texture2D(t, uv + px).rgb + texture2D(t, uv - px).rgb + texture2D(t, uv + vec2(px.x, -px.y)).rgb + texture2D(t, uv + vec2(-px.x, px.y)).rgb) / 16.0;
  }

  vec3 scene(vec2 uv) { return texture2D(tScene, min(clamp(uv, 0.0, 1.0) * uScale, uClamp)).rgb; }
  vec3 toDisplay(vec3 c) {
    c = max(c, 0.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  // Film does not clip. Below the knee nothing changes (the dark is exactly as it was tuned); above
  // it light rolls off toward white, each channel on its own, so a bright cold thing goes pale
  // before it goes flat.
  vec3 shoulder(vec3 x) {
    vec3 t = max(x - uKnee, 0.0) / (1.0 - uKnee);
    return min(x, vec3(uKnee)) + (1.0 - uKnee) * (1.0 - exp(-t));
  }
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  // grain is made of clumps, not pixels: noise on a lattice, smoothed between its points
  float clump(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y) * 2.0 - 1.0;
  }

  void main() {
    if (uRaw > 0.5) { gl_FragColor = vec4(toDisplay(scene(vUv)), 1.0); return; }

    vec2 p = vUv - 0.5;
    float asp = uRes.x / max(uRes.y, 1.0);
    vec2 q = vec2(p.x * asp, p.y);                       // square units: 0.5 is half the height
    float r2 = dot(q, q), rc2 = 0.25 * (asp * asp + 1.0);
    // the lens bows the picture a little; a jolt punches in
    vec2 pd = p * (1.0 + uBarrel * r2) / (1.0 + uBarrel * rc2) * (1.0 - 0.014 * uKick.z);
    vec2 uv = pd + 0.5;

    // red and blue come apart toward the corners. Each is a smear along the fringe, not one displaced
    // copy: a point of light becomes a short streak, red at one end and blue at the other, and
    // never three separate dots.
    vec2 off = pd * dot(p, p) * uAberration * 4.0;
    vec3 c = vec3(
      scene(uv + off * 0.55).r + scene(uv + off * 0.85).r + scene(uv + off * 1.15).r + scene(uv + off * 1.45).r,
      (scene(uv - off * 0.3).g + scene(uv).g + scene(uv + off * 0.3).g) * (4.0 / 3.0),
      scene(uv - off * 0.55).b + scene(uv - off * 0.85).b + scene(uv - off * 1.15).b + scene(uv - off * 1.45).b) * 0.25;

    // out of focus: something else has your eyes
    if (uBlur > 0.002) {
      vec3 a = uBlurMix.y > 0.5 ? c : tent9(tBlurA, uv, uBlurT.xy);
      c = mix(a, tent9(tBlurB, uv, uBlurT.zw), uBlurMix.x);
    }

    // light spills (out of focus, only its wide part: a sharp glint over a soft picture gives the trick away);
    // round the very brightest, a ring of the red the film is made of
    vec3 wide = texture2D(tWide, uv).rgb;
    // (an impulse is, first of all, every light in the frame flaring: the blade's own glow, his own eyes)
    // The glint is the tight core of it: what makes two eyes or a blade edge a light and not a pale
    // patch. A big bright thing (a screen) hardly shows it; a small one is mostly this.
    float soft = smoothstep(0.1, 0.5, uBlur);
    vec3 glint = texture2D(tGlint, uv).rgb;
    // Turn your head fast in the dark and lights draw lines: the eye holds on to them a moment. Only the
    // lights (this is their glint, pulled back along the way the picture just moved); the dark stays put.
    if (dot(uStreak, uStreak) > 1e-7) {
      vec3 acc = vec3(0.0); float ws = 0.0;
      for (int j = 1; j <= 7; j++) { float t = float(j) / 7.0, w = 1.0 - 0.8 * t; acc += texture2D(tGlint, uv + uStreak * t).rgb * w; ws += w; }
      glint = max(glint, acc / ws * 1.5);
    }
    c += (mix(texture2D(tBloom, uv).rgb, wide, soft) * uBloom.x + glint * uBloom.z * (1.0 - soft)) * (1.0 + 3.0 * uKick.x + 9.0 * uKick.y * uKick.y)
       + uHalo * dot(wide, vec3(0.2126, 0.7152, 0.0722)) * uBloom.y;

    // ...and then the frame itself: the blade's pale flash; his eyes, from the middle out
    float mid = 1.0 - smoothstep(0.0, 0.85, sqrt(r2));
    c += vec3(0.5, 0.82, 1.0) * uKick.x * (0.3 + 0.8 * mid);
    c += vec3(1.0) * uKick.y * uKick.y * (0.22 + 2.2 * mid * mid);

    c = toDisplay(shoulder(c * uExposure * (1.0 - 0.32 * uKick.z)));

    // vignette: the edges of vision go first
    float v = 1.0 - smoothstep(0.18, 0.78, length(p * vec2(1.0, 0.92)));      // (not smoothstep(0.78, 0.18, x): edges that way round are undefined)
    c *= mix(1.0 - uVignette, 1.0, v);

    // black is never neutral here
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += uBlackFloor * (1.0 - smoothstep(0.0, 0.10, lum)) * mix(0.55, 1.0, v);

    // grain: 24 new frames of it a second, two sizes of clump, sized against the picture rather than
    // the pixel grid, heavier in the dark where the eye invents things anyway
    float fr = floor(uTime * 24.0);
    vec2 gp = gl_FragCoord.xy / uGrainPx;
    vec2 j1 = vec2(hash(vec2(fr, 3.7)), hash(vec2(9.1, fr))) * 251.0, j2 = vec2(hash(vec2(fr, 71.3)), hash(vec2(5.5, fr))) * 197.0;
    float g = (clump(gp + j1) * 0.62 + clump(gp * 0.43 + j2) * 0.22) * mix(1.0, 0.8, smoothstep(1.0, 1.6, uGrainPx));   // (at one pixel a clump the lattice averages itself down; bigger, it does not)
    c += g * uGrain * mix(1.0, 0.35, smoothstep(0.0, 0.5, lum)) * vec3(1.0, 0.9, 0.9);

    gl_FragColor = vec4(c, 1.0);
  }
`;

const clamp = THREE.MathUtils.clamp;

export function createFilm(renderer, scene, camera, look) {
  const gl = renderer.getContext();
  const B = { strength: 0.42, radius: 0.85, threshold: 0.2, knee: 0.12, sources: 1.0, glint: 0.5, halation: 0.0, ...look.bloom };
  const L = { barrel: 0.035, knee: 0.7, halo: new THREE.Vector3(1.0, 0.16, 0.1), streak: 0.03, ...look.lens };

  // ---- targets
  const half = { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
  const sceneRT = new THREE.WebGLRenderTarget(2, 2, { ...half, depthBuffer: true });
  sceneRT.scissorTest = true;
  const down = [], up = [], blurD = [];
  const buf = new THREE.Vector2(2, 2), css = renderer.getSize(new THREE.Vector2());
  let levels = 0;

  // ---- passes: one triangle that covers the screen
  const tri = new THREE.BufferGeometry();
  tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  tri.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const mFirst = mat(FRAG_FIRST, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uScale: { value: new THREE.Vector2(1, 1) }, uClamp: { value: new THREE.Vector2(1, 1) }, uThresh: { value: new THREE.Vector3() } });
  const mDown = mat(FRAG_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const mUp = mat(FRAG_UP, { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: new THREE.Vector2(1, 1) } });
  const mFilm = mat(FRAG_FILM, {
    tScene: { value: sceneRT.texture }, tBloom: { value: null }, tWide: { value: null }, tBlurA: { value: null }, tBlurB: { value: null },
    uScale: { value: new THREE.Vector2(1, 1) }, uClamp: { value: new THREE.Vector2(1, 1) }, uRes: { value: new THREE.Vector2(2, 2) },
    uTime: { value: 0 }, uVignette: { value: look.vignette }, uGrain: { value: look.grain }, uGrainPx: { value: 1 }, uAberration: { value: look.aberration },
    uRaw: { value: 0 }, uExposure: { value: 1 }, uBarrel: { value: L.barrel }, uBlur: { value: 0 }, uKnee: { value: L.knee },
    uBlackFloor: { value: look.blackFloor.clone() }, uHalo: { value: L.halo.clone() }, uKick: { value: new THREE.Vector3() }, uBloom: { value: new THREE.Vector3(0, 0, 0) }, tGlint: { value: null },
    uBlurT: { value: new THREE.Vector4() }, uBlurMix: { value: new THREE.Vector2() }, uStreak: { value: new THREE.Vector2() },
  });
  const quad = new THREE.Mesh(tri, mFilm); quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const quadCam = new THREE.Camera();
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };

  // ---- state
  let quality = "auto", Q = QUALITY.auto, autoCap = Infinity, ratio = 1, sized = false;
  let raw = false, stress = 0, exposure = 1, blurK = 0;
  const kicks = { cold: 0, white: 0, thud: 0 }, KICK_TAU = { cold: 0.06, white: 0.17, thud: 0.065 }, fresh = { cold: false, white: false, thud: false };
  // the render scale and what it is steered by
  const D = { s: 1, gpuEma: 0, ivEma: 16.7, ext: null, query: null, lastDown: -1e9, lastUp: -1e9, slowSince: null, ceil: 1, ceilUntil: 0, backoff: 1, last: 0,
    quietUntil: 0, spike: false, probe: null, probeHold: 0, probeBackoff: 1, distrust: false, lateSince: null, overSince: null };
  try { D.ext = gl.getExtension?.("EXT_disjoint_timer_query_webgl2") ?? null; } catch { D.ext = null; }

  function applySize() {
    if (!(css.x >= 2 && css.y >= 2)) return;                       // a hidden pane has no size: keep the last one
    ratio = Math.max(0.5, Math.min(globalThis.devicePixelRatio || 1, Q.cap, autoCap));
    renderer.setPixelRatio(ratio);
    renderer.setSize(css.x, css.y);
    renderer.getDrawingBufferSize(buf);
    const W = Math.max(2, buf.x), H = Math.max(2, buf.y);
    sceneRT.setSize(W, H);
    // as many levels as it takes for the last one to be about 24 pixels high: the spill is a fraction of the picture, whatever its size
    levels = clamp(Math.round(Math.log2(H / 24)), 3, 8);
    for (const list of [down, up]) {
      while (list.length < levels) list.push(new THREE.WebGLRenderTarget(1, 1, half));
      while (list.length > levels) list.pop().dispose();
      list.forEach((t, i) => t.setSize(Math.max(1, W >> (i + 1)), Math.max(1, H >> (i + 1))));
    }
    while (blurD.length < levels - 1) blurD.push(new THREE.WebGLRenderTarget(1, 1, half));
    while (blurD.length > levels - 1) blurD.pop().dispose();
    blurD.forEach((t, i) => t.setSize(Math.max(1, W >> (i + 1)), Math.max(1, H >> (i + 1))));
    mFilm.uniforms.uRes.value.set(W, H);
    mFilm.uniforms.uGrainPx.value = Math.max(1, H / 820);         // the grain's size is a fraction of the frame
    D.quietUntil = Math.max(D.quietUntil, performance.now() / 1000 + 1); D.probe = null;
    setScale(D.s, true);
  }
  function setScale(s, force = false) {
    s = clamp(Math.round(s * 40) / 40, Q.min, 1);
    if (!force && s === D.s) return false;
    if (D.gpuEma > 0 && D.s > 0) D.gpuEma *= (s / D.s) ** 2;       // what the new size should cost, so one step is not taken twice
    D.s = s;
    const W = sceneRT.width, H = sceneRT.height, w = Math.max(2, Math.round(W * s)), h = Math.max(2, Math.round(H * s));
    sceneRT.viewport.set(0, 0, w, h); sceneRT.scissor.set(0, 0, w, h);
    for (const m of [mFirst, mFilm]) { m.uniforms.uScale.value.set(w / W, h / H); m.uniforms.uClamp.value.set((w - 0.5) / W, (h - 0.5) / H); }
    return true;
  }
  function setQuality(level, keepScale = false) {
    if (!QUALITY[level]) level = "auto";
    if (level === quality && sized) return;                          // (the options screen sets it again every time anything changes)
    sized = true; quality = level; Q = QUALITY[level]; autoCap = Infinity; D.ceil = 1; D.ceilUntil = 0; D.backoff = 1; D.slowSince = null; D.probe = null; D.probeHold = 0; D.distrust = false;
    const r = Math.max(0.5, Math.min(globalThis.devicePixelRatio || 1, Q.cap));
    if (!keepScale) D.s = clamp(Q.start / r, Q.min, 1);
    applySize();
  }

  // Steer the scale. dt = seconds since the last frame, now = seconds.
  //   The timer says what our frame costs the GPU: over budget, come down by as much as it takes; well
  //   under, go back up a step. Where there is no timer (or it turns out not to tell the truth), late
  //   frames are the only evidence, and a late frame may be the CPU's fault, so coming down is a trial:
  //   if the frames do not get better for it, the step is undone and not tried again for a while.
  function steer(dt, now) {
    if (raw) { setScale(1); return; }                              // lights on is for judging the capture: all of it
    if (!(dt > 0) || dt > 0.25) return;
    D.ivEma += (dt * 1000 - D.ivEma) * 0.08;
    if (now < D.quietUntil) return;                                // loading, or the targets were just rebuilt: not a steady state
    if (D.ivEma > 19.5) D.lateSince ??= now; else D.lateSince = null;
    const late = D.lateSince !== null && now - D.lateSince > 1.5, timer = D.ext && D.gpuEma > 0 && !D.distrust;   // late for a second and a half, not for a moment
    if (now > D.ceilUntil) D.ceil = 1;
    let want = D.s;
    if (D.probe) {
      if (now - D.probe.t > 1.3) {
        if (D.ivEma < D.probe.iv * 0.94) { D.probeBackoff = 1; if (timer && D.gpuEma < GPU_BUDGET) D.distrust = true; }   // it helped: keep it (and the timer was wrong about this machine)
        else { setScale(D.probe.from); D.probeHold = now + 20 * D.probeBackoff; D.probeBackoff = Math.min(8, D.probeBackoff * 2); }
        D.probe = null;
      }
      return;
    }
    if (timer && D.gpuEma > GPU_BUDGET) D.overSince ??= now; else D.overSince = null;
    const quick = timer && D.gpuEma < GPU_BUDGET * 0.4 && !late;     // a long way under: come back up briskly (after a load, say)
    if (D.overSince !== null && now - D.overSince > 0.4) want = D.s * Math.sqrt(GPU_BUDGET * 0.88 / D.gpuEma);   // over for a moment is a hitch; over for half a second is the truth
    else if (D.overSince !== null) want = D.s;
    else if (late && D.s > Q.min && now > D.probeHold && !(timer && D.gpuEma < GPU_BUDGET * 0.5)) {   // (frames late while the GPU sits half idle: that is not ours to fix)
      if (now - D.lastUp < 2.5) { D.ceil = Math.max(Q.min, D.s - 0.05); D.ceilUntil = now + 30 * D.backoff; D.backoff = Math.min(8, D.backoff * 2); }   // that step up was one too many
      const from = D.s;
      if (setScale(D.s * 0.88)) { D.probe = { from, iv: D.ivEma, t: now }; D.lastDown = now; }
      return;
    } else if (timer && D.gpuEma < GPU_BUDGET * 0.66 && !late) want = D.s * Math.min(quick ? 1.2 : 1.12, Math.sqrt(GPU_BUDGET * 0.8 / D.gpuEma));
    else if (!timer && D.ivEma < 17.6 && now - Math.max(D.lastUp, D.lastDown) > 4) want = D.s * 1.07;
    want = Math.min(want, D.ceil);
    if (want < D.s - 0.02 && now - D.lastDown > 0.35) { if (setScale(want)) D.lastDown = now; }
    else if (want > D.s + 0.02 && now - D.lastUp > (quick ? 0.6 : 2) && now - D.lastDown > 1.5) { if (setScale(want)) D.lastUp = now; }
    // "auto", at the floor and still too slow: a smaller canvas (this one does reallocate, and is never undone by itself)
    const slow = D.s <= Q.min + 0.001 && (timer ? D.gpuEma > GPU_BUDGET * 1.15 : false);
    if (quality === "auto" && slow && ratio > 1) {
      D.slowSince ??= now;
      if (now - D.slowSince > 3) { autoCap = Math.max(1, ratio - 0.5); D.slowSince = null; D.s = clamp(D.s * ratio / autoCap, Q.min, 1); applySize(); }
    } else D.slowSince = null;
  }
  function pollTimer() {
    const q = D.query; if (!q) return;
    try {
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
      const bad = gl.getParameter(D.ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      gl.deleteQuery(q); D.query = null;
      if (bad || !(ns > 0) || performance.now() / 1000 < D.quietUntil) return;
      const ms = ns / 1e6, spike = D.gpuEma > 0 && ms > 3 * D.gpuEma;
      if (spike && !D.spike) { D.spike = true; return; }           // one long frame is a hitch (a shader compiling, splats arriving), two are the truth
      D.spike = false; D.gpuEma = D.gpuEma > 0 ? D.gpuEma + (ms - D.gpuEma) * 0.2 : ms;
    } catch { D.ext = null; D.query = null; }
  }

  // how far the picture has just moved, from the camera's turn alone: where the old centre of view is now, in uv
  const prevQ = new THREE.Quaternion(), curQ = new THREE.Quaternion(), fwd = new THREE.Vector3();
  let hadQ = false, motion = 1;                     // motion: 0..1, how much of the streaks is left (reduce motion turns them off)
  function streak(dt) {
    camera.getWorldQuaternion(curQ);
    const u = mFilm.uniforms.uStreak.value.set(0, 0);
    if (hadQ && L.streak * motion > 0 && dt > 0.002 && dt < 0.1 && camera.isPerspectiveCamera) {
      fwd.set(0, 0, -1).applyQuaternion(prevQ).applyQuaternion(curQ.clone().invert());    // the old forward, seen from now
      if (fwd.z < -0.5) {
        const ty = Math.tan(camera.fov * Math.PI / 360), asp = camera.aspect > 0 ? camera.aspect : 1.6;
        const sx = fwd.x / -fwd.z / (2 * ty * asp), sy = fwd.y / -fwd.z / (2 * ty);          // uv moved this frame
        const k = L.streak * motion / dt, len = Math.hypot(sx, sy) * k;                             // ...times how long the eye holds a light
        if (len > 0.004 && Math.hypot(sx, sy) < 0.3) { const c = Math.min(1, 0.11 / len); u.set(sx * k * c, sy * k * c); }   // (a jump of a third of the screen in one frame is a cut, not a turn)
      }
    }
    prevQ.copy(curQ); hadQ = true;
  }

  function render(time, other = null) {
    if (!(sceneRT.width > 2 && css.x >= 2)) {                       // never been given a size
      renderer.getSize(css); if (css.x >= 2 && css.y >= 2) applySize(); else return;
    }
    const nowMs = performance.now(), dt = D.last ? (nowMs - D.last) / 1000 : 0; D.last = nowMs;
    pollTimer();
    steer(dt, nowMs / 1000);
    streak(film._dt ?? dt);
    for (const k in kicks) {                                         // (a kick is shown at full strength once before it starts to go)
      if (fresh[k]) fresh[k] = false; else kicks[k] = kicks[k] < 0.004 ? 0 : kicks[k] * Math.exp(-Math.min(dt, 0.1) / KICK_TAU[k]);
    }

    let timing = false;
    if (D.ext && !D.query) { try { D.query = gl.createQuery(); gl.beginQuery(D.ext.TIME_ELAPSED_EXT, D.query); timing = true; } catch { D.ext = null; D.query = null; } }

    renderer.setRenderTarget(sceneRT);
    renderer.render(other ?? scene, camera);

    const u = mFilm.uniforms;
    if (!raw) {
      // bloom: thresholded on the way down, summed on the way back up, wide levels weighted most
      const sw = sceneRT.width, sh = sceneRT.height;
      mFirst.uniforms.tSrc.value = sceneRT.texture; mFirst.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      mFirst.uniforms.uThresh.value.set(B.threshold, B.knee, B.sources);
      pass(mFirst, down[0]);
      for (let i = 1; i < levels; i++) { mDown.uniforms.tSrc.value = down[i - 1].texture; mDown.uniforms.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height); pass(mDown, down[i]); }
      const wOf = (i) => { const f = 1 - 0.8 * i / (levels - 1); return f + (1.2 - 2 * f) * B.radius; };
      let sum = 0; for (let i = 0; i < levels; i++) sum += wOf(i);
      for (let i = levels - 2; i >= 0; i--) {
        const low = i === levels - 2 ? down[i + 1] : up[i + 1];
        mUp.uniforms.tLow.value = low.texture; mUp.uniforms.tHigh.value = down[i].texture; mUp.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
        mUp.uniforms.uGain.value.set(i === levels - 2 ? wOf(i + 1) : 1, wOf(i));
        pass(mUp, up[i]);
      }
      u.tBloom.value = up[0].texture; u.tWide.value = up[Math.min(2, levels - 2)].texture;
      u.tGlint.value = down[Math.min(1, levels - 1)].texture;
      u.uBloom.value.set(B.strength * 3 / sum, B.halation * 3 / sum, B.glint);
      // Defocus: the whole frame cut down again and again; how far down is how far out of focus. The
      // film pass blends the two levels either side of what was asked for (a tent over each, so the small
      // ones do not show their pixels). At 1 the last level is about 50 pixels high: shapes and light.
      if (blurK > 0.002) {
        const L = blurK * blurD.length - 1, i0 = Math.min(blurD.length - 2, Math.floor(L)), i1 = i0 + 1;     // level -1 is the sharp picture
        mFirst.uniforms.uThresh.value.set(-1, 0, 0);
        pass(mFirst, blurD[0]);
        for (let i = 1; i <= i1; i++) { mDown.uniforms.tSrc.value = blurD[i - 1].texture; mDown.uniforms.uTexel.value.set(1 / blurD[i - 1].width, 1 / blurD[i - 1].height); pass(mDown, blurD[i]); }
        const A = blurD[Math.max(0, i0)], Bt = blurD[i1];
        u.tBlurA.value = A.texture; u.tBlurB.value = Bt.texture;
        u.uBlurT.value.set(1 / A.width, 1 / A.height, 1 / Bt.width, 1 / Bt.height);
        u.uBlurMix.value.set(clamp(L - i0, 0, 1), i0 < 0 ? 1 : 0);
      }
    }
    u.uTime.value = time; u.uRaw.value = raw ? 1 : 0; u.uBlur.value = raw ? 0 : blurK; u.uExposure.value = exposure;
    u.uGrain.value = look.grain * (1 + 0.9 * stress);
    u.uAberration.value = look.aberration * (1 + 1.6 * stress) + 0.03 * kicks.thud + 0.012 * kicks.white;
    u.uVignette.value = Math.min(0.97, look.vignette + 0.14 * stress);
    u.uKick.value.set(kicks.cold, kicks.white, kicks.thud);
    pass(mFilm, null);

    if (timing) { try { gl.endQuery(D.ext.TIME_ELAPSED_EXT); } catch { D.ext = null; D.query = null; } }
  }

  const film = {
    render,
    setExposure(e) { if (e > 0) exposure = e; },
    // 0..1: fear. The grain crawls, the lens pulls apart a little more, and the edges of the picture close in.
    setStress(k) { stress = clamp(+k || 0, 0, 1); },
    setRaw(on) { raw = !!on; },
    setSize(w, h) { if (!(w >= 2 && h >= 2)) return; css.set(w, h); applySize(); },
    setBlur(k) { blurK = clamp(+k || 0, 0, 1); },
    // k 0..1: how much of the light streaks on a fast turn is left (the options' reduce motion passes 0)
    setMotion(k) { motion = clamp(+k || 0, 0, 1); },
    kick(k = 1, kind = "thud") { if (!(kind in kicks)) kind = "thud"; k = clamp(+k || 0, 0, 1); if (k >= kicks[kind]) { kicks[kind] = k; fresh[kind] = true; } },
    clearKicks() { for (const k in kicks) { kicks[k] = 0; fresh[k] = false; } },      // (the trailer's cuts: one shot's flash does not carry into the next)
    bloom: B,                                          // (the trailer's renders turn it down for crisp eyes; the game never touches it)
    setQuality,
    get quality() { return quality; },
    get air() { return Q.air; },
    stats() { return { ms: +D.ivEma.toFixed(2), gpu: D.ext && D.gpuEma > 0 ? +D.gpuEma.toFixed(2) : null, scale: D.s, ratio, quality }; },
    // (for tuning by hand from the console)
    look: { bloom: B, lens: L }, uniforms: mFilm.uniforms, _d: D, _renderer: renderer,
    // the scene's own linear colour at a point of the picture (u, v in 0..1 from the bottom left), before any of the above
    probe(u = 0.5, v = 0.5) {
      const px = new Uint16Array(4), vp = sceneRT.viewport;          // half floats
      try { renderer.readRenderTargetPixels(sceneRT, Math.floor(clamp(u, 0, 0.999) * vp.z), Math.floor(clamp(v, 0, 0.999) * vp.w), 1, 1, px); } catch { return null; }
      return [0, 1, 2].map((i) => THREE.DataUtils.fromHalfFloat(px[i]));
    },
  };
  D.quietUntil = performance.now() / 1000 + 6;                    // the first seconds are loading: nothing to learn from them
  setQuality("auto");
  return film;
}
