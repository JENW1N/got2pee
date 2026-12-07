// A rigged splat creature in the scene: the splats, their skinning, the prop in
// its hand, and the shading that puts it in the same night as the rooms.
//
// Files (tools/creature_rig.py, tools/sword_splat.py), all in public/creatures/:
//   <name>.spz         captured colours           (lights on)
//   <name>_night.spz   light layers               (the game)
//   <name>.rig.json    bones                      <name>.skin.bin   4 bones + 4 weights per splat
// Both splat files have the same splats in the same order, so one skin serves both.
import * as THREE from "three";
import { SplatMesh, SplatSkinning, SplatSkinningMode } from "@sparkjsdev/spark";
import { BillAnimator } from "./bill.js";
import { createCreatureShading, createBladeShading } from "./creatureShade.js";
import { asset } from "../asset.js";

const ID_Q = new THREE.Quaternion(), ZERO = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

async function skinned(url, skin, numBones) {
  const mesh = new SplatMesh({ url });
  await mesh.initialized;
  const n = skin.length / 8;
  const skinning = new SplatSkinning({ mesh, numSplats: n, numBones, mode: SplatSkinningMode.DUAL_QUATERNION });
  // Spark's dual-quaternion path turns a splat about the origin and adds (pos - restPos); with every
  // rest set to identity/zero it applies exactly the rigid delta we hand it (see Rig.deltas).
  for (let i = 0; i < numBones; i++) skinning.setRestQuatPos(i, ID_Q, ZERO);
  const d = skinning.skinData;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) d[i * 4 + k] = skin[i * 8 + 4 + k] | (skin[i * 8 + k] << 8);
  skinning.skinTexture.needsUpdate = true;
  mesh.skinning = skinning;
  return { mesh, skinning };
}

export class Bill {
  // look: src/look.js LOOK. Returns once everything is loaded and in the scene.
  static async load(scene, look, opts = {}) {
    const base = asset("creatures/bill");
    const [rig, skinBuf, swordInfo, mocap] = await Promise.all([
      fetch(base + ".rig.json").then((r) => r.json()),
      fetch(base + ".skin.bin").then((r) => r.arrayBuffer()),
      fetch(asset("creatures/sword.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      // captured clips, retargeted (tools/mocap_retarget.mjs); without the file he runs on rules alone
      fetch(base + ".mocap.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const skin = new Uint8Array(skinBuf);
    const self = new Bill();
    self.look = look;
    self.anim = new BillAnimator(rig, { ...opts.anim, ...(mocap ? { mocap } : {}) });
    const P = self.anim.P;
    const nb = rig.bones.length;
    self.night = await skinned(base + "_night.spz", skin, nb);
    self.raw = await skinned(base + ".spz", skin, nb);
    self.shade = createCreatureShading(look);
    self.night.mesh.worldModifier = self.shade.modifier;
    // (not seen until all of him is here: the sword is still to come, and until setRaw below both his bodies, the
    // night's and the lit one, would stand at the world's origin in their rest pose)
    for (const m of [self.night.mesh, self.raw.mesh]) { m.updateGenerator(); m.visible = false; scene.add(m); }
    // the sword: rigid, so it is simply placed each frame
    self.sword = null;
    if (swordInfo) {
      const tip = new THREE.Vector3(...swordInfo.tip).length();
      self.swordScale = P.swordReach / tip;                       // file is in metres; this fits it to his reach
      self.blade = createBladeShading(look);
      const n = new SplatMesh({ url: asset("creatures/sword_night.spz") }), r = new SplatMesh({ url: asset("creatures/sword.spz") });
      await Promise.all([n.initialized, r.initialized]);
      n.worldModifier = self.blade.modifier; n.updateGenerator();
      n.visible = r.visible = false;
      scene.add(n, r);
      self.sword = { night: n, raw: r, info: swordInfo };
    }
    self.setRaw(false);
    self.bladeA = new THREE.Vector3(); self.bladeB = new THREE.Vector3(); self.bladeGain = 0;
    self.q = []; self.t = [];
    self.update(1 / 60, new THREE.Vector3(0, 1.5, 3));
    return self;
  }

  setRaw(on) { this.rawOn = on; this.setVisible(!this.hidden); }
  // hidden = not in the scene at all (the game parks him out of sight); his blade throws no light either
  setVisible(on) {
    this.hidden = !on;
    const raw = this.rawOn;
    this.night.mesh.visible = on && !raw; this.raw.mesh.visible = on && raw;
    if (this.sword) { this.sword.night.visible = on && !raw; this.sword.raw.visible = on && raw; }
    if (!on) this.bladeGain = 0;
  }
  get events() { return this.anim.events; }
  // the cut (see BillAnimator.swing): start one at a world position; where he is in it; the blade, in the world
  swing(target) { return this.anim.swing(target); }
  get swinging() { return this.anim.swinging; }
  get swingLive() { return this.anim.swingLive; }
  bladeWorld(grip, tip) { this.anim.toWorld(this.anim.sword.grip, grip); this.anim.toWorld(this.anim.sword.tip, tip); }
  elbowWorld(out) { return this.anim.toWorld(this.anim.b.foreArmR.wp, out); }      // the arm behind the blade hits too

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

    // the blade, in the world: where it is, and the line of light it throws
    a.toWorld(a.sword.grip, _a); a.toWorld(a.sword.tip, _b);
    this.bladeA.lerpVectors(_a, _b, 0.22); this.bladeB.copy(_b);          // the glowing part starts above the guard
    // it brightens when it scrapes, and never quite holds still
    const scrape = Math.min(1, a.sword.scrape / 1.2);
    const flick = 0.9 + 0.1 * Math.sin(time * 9.1) * Math.sin(time * 5.3 + 1.7);
    // the dark takes the blade too: its glow, and the light it throws, only carry so far to your eye
    const gr = this.look.glowReach ?? [3.5, 7.5];
    const seen = 1 - THREE.MathUtils.smoothstep(_a.distanceTo(eye), gr[0], gr[1]);
    const cut = 1 + 0.9 * a.sw.glow;                                      // it flares when he throws it
    this.bladeGain = this.look.blade.gain * flick * (1 + 0.35 * scrape) * seen * cut;
    if (this.sword) {
      const sq = new THREE.Quaternion().setFromAxisAngle(UP, a.root.yaw).multiply(a.sword.quat);
      for (const m of [this.sword.night, this.sword.raw]) { m.position.copy(_a); m.quaternion.copy(sq); m.scale.setScalar(P.scale * this.swordScale); }
      const u = this.blade.uniforms;
      u.eye.value.copy(eye); u.glow.value.set(flick * (1 + 0.5 * scrape) * seen * cut, time, 0.18);
      if (!this.bladeBase) this.bladeBase = [u.bladeColor.value.clone(), u.bladeCore.value.clone()];
      u.bladeColor.value.copy(this.bladeBase[0]).multiplyScalar(seen); u.bladeCore.value.copy(this.bladeBase[1]).multiplyScalar(seen);
      this.sword.night.updateVersion();
    }
    const u = this.shade.uniforms;
    u.eye.value.copy(eye); u.axis.value.x = a.root.pos.x; u.axis.value.z = a.root.pos.z;      // (where he stands: the shader rounds him about it)
    this.applyBlade(u);
    u.bladeGain.value.x *= this.look.blade.self;          // he carries it: it lights him harder than the walls
    this.night.mesh.updateVersion();
  }

  // give any night shader the blade's light (the rooms use it too: see src/night.js)
  applyBlade(u) {
    u.bladeA.value.copy(this.bladeA); u.bladeB.value.copy(this.bladeB);
    u.bladeGain.value.set(this.bladeGain, this.look.blade.soften);
    u.bladeColor.value.copy(this.look.blade.color);
  }
}
