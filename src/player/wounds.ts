import { dry } from '../world/look';
import { Color, DoubleSide, MeshStandardMaterial, Vector2, Vector3, Vector4 } from 'three';
import type { Body } from './bodies';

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

/** Turns eyelids around the eyes and the chin around the jaw, before the skeleton moves the head. */
const FACE = /* glsl */ `
  attribute vec4 aFace;
  uniform vec2 uFace;
  uniform vec4 uSkull;
  uniform float uClose;
  vec3 hinge(vec3 p, vec2 at, float angle) {
    vec2 d = p.yz - at;
    float c = cos(angle), s = sin(angle);
    return vec3(p.x, at + vec2(d.x * c - d.y * s, d.x * s + d.y * c));
  }`;

/**
 * Dyes clothes and leaves skin alone. Folds stay, because only the color changes and not how light or dark a spot is
 * compared with the cloth around it. The head has its own part of the sheet, to the right of the body's.
 */
const DYE = /* glsl */ `
  if (vMapUv.x < 0.6667) {
    float light = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    float arm = abs(vRest.x);
    if (vRest.y > 0.93) {
      float cloth = arm < 0.6 ? 1.0 - smoothstep(0.075, 0.12, light) * step(0.36, arm) : 0.0;
      diffuseColor.rgb = mix(diffuseColor.rgb, uDyes[0].rgb * clamp(light / 0.0185, 0.45, 1.5), uDyes[0].a * cloth);
    } else if (vRest.y > 0.095) diffuseColor.rgb = mix(diffuseColor.rgb, uDyes[1].rgb * clamp(light / 0.026, 0.5, 1.6), uDyes[1].a);
    else diffuseColor.rgb = mix(diffuseColor.rgb, uDyes[2].rgb * clamp(0.75 + light * 2.0, 0.5, 1.2), uDyes[2].a * (1.0 - smoothstep(0.35, 0.5, light)));
  }`;

/** The beat, 0 to 1, for everything on stage that glows. */
export const pulse = { value: 0 };

/** A metallic jacket, dark pants, and tubes of light along the zip, the cuffs, the shoulders and down the legs. */
const STAGE = /* glsl */ `
  float tube = 0.0;
  if (vMapUv.x < 0.6667) {
    float light = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    float arm = abs(vRest.x);
    float front = step(0.0, vRest.z);
    if (vRest.y > 0.93 && arm < 0.66) {
      diffuseColor.rgb = uStage[0] * (0.34 + 0.5 * clamp(light / 0.03, 0.3, 1.4));
      onStage = 1.0;
      tube = max(1.0 - smoothstep(0.006, 0.013, abs(arm - 0.635)), 1.0 - smoothstep(0.006, 0.013, abs(arm - 0.33)));
      if (arm < 0.2) tube = max(tube, max(front * (1.0 - smoothstep(0.005, 0.011, abs(arm - 0.055))), 1.0 - smoothstep(0.006, 0.013, abs(vRest.y - 0.965))));
    } else if (vRest.y > 0.1) {
      diffuseColor.rgb = vec3(0.012, 0.012, 0.016) * (0.6 + 9.0 * light);
      tube = 1.0 - smoothstep(0.005, 0.011, abs(vRest.z + 0.005)) ;
      tube *= step(0.085, arm);
    }
  }`;

/** Clothes that can soak up blood. Every person has their own, but the graphics card sees one program. */
export function clothes(body?: Body, seated = false, stage?: { jacket: number; glow: number }): { material: MeshStandardMaterial; stains: Vector4[]; dyes: Vector4[]; face: Vector2 } {
  /** How far the eyes are shut and the mouth is open, 0 to 1. */
  const face = new Vector2();
  const stains = Array.from({ length: MOST }, () => new Vector4(0, -9, 0, 0));
  /** Jacket, pants and shoes: a color, and how much of it. */
  const dyes = Array.from({ length: 3 }, () => new Vector4());
  const material = body
    ? dry(new MeshStandardMaterial({ map: body.map, normalMap: body.normalMap, roughness: 0.74, alphaTest: 0.42, side: DoubleSide, envMapIntensity: 0.75 }))
    : new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uStains'] = { value: stains };
    shader.uniforms['uDyes'] = { value: dyes };
    if (stage) {
      shader.uniforms['uStage'] = { value: [new Color(stage.jacket), new Color(stage.glow)] };
      shader.uniforms['uPulse'] = pulse;
    }
    shader.uniforms['uFace'] = { value: face };
    if (body) shader.uniforms['uSkull'] = { value: new Vector4(...body.face.eye, ...body.face.jaw) };
    if (body) shader.uniforms['uClose'] = { value: body.face.close };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        ${seated ? 'attribute vec3 aRest;' : ''}
        ${body && !seated ? FACE : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = ${seated ? 'aRest' : 'position'};
        ${body && !seated ? `
        transformed = hinge(transformed, uSkull.xy, uFace.x * (aFace.x * uClose - aFace.y * 0.12));
        transformed = hinge(transformed, uSkull.zw, uFace.y * aFace.z * 0.2);` : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        uniform vec4 uStains[${MOST}];
        uniform vec4 uDyes[3];
        ${stage ? 'uniform vec3 uStage[2]; uniform float uPulse; float onStage = 0.0;' : ''}
        float soaked = 0.0;
        float ragged(vec3 p) { return sin(p.x * 61.0 + p.y * 23.0) * sin(p.y * 47.0 - p.z * 31.0) * sin(p.z * 71.0 + p.x * 17.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${body ? (stage ? STAGE : DYE) : ''}
        for (int i = 0; i < ${MOST}; i++) {
          vec4 s = uStains[i];
          if (s.w <= 0.0) continue;
          vec3 d = vRest - s.xyz;
          if (d.y < 0.0) d.y *= 0.42; // it runs down
          soaked = max(soaked, 1.0 - smoothstep(0.55, 1.0, length(d) / s.w + ragged(vRest) * 0.3));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.2, 0.005, 0.006), vec3(0.055, 0.001, 0.002), soaked), soaked * 0.94);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, soaked);' + (stage ? '\nroughnessFactor = mix(roughnessFactor, 0.3, onStage);' : ''))
      .replace('#include <metalnessmap_fragment>', stage ? '#include <metalnessmap_fragment>\nmetalnessFactor = onStage * 0.85;' : '#include <metalnessmap_fragment>')
      .replace('#include <emissivemap_fragment>', stage ? '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uStage[1] * tube * (0.7 + 3.6 * uPulse);' : '#include <emissivemap_fragment>');
  };
  material.customProgramCacheKey = () => (body ? (stage ? 'stage' : seated ? 'seated' : 'realistic') : 'clothes');
  return { material, stains, dyes, face };
}
