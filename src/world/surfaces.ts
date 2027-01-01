import { CITY } from './cityShader';
import { MeshStandardMaterial, type Texture, type WebGLProgramParametersWithUniforms } from 'three';

type Shader = WebGLProgramParametersWithUniforms;

/** Position and facing of a point in the world, for instanced and ordinary meshes alike. */
const WORLD = /* glsl */ `
  vec4 atWorld = vec4(position, 1.0);
  vec3 facing = normal;
  #ifdef USE_INSTANCING
    atWorld = instanceMatrix * atWorld;
    facing = mat3(instanceMatrix) * facing;
  #endif
  atWorld = modelMatrix * atWorld;
  facing = abs(normalize(mat3(modelMatrix) * facing));
`;

/** Lights in the windows after dark, one window at a time. vMapUv counts tiles, each four windows wide. */
const windows = (rows: string, x: string, y: string, share: string) => /* glsl */ `
  vec2 at = vec2(vMapUv.x * 4.0, vMapUv.y * ${rows});
  vec2 w = fract(at);
  float n = cityDice(floor(at) + 17.3);
  float glass = step(abs(w.x - 0.5), ${x}) * step(${y}, w.y) * step(w.y, 0.8);
  vec3 tone = mix(vec3(1.0, 0.66, 0.32), vec3(0.72, 0.85, 1.0), step(0.82, fract(n * 7.7)));
  totalEmissiveRadiance += tone * glass * step(n, ${share} * dark) * (0.25 + 0.6 * fract(n * 31.7)) * dark;`;
const LIT = {
  facade: windows('1.0', '0.17', '0.26', '0.44'),
  stone: windows('4.0', '0.24', '0.16', '0.4'),
  glass: windows('4.0', '0.42', '0.16', '0.5'),
  shops: 'float low = step(fract(vMapUv.y), 0.72); float n = cityDice(floor(vMapUv * vec2(2.0, 1.0)) + 3.1); totalEmissiveRadiance += (diffuseColor.rgb * 1.3 + 0.03) * vec3(1.0, 0.78, 0.5) * low * step(n, 0.72) * dark;',
} as const;

/**
 * Lays a texture over the world itself, so many metres to a tile, whatever shape it is on. Bricks keep
 * their size on every building and their courses line up from one wall panel to the next.
 * from is the height at which the first row of tiles starts.
 */
export function mapToWorld(material: MeshStandardMaterial, across: number, up = across, from = 0, vary = 0, night: keyof typeof LIT | null = null): MeshStandardMaterial {
  material.onBeforeCompile = (shader: Shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', /* glsl */ `
      #include <uv_vertex>
      ${WORLD}
      vec2 tile = facing.y > 0.7 ? atWorld.xz : vec2(facing.x > facing.z ? atWorld.z : atWorld.x, atWorld.y - ${from.toFixed(3)});
      tile /= vec2(${across.toFixed(3)}, facing.y > 0.7 ? ${across.toFixed(3)} : ${up.toFixed(3)});
      #ifdef USE_MAP
        vMapUv = tile;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv = tile;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv = tile;
      #endif
      #ifdef USE_AOMAP
        vAoMapUv = tile;
      #endif
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${CITY}`);
    if (night) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n{ float dark = cityNight(); if (dark > 0.0) { ${LIT[night]} } }`);
    // Roads and sidewalks: rain darkens them and stands in the hollows.
    if (vary) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      float wet = cityWet();
      if (wet > 0.0) {
        vec2 spot = vMapUv * ${across.toFixed(2)};
        float deep = smoothstep(0.47, 0.56, cityNoise(spot * 0.21) * 0.62 + cityNoise(spot * 0.83) * 0.38 + wet * 0.16 - 0.08) * smoothstep(0.25, 0.8, wet);
        diffuseColor.rgb *= mix(1.0, mix(0.58, 0.22, deep), wet);
        roughnessFactor = mix(roughnessFactor, mix(0.36, 0.035, deep), wet);
        normal = normalize(mix(normal, normalize(vNormal), deep * 0.96));
      }`);
    // The same picture again, much larger and fainter, hides that it repeats.
    if (vary) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      #include <map_fragment>
      float blotch = texture2D(map, vMapUv * 0.083).g + texture2D(map, vMapUv.yx * 0.031 + 0.37).g;
      diffuseColor.rgb *= 1.0 + (blotch - 2.0 * texture2D(map, vMapUv, 12.0).g) * ${vary.toFixed(2)};
    `);
  };
  material.customProgramCacheKey = () => `world ${across} ${up} ${from} ${vary} ${night}`;
  return material;
}

/**
 * Glass with a room behind it. The room is worked out for each pixel from where the eye looks in, so it
 * has depth without being modelled. Every window gets a room of its own: some lit, some with a blind down.
 * Shops are deeper, always lit, and have shelves.
 */
export function windowGlass(env: Texture, shop: boolean): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: 0x05070a, roughness: shop ? 0.04 : 0.09, metalness: 0, envMap: env, envMapIntensity: shop ? 0.8 : 1.15 });
  material.onBeforeCompile = (shader: Shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;\nvarying vec3 vGaze;\nvarying vec3 vRoom;')
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        mat4 place = modelMatrix;
        #ifdef USE_INSTANCING
          place = place * instanceMatrix;
        #endif
        vSpot = position;
        vGaze = position - (inverse(place) * vec4(cameraPosition, 1.0)).xyz;
        vRoom = floor(place[3].xyz * 1.7 + 0.5);
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        varying vec3 vSpot;
        varying vec3 vGaze;
        varying vec3 vRoom;
        ${CITY}
        float dice(float n) { return fract(sin(dot(vRoom, vec3(12.99, 78.23, 37.72)) + n * 17.13) * 43758.54); }
        vec3 indoors() {
          const vec3 low = vec3(-1.5, 0.0, ${shop ? '-6.0' : '-3.6'});
          const vec3 high = vec3(1.5, ${shop ? '3.2' : '3.0'}, 0.2);
          vec3 ray = normalize(vGaze);
          vec3 t = (mix(low, high, step(0.0, ray)) - vSpot) / ray;
          float d = min(t.x, min(t.y, t.z));
          vec3 hit = vSpot + ray * d;
          float far = clamp(-hit.z / ${shop ? '6.0' : '3.6'}, 0.0, 1.0);
          ${shop ? /* glsl */ `
          vec3 wall = mix(vec3(0.72, 0.62, 0.48), vec3(0.45, 0.55, 0.58), dice(1.0));
          if (d == t.y) wall = ray.y > 0.0 ? vec3(0.95, 0.9, 0.78) * (1.0 + 1.6 * step(abs(fract(hit.z * 0.5) - 0.5), 0.12) * step(abs(hit.x), 0.9)) : vec3(0.3, 0.24, 0.19);
          else {
            // Shelves of goods along the walls.
            vec2 at = vec2(d == t.x ? hit.z : hit.x, hit.y);
            float row = floor(at.y / 0.42);
            vec2 cell = vec2(floor(at.x / 0.16 + row * 3.0), row);
            float n = fract(sin(dot(cell, vec2(41.3, 289.1)) + dice(2.0) * 9.0) * 4375.85);
            float m = fract(n * 7.31);
            vec3 goods = mix(vec3(0.16 + 0.55 * m), vec3(0.62, 0.2, 0.14), step(0.72, n));
            goods = mix(goods, vec3(0.75, 0.6, 0.34), step(0.45, n) * step(n, 0.6));
            goods = mix(goods, vec3(0.16, 0.26, 0.36), step(0.6, n) * step(n, 0.72));
            float tall = fract(at.y / 0.42);
            if (at.y < 2.4 && at.y > 0.2) wall = tall < 0.08 ? vec3(0.5, 0.42, 0.33) : tall < 0.55 + n * 0.35 ? goods * vec3(0.95, 0.85, 0.72) : wall * 0.35;
          }
          return wall * vec3(1.0, 0.86, 0.66) * mix(0.55, 0.3, far) * (0.6 + 0.6 * dice(3.0));` : /* glsl */ `
          float lit = step(0.72 - 0.22 * cityNight(), dice(1.0));
          vec3 wall = mix(vec3(0.5, 0.42, 0.33), vec3(0.42, 0.47, 0.5), dice(2.0));
          if (d == t.y) wall *= ray.y > 0.0 ? 1.25 : 0.4;
          if (d == t.z && abs(hit.x - (dice(5.0) - 0.5)) < 0.45 && hit.y < 2.1) wall *= 0.45; // a doorway
          vec3 room = wall * mix(vec3(0.05, 0.055, 0.065), vec3(1.0, 0.72, 0.42) * 0.75, lit) * mix(1.0, 0.45, far);
          // Blinds and curtains hang just inside the glass.
          float drop = 2.15 - dice(4.0) * 1.7;
          if (dice(6.0) > 0.35 && vSpot.y > drop) room = mix(vec3(0.62, 0.58, 0.5), vec3(0.5, 0.46, 0.42), dice(7.0)) * mix(0.16, 0.5, lit) * (0.86 + 0.14 * step(0.5, fract(vSpot.y * 14.0)));
          return room;`}
        }
      `)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += indoors();');
  };
  material.customProgramCacheKey = () => `glass ${shop}`;
  return material;
}

/** Leaves flutter a little. time is shared by every tree. */
export function sway(material: MeshStandardMaterial, time: { value: number }): MeshStandardMaterial {
  material.onBeforeCompile = (shader: Shader) => {
    shader.uniforms['uTime'] = time;
    // Further off the picture blends leaves with the nothing around them; dividing that out keeps them green.
    // Leaves let light through, so both faces are lit as if they faced out of the crown.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec4 leaf = texture2D(map, vMapUv);
        diffuseColor *= vec4(leaf.rgb / max(leaf.a, 0.25), leaf.a);
      `)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(vNormal);');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        float gust = sin(uTime * 1.3 + instanceMatrix[3].x * 0.3) * 0.5 + 0.7;
        transformed += vec3(sin(uTime * 2.7 + position.y * 3.1 + position.x * 2.0), 0.0, cos(uTime * 2.3 + position.x * 2.7 + position.z * 1.7)) * 0.035 * gust * smoothstep(1.5, 4.0, position.y);
      `);
  };
  material.customProgramCacheKey = () => 'sway';
  return material;
}
