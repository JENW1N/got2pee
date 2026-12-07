// Night shading for things that move: a creature, and the sword it carries.
//
// The rooms are baked (tools/relight.py traces their light once). A creature
// cannot be: it walks through the light. So its splat file carries what the
// shader needs to light it live (tools/creature_rig.py):
//   r     = albedo x ambient occlusion
//   g, b  = the surface normal, octahedral, in the splat's OWN frame. The shader
//           turns it by the splat's rotation, which skinning has already posed,
//           so the normal follows the body for free.
// Same rule of the palette as the rooms (src/look.js): the dark is red and only
// reaches as far as your eyes have adjusted; light is cold. The one light a
// creature brings with it is the blade: a line of light, grip to tip.
import * as THREE from "three";
import { dyno } from "@sparkjsdev/spark";

export const bladeGLSL = dyno.unindent(`
  // light from a glowing segment a-b: x = how much, yzw = direction to it
  vec4 bladeLight(vec3 p, vec3 a, vec3 b, vec2 gain) {
    vec3 ab = b - a;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    vec3 L = a + t * ab - p;
    float d2 = dot(L, L);
    return vec4(gain.x / (d2 + gain.y), L / sqrt(d2 + 1e-6));
  }
`);

export function bladeUniforms() {
  return {
    bladeA: dyno.dynoVec3(new THREE.Vector3(0, -100, 0)),
    bladeB: dyno.dynoVec3(new THREE.Vector3(0, -100, 0.1)),
    // x = strength (0 = no blade), y = softening radius squared (m^2)
    bladeGain: dyno.dynoVec2(new THREE.Vector2(0, 0.05)),
    bladeColor: dyno.dynoVec3(new THREE.Vector3(0.22, 0.72, 1.0)),
  };
}

// ---------------------------------------------------------------- the body
export function createCreatureShading(look) {
  const uniforms = {
    ambient: dyno.dynoVec3(look.ambient.clone()),
    cold: dyno.dynoVec3(look.cold.clone()),
    pale: dyno.dynoVec3(look.pale.clone()),
    eye: dyno.dynoVec3(new THREE.Vector3()),
    dark: dyno.dynoVec3(new THREE.Vector3(look.reach, look.farFloor, look.contrast)),
    // x, z = where the body stands (its upright axis, in the world: set every frame by whoever owns it);
    // y = how much of the captured normal is kept against the body's own roundness (see `round` below)
    axis: dyno.dynoVec3(new THREE.Vector3(0, look.creatureNormal ?? 0.3, 0)),
    ...bladeUniforms(),
  };
  const shade = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, ambient: "vec3", cold: "vec3", pale: "vec3", eye: "vec3", dark: "vec3", axis: "vec3", bladeA: "vec3", bladeB: "vec3", bladeGain: "vec2", bladeColor: "vec3" },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [bladeGLSL, dyno.unindent(`
      vec3 creatureShade(vec3 layers, vec3 center, vec4 q, vec3 ambient, vec3 cold, vec3 pale, vec3 eye, vec3 dark, vec3 axis,
                         vec3 bladeA, vec3 bladeB, vec2 bladeGain, vec3 bladeColor) {
        vec2 o = layers.gb * 2.0 - 1.0;
        vec3 n = vec3(o, 1.0 - abs(o.x) - abs(o.y));
        float k = max(-n.z, 0.0);
        n.x += n.x >= 0.0 ? -k : k;
        n.y += n.y >= 0.0 ? -k : k;
        n = quatVec(q, normalize(n));
        // A captured body's normals are rough from one splat to the next, and a light held this close picks every one
        // of them out: a shirt came up in blotches. So most of the direction comes from the body's own shape (outward
        // from where it stands, tipped up a little: a trunk, a limb), and the captured normal is the texture on that.
        vec3 round = normalize(vec3(center.x - axis.x, 0.0, center.z - axis.z) + vec3(0.0, 0.22, 0.0));
        n = normalize(mix(round, n, axis.y));

        // the blade lights whatever faces it; wrapped, because cloth and skin are not mirrors
        vec4 bl = bladeLight(center, bladeA, bladeB, bladeGain);
        float facing = clamp(dot(n, bl.yzw) * 0.65 + 0.35, 0.0, 1.0);
        float lc = layers.r * min(bl.x, 1.6) * facing;
        vec3 lit = mix(bladeColor, pale, smoothstep(0.3, 1.0, lc)) * lc;

        // the dark: red, closing in with distance, giving way wherever real light lands
        float d = distance(center, eye);
        float near = exp(-(d * d) / (dark.x * dark.x));
        float a = pow(layers.r * 2.0, dark.z) * 0.5;
        // a body is not a wall: let the red catch its upward faces, so the shoulders and skull read first
        float form = 0.72 + 0.28 * n.y;
        return ambient * a * form * mix(dark.y, 1.0, near) * (1.0 - smoothstep(0.03, 0.34, lc)) + lit;
      }
    `)],
    statements: ({ inputs, outputs }) => dyno.unindentLines(`
      ${outputs.gsplat} = ${inputs.gsplat};
      ${outputs.gsplat}.rgba.rgb = creatureShade(
        ${inputs.gsplat}.rgba.rgb, ${inputs.gsplat}.center, ${inputs.gsplat}.quaternion,
        ${inputs.ambient}, ${inputs.cold}, ${inputs.pale}, ${inputs.eye}, ${inputs.dark}, ${inputs.axis},
        ${inputs.bladeA}, ${inputs.bladeB}, ${inputs.bladeGain}, ${inputs.bladeColor});
    `),
  });
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat },
    ({ gsplat }) => ({ gsplat: shade.apply({ gsplat, ...uniforms }).gsplat }));
  return { modifier, uniforms };
}

// ---------------------------------------------------------------- the blade
// Sword file layers (tools/sword_splat.py): r = albedo, g = how much this pixel glows.
export function createBladeShading(look) {
  const uniforms = {
    ambient: dyno.dynoVec3(look.ambient.clone()),
    cold: dyno.dynoVec3(look.cold.clone()),
    pale: dyno.dynoVec3(look.pale.clone()),
    eye: dyno.dynoVec3(new THREE.Vector3()),
    dark: dyno.dynoVec3(new THREE.Vector3(look.reach, look.farFloor, look.contrast)),
    // x = glow, y = time (shimmer), z = shimmer depth
    glow: dyno.dynoVec3(new THREE.Vector3(1, 0, 0.18)),
    bladeColor: dyno.dynoVec3((look.blade?.color ?? new THREE.Vector3(0.22, 0.72, 1)).clone()),
    bladeCore: dyno.dynoVec3((look.blade?.core ?? new THREE.Vector3(0.62, 0.95, 1)).clone()),
  };
  const shade = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, ambient: "vec3", cold: "vec3", pale: "vec3", eye: "vec3", dark: "vec3", glow: "vec3", bladeColor: "vec3", bladeCore: "vec3" },
    outTypes: { gsplat: dyno.Gsplat },
    globals: () => [dyno.unindent(`
      vec3 bladeShade(vec3 layers, vec3 center, vec3 ambient, vec3 cold, vec3 pale, vec3 eye, vec3 dark, vec3 glow,
                      vec3 bladeColor, vec3 bladeCore) {
        // light runs along the blade in slow bands, like something breathing inside the crystal
        float band = 0.5 + 0.5 * sin(dot(center, vec3(7.0, 9.0, 5.0)) - glow.y * 2.3);
        float e = layers.g * glow.x * (1.0 - glow.z + glow.z * band);
        // the sprite's own shading survives: dark pixels stay deep, only the brightest go pale
        vec3 lit = mix(bladeColor, bladeCore, smoothstep(0.55, 1.0, e)) * (0.10 + 0.95 * e * e);
        float d = distance(center, eye);
        float near = exp(-(d * d) / (dark.x * dark.x));
        float a = pow(layers.r * 2.0, dark.z) * 0.5;
        return ambient * a * mix(dark.y, 1.0, near) * (1.0 - smoothstep(0.03, 0.34, e)) + lit;
      }
    `)],
    statements: ({ inputs, outputs }) => dyno.unindentLines(`
      ${outputs.gsplat} = ${inputs.gsplat};
      ${outputs.gsplat}.rgba.rgb = bladeShade(${inputs.gsplat}.rgba.rgb, ${inputs.gsplat}.center,
        ${inputs.ambient}, ${inputs.cold}, ${inputs.pale}, ${inputs.eye}, ${inputs.dark}, ${inputs.glow},
        ${inputs.bladeColor}, ${inputs.bladeCore});
    `),
  });
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat },
    ({ gsplat }) => ({ gsplat: shade.apply({ gsplat, ...uniforms }).gsplat }));
  return { modifier, uniforms };
}
