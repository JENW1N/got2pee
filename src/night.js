// Per-splat shading for a night-baked splat (see tools/relight.py).
//
// The baked file carries light layers instead of colour:
//   r = albedo x ambient occlusion
//   b = light from the cold emitters (monitors)            (sqrt encoded)
//   g = a second emitter: another monitor, or -- when a tree is configured --
//       the string of fairy lights and the glow they throw (sqrt encoded)
// This turns those into colour on the GPU, before splats are blended, so the
// look and every flicker are live uniforms rather than baked pixels.
import * as THREE from "three";
import { dyno } from "@sparkjsdev/spark";
import { bladeGLSL, bladeUniforms } from "./creatures/creatureShade.js";

export function createNightShading(look) {
  const uniforms = {
    ambient: dyno.dynoVec3(look.ambient.clone()),
    cold: dyno.dynoVec3(look.cold.clone()),
    pale: dyno.dynoVec3(look.pale.clone()),
    // x, y = gains for the b and g layers (flicker applied), z = light gamma
    monitors: dyno.dynoVec3(new THREE.Vector3(look.monitorGain[0], look.monitorGain[1], look.lightGamma)),
    eye: dyno.dynoVec3(new THREE.Vector3()),
    // x = reach, y = far floor, z = albedo contrast
    dark: dyno.dynoVec3(new THREE.Vector3(look.reach, look.farFloor, look.contrast)),
    // fairy lights: where the tree is; x = time, y = chase phase, z = radius (0 = no tree in this splat)
    treePos: dyno.dynoVec3(new THREE.Vector3()),
    treeFx: dyno.dynoVec3(new THREE.Vector3(0, 0, 0)),
    // colour of the glow the tree is throwing right now
    treeCast: dyno.dynoVec3(new THREE.Vector3()),
    // a creature's blade: a moving line of cold light (off until something sets it; see Bill.applyBlade)
    ...bladeUniforms(),
  };

  const shade = new dyno.Dyno({
    inTypes: {
      gsplat: dyno.Gsplat,
      ambient: "vec3", cold: "vec3", pale: "vec3", monitors: "vec3", eye: "vec3", dark: "vec3",
      treePos: "vec3", treeFx: "vec3", treeCast: "vec3",
      bladeA: "vec3", bladeB: "vec3", bladeGain: "vec2", bladeColor: "vec3",
    },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [
      bladeGLSL,
      dyno.unindent(`
        // five strings of bulbs
        vec3 festive(float k) {
          if (k < 0.5) return vec3(1.00, 0.09, 0.05);   // red
          if (k < 1.5) return vec3(0.08, 1.00, 0.20);   // green
          if (k < 2.5) return vec3(1.00, 0.55, 0.08);   // amber
          if (k < 3.5) return vec3(0.14, 0.36, 1.00);   // blue
          return vec3(1.00, 0.14, 0.70);                // pink
        }
        float bulbHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        vec3 nightShade(vec3 layers, vec3 center, vec3 ambient, vec3 cold, vec3 pale,
                        vec3 monitors, vec3 eye, vec3 dark,
                        vec3 treePos, vec3 treeFx, vec3 treeCast,
                        vec3 bladeA, vec3 bladeB, vec2 bladeGain, vec3 bladeColor) {
          float l1 = layers.b * monitors.x;
          float l2 = layers.g * monitors.y;
          bool tree = treeFx.z > 0.0;

          // cold light: layers are sqrt-encoded, so add them as energy
          float lc = pow(tree ? l1 : sqrt(l1 * l1 + l2 * l2), monitors.z);
          vec3 lit = mix(cold, pale, smoothstep(0.18, 0.85, lc)) * lc;
          float l = lc;

          if (tree) {
            // each real bulb picks a string by where it sits; the strings light
            // in turn, and every bulb has its own nervous shimmer on top
            float h = bulbHash(floor(center * 16.0));
            float k = floor(h * 5.0);
            float wave = 0.5 + 0.5 * sin(treeFx.y - k * 1.2566);
            float on = mix(0.05, 1.0, smoothstep(0.30, 0.72, wave))
                     * (0.78 + 0.22 * sin(treeFx.x * (3.0 + 6.0 * h) + h * 40.0));
            float bulb = step(distance(center, treePos), treeFx.z) * smoothstep(0.30, 0.38, layers.g);
            vec3 bulbs = festive(k) * layers.g * 1.7 * on * monitors.y;
            // everything else just catches the glow the tree is throwing right now
            float lg = pow(l2, monitors.z);
            lit += mix(treeCast * lg, bulbs, bulb);
            l = max(lc, mix(lg, 1.0, bulb));
          }

          // a blade passing: no shadows, no normals -- just how close it is, on what the surface is
          if (bladeGain.x > 0.0) {
            float lb = layers.r * min(bladeLight(center, bladeA, bladeB, bladeGain).x, 1.4);
            lit += mix(bladeColor, pale, smoothstep(0.3, 1.0, lb)) * lb;
            l = max(l, lb);
          }

          // the dark: red, and it closes in with distance from the eye.
          // It is not light -- wherever real light lands, the red gives way.
          float d = distance(center, eye);
          float near = exp(-(d * d) / (dark.x * dark.x));
          float a = pow(layers.r * 2.0, dark.z) * 0.5;
          vec3 c = ambient * a * mix(dark.y, 1.0, near) * (1.0 - smoothstep(0.03, 0.34, l));

          return c + lit;
        }
      `),
    ],
    statements: ({ inputs, outputs }) =>
      dyno.unindentLines(`
        ${outputs.gsplat} = ${inputs.gsplat};
        ${outputs.gsplat}.rgba.rgb = nightShade(
          ${inputs.gsplat}.rgba.rgb, ${inputs.gsplat}.center,
          ${inputs.ambient}, ${inputs.cold}, ${inputs.pale},
          ${inputs.monitors}, ${inputs.eye}, ${inputs.dark},
          ${inputs.treePos}, ${inputs.treeFx}, ${inputs.treeCast},
          ${inputs.bladeA}, ${inputs.bladeB}, ${inputs.bladeGain}, ${inputs.bladeColor});
      `),
  });

  const modifier = dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => ({ gsplat: shade.apply({ gsplat, ...uniforms }).gsplat }),
  );

  return { modifier, uniforms };
}
