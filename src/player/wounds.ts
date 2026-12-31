import { MeshStandardMaterial, Vector3, Vector4 } from 'three';

export const MOST = 8;

/** A place on the body, in the T-pose, that bleeds through the clothes. */
export interface Wound { x: number; y: number; z: number; size: number; age: number }

/** Where on the T-pose a hit lands. at is relative to the feet and turned so that the body faces +z. */
export function woundAt(at: Vector3, size: number): Wound {
  const y = Math.min(1.72, Math.max(0.25, at.y));
  const around = Math.atan2(at.x, at.z);
  if (y > 1.5) return { x: Math.sin(around) * 0.085, y, z: Math.cos(around) * 0.1, size: size * 0.7, age: 0 };
  if (y < 0.86) {
    const side = at.x >= 0 ? 1 : -1;
    return { x: side * 0.084 + Math.sin(around) * 0.06, y, z: Math.cos(around) * 0.075, size: size * 0.8, age: 0 };
  }
  return { x: Math.sin(around) * 0.17, y, z: Math.cos(around) * 0.12, size, age: 0 };
}

/** Clothes that can soak up blood. Every person has their own, but the graphics card sees one program. */
export function clothes(): { material: MeshStandardMaterial; stains: Vector4[] } {
  const stains = Array.from({ length: MOST }, () => new Vector4(0, -9, 0, 0));
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uStains'] = { value: stains };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        uniform vec4 uStains[${MOST}];
        float soaked = 0.0;
        float ragged(vec3 p) { return sin(p.x * 61.0 + p.y * 23.0) * sin(p.y * 47.0 - p.z * 31.0) * sin(p.z * 71.0 + p.x * 17.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        for (int i = 0; i < ${MOST}; i++) {
          vec4 s = uStains[i];
          if (s.w <= 0.0) continue;
          vec3 d = vRest - s.xyz;
          if (d.y < 0.0) d.y *= 0.42; // it runs down
          soaked = max(soaked, 1.0 - smoothstep(0.55, 1.0, length(d) / s.w + ragged(vRest) * 0.3));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.2, 0.005, 0.006), vec3(0.055, 0.001, 0.002), soaked), soaked * 0.94);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, soaked);');
  };
  material.customProgramCacheKey = () => 'clothes';
  return { material, stains };
}
