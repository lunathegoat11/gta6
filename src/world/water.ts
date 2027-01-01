import { DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial } from 'three';
import type { Look } from './look';
import { RIVER } from './places';

/** How far below the street the river lies. */
export const WATERLINE = -1.5;

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

/** The East River: dark, green and never still. It really is flat; only the light on it moves. */
export function createWater(look: Look): Mesh {
  const material = new MeshStandardMaterial({ color: 0x16292b, roughness: 0.16, metalness: 0.05, envMap: look.light, envMapIntensity: 1.1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = look.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRiver; varying float vFar;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRiver = position.xz; vFar = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float uTime; varying vec2 vRiver; varying float vFar;
        ${NOISE}
        float swell(vec2 p) {
          float t = uTime;
          return noise(p * 0.11 + vec2(0.0, t * 0.16)) * 1.9 + noise(p * 0.34 + vec2(t * 0.22, t * 0.3)) * 0.75
            + noise(p * 1.1 - vec2(t * 0.5, -t * 0.4)) * 0.26 + noise(p * 2.9 + vec2(t * 0.7, t * 0.9)) * 0.08;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        float e = 0.12 + vFar * 0.004;
        float h = swell(vRiver);
        // Far off, waves are smaller than a pixel: let them go before they start to sparkle.
        float fade = 0.85 / (1.0 + vFar * 0.008);
        vec3 up = normalize(vec3((h - swell(vRiver + vec2(e, 0.0))) / e * fade, 1.0, (h - swell(vRiver + vec2(0.0, e))) / e * fade));
        normal = normalize((viewMatrix * vec4(up, 0.0)).xyz);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor += min(0.3, vFar * 0.0012);');
  };
  const river = new Mesh(new PlaneGeometry(RIVER.east - RIVER.west, 1800, 1, 30).rotateX(-Math.PI / 2).translate((RIVER.west + RIVER.east) / 2, 0, 0), material);
  river.position.y = WATERLINE;
  river.receiveShadow = true;
  return river;
}

const PUFFS = 7;

/** White steam curling up from stacks and manholes. */
export function createSteam(places: readonly { x: number; y: number; z: number }[], time: { value: number }): InstancedMesh {
  const plane = new PlaneGeometry(1, 1);
  const seeds = new Float32Array(places.length * PUFFS);
  const material = new ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute float seed; uniform float uTime; varying vec2 vUv; varying float vAge; varying float vSeed;
      void main() {
        vUv = uv; vSeed = seed;
        vAge = fract(uTime * 0.19 + seed);
        vec4 base = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        base.y += vAge * 4.6;
        base.x -= vAge * vAge * 2.4 + sin(seed * 40.0 + uTime * 0.7) * 0.25 * vAge;
        vec4 p = viewMatrix * base;
        p.xy += (uv - 0.5) * (0.7 + vAge * 3.0);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vAge; varying float vSeed;
      ${NOISE}
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float n = noise(vUv * 3.5 + vSeed * 31.0 + uTime * 0.4) * 0.6 + noise(vUv * 8.0 - uTime * 0.6 + vSeed * 9.0) * 0.4;
        float a = smoothstep(1.0, 0.15, d + (n - 0.5) * 0.9) * smoothstep(0.0, 0.12, vAge) * (1.0 - vAge) * 0.34;
        gl_FragColor = vec4(vec3(0.86, 0.88, 0.9), a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(plane, material, places.length * PUFFS);
  places.forEach(({ x, y, z }, i) => {
    for (let k = 0; k < PUFFS; k++) {
      mesh.setMatrixAt(i * PUFFS + k, new Matrix4().makeTranslation(x, y, z));
      seeds[i * PUFFS + k] = k / PUFFS + i * 0.37;
    }
  });
  plane.setAttribute('seed', new InstancedBufferAttribute(seeds, 1));
  mesh.frustumCulled = false;
  mesh.userData['casts'] = false;
  return mesh;
}
