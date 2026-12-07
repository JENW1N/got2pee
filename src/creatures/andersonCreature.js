// Anderson in the scene: his splats, their skinning, and the night he stands in.
// Same files and conventions as Bill (see creature.js); no prop.
//
//   const a = await Anderson.load(scene, LOOK);
//   a.anim.teleport(pos, yaw);  a.anim.want.look = camera.position;
//   each frame:  a.update(dt, camera.position, time);   bill?.applyBlade(a.uniforms);   // Bill's sword lights him too
//
// His eyes are blank and white and they glow: no iris, no pupil, the same in the dark and in the
// light. They are their own splats laid over the captured eyes (opts.eyeGlow, 0 = off), so the
// night shading never touches them; a soft halo round each one and a little white spilt on the
// skin beside them are what makes them read as light.
import * as THREE from "three";
import { SplatMesh, SplatSkinning, SplatSkinningMode, dyno } from "@sparkjsdev/spark";
import { AndersonAnimator } from "./anderson.js";
import { createCreatureShading } from "./creatureShade.js";
import { asset } from "../asset.js";

const ID_Q = new THREE.Quaternion(), ZERO = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _t = new THREE.Vector3(), _f = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);
// One blank eye. His own eye splats are painted white where they lie (the shader below), so the
// white follows his face; this slab goes over them to give it a clean, square-cornered edge. It is
// wide and tall enough to cover the eye and its lids, and bent round the face so it never stands off it.
const EYE = { nx: 7, ny: 3, dx: 0.0042, dy: 0.0036, s: 0.0029, sz: 0.0022, proud: 0.002, wrap: 0.21, curve: 7,
  box: [0.0165, 0.0072, 0.022] };          // half-extents of the painted region, in the head's frame
function eyeCore(side) {
  return new SplatMesh({ constructSplats: (sp) => {
    for (let i = 0; i < EYE.nx; i++) for (let j = 0; j < EYE.ny; j++) {
      const x = (i - (EYE.nx - 1) / 2) * EYE.dx;
      sp.pushSplat(new THREE.Vector3(x, (j - (EYE.ny - 1) / 2) * EYE.dy, EYE.proud - side * EYE.wrap * x - EYE.curve * x * x),
        new THREE.Vector3(EYE.s, EYE.s, EYE.sz), ID_Q, 1, WHITE);
    }
  } });
}
// The light it throws into the air: a thin bloom that keeps the eye's own shape, and a breath of a wider one.
// Kept small on purpose: any more and it is a fog over his face instead of two eyes.
function eyeHalo() {
  return new SplatMesh({ constructSplats: (sp) => {
    sp.pushSplat(new THREE.Vector3(0, 0, EYE.proud), new THREE.Vector3(0.0125, 0.0068, 0.004), ID_Q, 0.22, WHITE);
    sp.pushSplat(new THREE.Vector3(0, 0, EYE.proud), new THREE.Vector3(0.02, 0.014, 0.006), ID_Q, 0.045, WHITE);
  } });
}

// (as in creature.js) every rest is identity/zero, so Spark applies exactly the rigid delta we hand it
async function skinned(url, skin, numBones) {
  const mesh = new SplatMesh({ url });
  await mesh.initialized;
  const n = skin.length / 8;
  const skinning = new SplatSkinning({ mesh, numSplats: n, numBones, mode: SplatSkinningMode.DUAL_QUATERNION });
  for (let i = 0; i < numBones; i++) skinning.setRestQuatPos(i, ID_Q, ZERO);
  const d = skinning.skinData;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) d[i * 4 + k] = skin[i * 8 + 4 + k] | (skin[i * 8 + k] << 8);
  skinning.skinTexture.needsUpdate = true;
  mesh.skinning = skinning;
  return { mesh, skinning };
}

// the body's night shading (shared with Bill), then the eyes on top
function createWatcherShading(look) {
  const base = createCreatureShading(look);
  const eyes = {
    eyeA: dyno.dynoVec3(new THREE.Vector3(0, -100, 0)), eyeB: dyno.dynoVec3(new THREE.Vector3(0, -100, 0)),
    eyeX: dyno.dynoVec3(new THREE.Vector3(1, 0, 0)), eyeY: dyno.dynoVec3(new THREE.Vector3(0, 1, 0)),   // the head's right and up
    eyeBox: dyno.dynoVec3(new THREE.Vector3(...EYE.box)),
    eyeGlow: dyno.dynoVec3(new THREE.Vector3(0, 0.034, 0)),   // x = light spilt on the skin, y = its radius (m), z = eyes painted white (0/1)
    // The light of his own eyes on the rest of him: nothing at a distance (two points in the dark), then his face,
    // then his shoulders and chest as he comes close. x = strength, y = radius (m). It is how you see him get nearer.
    eyeLit: dyno.dynoVec3(new THREE.Vector3(0, 0.25, 0)),
    eyePale: dyno.dynoVec3(look.pale.clone()),
  };
  const glow = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, raw: dyno.Gsplat, eyeA: "vec3", eyeB: "vec3", eyeX: "vec3", eyeY: "vec3", eyeBox: "vec3", eyeGlow: "vec3", eyeLit: "vec3", eyePale: "vec3" },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [dyno.unindent(`
      float watcherEye(vec3 d, vec3 ex, vec3 ey, vec3 box) {
        vec3 l = abs(vec3(dot(d, ex), dot(d, ey), dot(d, cross(ex, ey))));
        return (1.0 - smoothstep(box.x - 0.003, box.x + 0.002, l.x)) * (1.0 - smoothstep(box.y - 0.002, box.y + 0.002, l.y))
          * (1.0 - smoothstep(box.z, box.z + 0.005, l.z));
      }
    `)],
    statements: ({ inputs, outputs }) => dyno.unindentLines(`
      ${outputs.gsplat} = ${inputs.gsplat};
      {
        vec3 da = ${inputs.gsplat}.center - ${inputs.eyeA}, db = ${inputs.gsplat}.center - ${inputs.eyeB};
        float r2 = ${inputs.eyeGlow}.y * ${inputs.eyeGlow}.y;
        float k = exp(-dot(da, da) / r2) + exp(-dot(db, db) / r2);
        // the skin beside them is lit: brighter in its own colour, and a trace of the white
        ${outputs.gsplat}.rgba.rgb = ${outputs.gsplat}.rgba.rgb * (1.0 + 14.0 * ${inputs.eyeGlow}.x * k) + vec3(0.12 * ${inputs.eyeGlow}.x * k);
        // his eyes light him: what is in front of them and below, falling off from the face (raw.r = albedo x occlusion)
        vec3 dm = 0.5 * (da + db);
        float front = smoothstep(-0.2, -0.03, dot(dm, cross(${inputs.eyeX}, ${inputs.eyeY})));
        float fall = 1.0 / (1.0 + dot(dm, dm) / (${inputs.eyeLit}.y * ${inputs.eyeLit}.y));
        ${outputs.gsplat}.rgba.rgb += ${inputs.eyePale} * (${inputs.raw}.rgba.r * ${inputs.eyeLit}.x * fall * front);
        float m = max(watcherEye(da, ${inputs.eyeX}, ${inputs.eyeY}, ${inputs.eyeBox}), watcherEye(db, ${inputs.eyeX}, ${inputs.eyeY}, ${inputs.eyeBox}));
        // only the small splats that make up the eye itself: a big soft one would carry the white out to his temple
        vec3 sc = ${inputs.gsplat}.scales;
        m *= 1.0 - smoothstep(0.009, 0.016, max(sc.x, max(sc.y, sc.z)));
        ${outputs.gsplat}.rgba.rgb = mix(${outputs.gsplat}.rgba.rgb, vec3(1.0), m * ${inputs.eyeGlow}.z);
      }
    `),
  });
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat },
    ({ gsplat }) => ({ gsplat: glow.apply({ gsplat: base.modifier.apply({ gsplat }).gsplat, raw: gsplat, ...eyes }).gsplat }));
  // lights on: no night shading, but the eyes are still his eyes
  const rawModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat },
    ({ gsplat }) => ({ gsplat: glow.apply({ gsplat, raw: gsplat, ...eyes }).gsplat }));
  return { modifier, rawModifier, uniforms: { ...base.uniforms, ...eyes } };
}

export class Anderson {
  // look: src/look.js LOOK. opts: { anim: AndersonAnimator params, eyeGlow: 0..1 (default 1) }
  static async load(scene, look, opts = {}) {
    const base = asset("creatures/anderson");
    const [rig, skinBuf] = await Promise.all([
      fetch(base + ".rig.json").then((r) => r.json()),
      fetch(base + ".skin.bin").then((r) => r.arrayBuffer()),
    ]);
    const skin = new Uint8Array(skinBuf);
    const self = new Anderson();
    self.look = look;
    self.eyeGlow = opts.eyeGlow ?? 1;
    self.anim = new AndersonAnimator(rig, opts.anim);
    self.eyePair = (rig.eyePair ?? [rig.eyes, rig.eyes]).map((e) => new THREE.Vector3(...e));
    const nb = rig.bones.length;
    self.night = await skinned(base + "_night.spz", skin, nb);
    self.raw = await skinned(base + ".spz", skin, nb);
    self.shade = createWatcherShading(look);
    self.uniforms = self.shade.uniforms;                       // hand these to Bill.applyBlade() to let his sword light Anderson
    self.night.mesh.worldModifier = self.shade.modifier;
    self.raw.mesh.worldModifier = self.shade.rawModifier;
    for (const m of [self.night.mesh, self.raw.mesh]) { m.updateGenerator(); m.visible = false; scene.add(m); }      // (not seen until his eyes are here too: see creature.js)
    self.eyes = [1, -1].map((side) => ({ core: eyeCore(side), halo: eyeHalo() }));      // eyePair is [his left (+x), his right]
    for (const e of self.eyes) { await e.core.initialized; await e.halo.initialized; scene.add(e.core, e.halo); }
    self.setRaw(false);
    self.q = []; self.t = [];
    self.update(1 / 60, new THREE.Vector3(0, 1.5, 3));
    return self;
  }

  setRaw(on) { this.rawOn = on; this.setVisible(!this.hidden); }
  setVisible(on) { this.hidden = !on; this.night.mesh.visible = on && !this.rawOn; this.raw.mesh.visible = on && this.rawOn; }
  get events() { return this.anim.events; }
  // doorway and eye contact, passed through from the animator
  peek(o) { this.anim.peek(o); return this; }
  leave(o) { this.anim.leave(o); return this; }
  cancelPeek() { this.anim.cancelPeek(); return this; }
  get peekAmount() { return this.anim.peekAmount; }
  eyeWorld(out = new THREE.Vector3()) { return this.anim.eyeWorld(out); }
  // 0..1: how squarely he and a viewer at `eye` looking along `dir` (unit) are looking at each other
  eyeContact(eye, dir) {
    const e = this.anim.eyeWorld(_t), toHim = e.clone().sub(eye).normalize();
    const youAtHim = toHim.dot(dir), himAtYou = -this.anim.faceDir(new THREE.Vector3()).dot(toHim);
    return THREE.MathUtils.smoothstep(youAtHim, 0.94, 0.985) * THREE.MathUtils.smoothstep(himAtYou, 0.8, 0.95);
  }

  // dt seconds; eye = camera position in the world (for the dark's reach)
  update(dt, eye, time = 0) {
    const a = this.anim, P = a.P;
    if (dt > 0) a.update(dt);
    const { q, t } = a.rig.deltas(this.q, this.t);
    const cur = this.rawOn ? this.raw : this.night;
    for (let i = 0; i < a.rig.bones.length; i++) {
      _q.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]); _t.set(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
      cur.skinning.setBoneQuatPos(i, _q, _t);
    }
    cur.skinning.updateBones();
    const yawQ = _q.setFromAxisAngle(UP, a.root.yaw);
    for (const m of [this.night.mesh, this.raw.mesh]) { m.position.copy(a.root.pos); m.quaternion.copy(yawQ); m.scale.setScalar(P.scale); }
    const u = this.uniforms, head = a.b.head;
    u.eye.value.copy(eye); u.axis.value.x = a.root.pos.x; u.axis.value.z = a.root.pos.z;      // (where he stands: the shader rounds him about it)
    a.toWorld(a.rig.point(head, this.eyePair[0], u.eyeA.value), u.eyeA.value);
    a.toWorld(a.rig.point(head, this.eyePair[1], u.eyeB.value), u.eyeB.value);
    // The eyes themselves never dim. Their glow swells a little when he has you (watching, or round
    // the door), and it is thrown forward: from behind his head there is none.
    const attention = Math.max(a.peekAmount, a.stare, a.walking ? 0 : 0.35);
    const on = this.eyeGlow > 0 && !this.hidden, headQ = _q.copy(yawQ).multiply(head.wq);
    // the dark takes them too: at night they are only there once you are close enough (lights on, always)
    const gr = this.look.glowReach ?? [3.5, 7.5];
    const seen = !on ? 0 : this.rawOn ? 1 : 1 - THREE.MathUtils.smoothstep(u.eyeA.value.distanceTo(eye), gr[0], gr[1]);
    const facing = THREE.MathUtils.smoothstep(a.faceDir(_f).dot(_t.copy(eye).sub(u.eyeA.value).normalize()), -0.15, 0.45);
    u.eyeGlow.value.set(this.rawOn ? 0 : 0.2 * this.eyeGlow * (0.7 + 0.3 * attention) * seen, 0.034 * P.scale, seen);
    // ...and him: lit by them once he is close (never with the lights on: he is simply there then)
    const dEye = u.eyeA.value.distanceTo(eye), lr = this.look.eyeLit ?? { near: 1.3, far: 4.6, gain: 0, radius: 0.25 };      // (0: only his eyes glow)
    u.eyeLit.value.set(this.rawOn || !on ? 0 : lr.gain * this.eyeGlow * (1 - THREE.MathUtils.smoothstep(dEye, lr.near, lr.far)) ** 1.5, lr.radius * P.scale, 0);
    u.eyeX.value.set(1, 0, 0).applyQuaternion(headQ); u.eyeY.value.set(0, 1, 0).applyQuaternion(headQ);
    u.eyeBox.value.set(...EYE.box).multiplyScalar(P.scale);
    this.eyes.forEach((e, i) => {
      const at = i ? u.eyeB.value : u.eyeA.value;
      e.core.visible = seen > 0.01; e.halo.visible = seen > 0.01 && !this.rawOn && facing > 0.01;
      e.core.position.copy(at); e.core.quaternion.copy(headQ); e.core.scale.setScalar(P.scale);
      e.halo.position.copy(at); e.halo.quaternion.copy(headQ); e.halo.scale.setScalar(P.scale);
      e.core.opacity = seen;
      e.halo.opacity = Math.min(1, this.eyeGlow) * (0.75 + 0.25 * attention) * facing * seen;
    });
    this.night.mesh.updateVersion(); this.raw.mesh.updateVersion();
  }
}
