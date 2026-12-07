// Air. The room is a still photograph until something in it moves: this is the dust.
//
// A few hundred motes hang in the air in front of the desk. They are only ever visible where the
// monitors' light falls on them, and only as bright as the monitors are that instant, so they
// follow every flicker and brown-out; everywhere else they are nothing at all (not dark specks:
// transparent). With the lights on there is no dust (the capture is shown as it was taken).
//
// They are their own small SplatMesh in local coordinates (the viewer keeps centres far from the
// world origin only coarsely; a mote is a millimetre across). The drift is worked out on the GPU
// from each mote's resting place and the time, so nothing is uploaded per frame.
//
//   const air = createAir(scene, LOOK, { origin, yaw });     // origin: the box's centre in the world; yaw: local +x = room u, +z = room v
//   each frame:  air.update(time, gainUltrawide, gainSecond, visible, camera.position);
import * as THREE from "three";
import { SplatMesh, dyno } from "@sparkjsdev/spark";

// local frame: x across the desk (room u), y up, z toward the screens (room v). Metres.
const BOX = [2.7, 1.3, 1.45];                                   // full size of the volume of air
// the two screens, as lines of light: [ax, ay, az, bx, by, bz]
const SCREENS = [[-0.10, -0.08, 0.67, 0.85, -0.08, 0.67], [-0.95, -0.25, 0.64, -0.42, -0.25, 0.64]];
const ID_Q = new THREE.Quaternion();

export function createAir(scene, look, o = {}) {
  const N = o.count ?? 700, A = { reach: 0.38, bright: 1.25, ...look.air };
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const mesh = new SplatMesh({ constructSplats: (sp) => {
    const c = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color(1, 1, 1);
    for (let i = 0; i < N; i++) {
      c.set((rnd() - 0.5) * BOX[0], (rnd() - 0.5) * BOX[1], (rnd() - 0.5) * BOX[2]);
      const r = 0.0006 + 0.0009 * rnd() * rnd();                // most are tiny; a few are big enough to be a fleck
      sp.pushSplat(c, s.set(r, r, r), ID_Q, 0.55 + 0.4 * rnd(), col);
    }
  } });
  const u = {
    air: dyno.dynoVec3(new THREE.Vector3(0, 0, 0)),             // x = ultrawide's light, y = second monitor's, z = time
    airBox: dyno.dynoVec3(new THREE.Vector3(...BOX)),
    airK: dyno.dynoVec3(new THREE.Vector3(A.reach, A.bright, 0)),
    airEye: dyno.dynoVec3(new THREE.Vector3(0, 0, -50)),          // your eye, in the box's frame
    scrA0: dyno.dynoVec3(new THREE.Vector3(...SCREENS[0].slice(0, 3))), scrA1: dyno.dynoVec3(new THREE.Vector3(...SCREENS[0].slice(3))),
    scrB0: dyno.dynoVec3(new THREE.Vector3(...SCREENS[1].slice(0, 3))), scrB1: dyno.dynoVec3(new THREE.Vector3(...SCREENS[1].slice(3))),
    airCold: dyno.dynoVec3(look.cold.clone()), airPale: dyno.dynoVec3(look.pale.clone()),
  };
  const drift = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, air: "vec3", airBox: "vec3", airK: "vec3", airEye: "vec3", scrA0: "vec3", scrA1: "vec3", scrB0: "vec3", scrB1: "vec3", airCold: "vec3", airPale: "vec3" },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [dyno.unindent(`
      float airHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      // light from a screen (a line of light a..b, facing -z) on a point: falls off with distance, and there is none behind it
      float airLight(vec3 p, vec3 a, vec3 b, float reach) {
        vec3 ab = b - a;
        vec3 L = a + clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0) * ab - p;
        float d2 = dot(L, L);
        return max(L.z, 0.0) / sqrt(d2 + 1e-5) / (1.0 + d2 / (reach * reach));
      }
    `)],
    statements: ({ inputs, outputs }) => dyno.unindentLines(`
      ${outputs.gsplat} = ${inputs.gsplat};
      {
        vec3 c0 = ${inputs.gsplat}.center, box = ${inputs.airBox};
        float h = airHash(c0), h2 = airHash(c0.zxy + 3.1), t = ${inputs.air}.z;
        // each mote sinks very slowly and wanders; the whole room turns over, slower still
        vec3 p = c0 + vec3(
          0.045 * sin(t * (0.05 + 0.07 * h) + h * 40.0) + 0.02 * sin(t * 0.021 + c0.y * 3.0),
          -t * (0.0018 + 0.004 * h2) + 0.02 * sin(t * (0.04 + 0.05 * h2) + h * 17.0),
          0.04 * cos(t * (0.045 + 0.06 * h2) + h2 * 31.0));
        p = (fract(p / box + 0.5) - 0.5) * box;
        ${outputs.gsplat}.center = p;
        vec3 e = min(p + 0.5 * box, 0.5 * box - p);                      // how far inside the box: at its faces a mote is gone, so nothing is seen to wrap round
        float inside = smoothstep(0.0, 0.1, min(e.x, min(e.y, e.z)));
        float l = ${inputs.air}.x * airLight(p, ${inputs.scrA0}, ${inputs.scrA1}, ${inputs.airK}.x)
                + ${inputs.air}.y * airLight(p, ${inputs.scrB0}, ${inputs.scrB1}, ${inputs.airK}.x);
        // a mote turns as it falls: it catches the light, and loses it
        float glint = 0.2 + 0.8 * pow(0.5 + 0.5 * sin(t * (0.35 + 0.9 * h) + h2 * 50.0), 3.0);
        l *= glint * inside * smoothstep(0.3, 0.7, distance(p, ${inputs.airEye}));   // one right in front of your eye would be a disc of fog: it is not there
        ${outputs.gsplat}.rgba = vec4(mix(${inputs.airCold}, ${inputs.airPale}, clamp(l * 1.6, 0.0, 1.0)) * min(l * 2.2, 1.0) * ${inputs.airK}.y,
                                      ${inputs.gsplat}.rgba.a * clamp(l * 4.0, 0.0, 1.0));
      }
    `),
  });
  mesh.objectModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => ({ gsplat: drift.apply({ gsplat, ...u }).gsplat }));
  mesh.updateGenerator();
  if (o.origin) mesh.position.copy(o.origin);
  mesh.rotation.y = o.yaw ?? 0;
  mesh.visible = false;
  scene.add(mesh);

  return {
    mesh, uniforms: u,
    // gains: how bright each monitor is this frame (flicker included). visible: false with the lights on, or when the quality level says no extras.
    update(time, gainA, gainB, visible = true, eye = null) {
      mesh.visible = !!visible;
      if (!visible) return;
      u.air.value.set(gainA, gainB, time);
      if (eye) mesh.worldToLocal(u.airEye.value.copy(eye));
      mesh.updateVersion();
    },
  };
}
