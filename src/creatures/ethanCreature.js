// Ethan in the scene: his splats, their skinning, and the night he crawls in.
// Same files and conventions as Bill and Anderson (see creature.js); no prop, no light of his own.
//
//   const e = await Ethan.load(scene, LOOK);
//   e.anim.teleport(pos, yaw);  e.anim.want.look = camera.position;
//   each frame:  e.update(dt, camera.position, time);   bill?.applyBlade(e.uniforms);   // Bill's sword lights him too
//
// He was captured standing (tools/creature_rig_ethan.py) and is never seen that way: the animator
// (ethan.js) lays him down and walks him on eight limbs, four of them copies of his own.
import * as THREE from "three";
import { SplatMesh, SplatSkinning, SplatSkinningMode } from "@sparkjsdev/spark";
import { EthanAnimator } from "./ethan.js";
import { createCreatureShading } from "./creatureShade.js";
import { asset } from "../asset.js";

const ID_Q = new THREE.Quaternion(), ZERO = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _t = new THREE.Vector3();

async function skinned(url, skin, numBones) {
  const mesh = new SplatMesh({ url });
  await mesh.initialized;
  const n = skin.length / 8;
  const skinning = new SplatSkinning({ mesh, numSplats: n, numBones, mode: SplatSkinningMode.DUAL_QUATERNION });
  for (let i = 0; i < numBones; i++) skinning.setRestQuatPos(i, ID_Q, ZERO);      // (rest = identity: we hand it rigid deltas, see Rig.deltas)
  const d = skinning.skinData;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) d[i * 4 + k] = skin[i * 8 + 4 + k] | (skin[i * 8 + k] << 8);
  skinning.skinTexture.needsUpdate = true;
  mesh.skinning = skinning;
  return { mesh, skinning };
}

export class Ethan {
  // look: src/look.js LOOK. opts: { anim: EthanAnimator params }. Returns once everything is loaded and in the scene.
  static async load(scene, look, opts = {}) {
    const base = asset("creatures/ethan");
    const [rig, skinBuf] = await Promise.all([
      fetch(base + ".rig.json").then((r) => r.json()),
      fetch(base + ".skin.bin").then((r) => r.arrayBuffer()),
    ]);
    const skin = new Uint8Array(skinBuf);
    const self = new Ethan();
    self.look = look;
    self.anim = new EthanAnimator(rig, opts.anim);
    const nb = rig.bones.length;
    self.night = await skinned(base + "_night.spz", skin, nb);
    self.raw = await skinned(base + ".spz", skin, nb);
    self.shade = createCreatureShading(look);
    self.uniforms = self.shade.uniforms;                       // hand these to Bill.applyBlade() to let his sword light Ethan
    self.night.mesh.worldModifier = self.shade.modifier;
    for (const m of [self.night.mesh, self.raw.mesh]) { m.updateGenerator(); m.visible = false; scene.add(m); }      // (not seen until all of him is here)
    self.seen = true;
    self.setRaw(false);
    self.q = []; self.t = [];
    self.update(1 / 60, new THREE.Vector3(0, 1.5, 3));
    return self;
  }

  setRaw(on) { this.rawOn = on; this.show(); }
  // hidden = not in the world at all (the rules ask this). seen = whether he is drawn where he is: the page turns
  // that off while the room he is in is not in the scene, and he goes on with what he was doing.
  setVisible(on) { this.hidden = !on; this.show(); }
  setSeen(on) { if (this.seen !== !!on) { this.seen = !!on; this.show(); } }
  show() { const on = !this.hidden && this.seen; this.night.mesh.visible = on && !this.rawOn; this.raw.mesh.visible = on && this.rawOn; }
  get events() { return this.anim.events; }
  // where his face is, in the world (what he looks from, and what you see looking at you)
  headWorld(out = new THREE.Vector3()) { return (this.anim.headWorld ?? this.anim.eyeWorld).call(this.anim, out); }
  hiss() { return this.anim.hiss?.(); }
  lunge(target) { return this.anim.lunge?.(target); }
  get lunging() { return !!this.anim.lunging; }

  // dt seconds; eye = camera position in the world (for the dark's reach)
  update(dt, eye, time = 0) {
    const a = this.anim, P = a.P;
    if (dt > 0) a.update(dt);
    if (this.hidden || !this.seen) return;                     // (nothing of him is drawn: no bones to send)
    const { q, t } = a.rig.deltas(this.q, this.t);
    const cur = this.rawOn ? this.raw : this.night;
    for (let i = 0; i < a.rig.bones.length; i++) {
      _q.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]); _t.set(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
      cur.skinning.setBoneQuatPos(i, _q, _t);
    }
    cur.skinning.updateBones();
    const yawQ = _q.setFromAxisAngle(UP, a.root.yaw), scale = P.scale ?? 1;
    for (const m of [this.night.mesh, this.raw.mesh]) { m.position.copy(a.root.pos); m.quaternion.copy(yawQ); m.scale.setScalar(scale); }
    const u = this.uniforms;
    u.eye.value.copy(eye); u.axis.value.x = a.root.pos.x; u.axis.value.z = a.root.pos.z;      // (where he is: the shader rounds him about it)
    this.night.mesh.updateVersion(); this.raw.mesh.updateVersion();
  }
}
