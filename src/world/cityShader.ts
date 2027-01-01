import { ShaderChunk } from 'three';

/*
 * Night, rain and snow have to reach every material in the city, and there are about a hundred. All of them already
 * know the fog, so its two distances carry the rest along in their fractions: night behind the point of the far one;
 * behind that of the near one how wet it is, up to a half, or how much snow lies, from there on.
 */
export const CITY = /* glsl */ `
#ifndef CITY
#define CITY
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  uniform float fogNear;
  uniform float fogFar;
  float cityNight() { return min(1.0, fract(fogFar) * 1.02041); }
  float cityWet() { float f = fract(fogNear); return f < 0.5 ? f * 2.04082 : 0.0; }
  float citySnow() { float f = fract(fogNear); return f < 0.5 ? 0.0 : min(1.0, (f - 0.5) * 2.04082); }
#else
  float cityNight() { return 0.0; }
  float cityWet() { return 0.0; }
  float citySnow() { return 0.0; }
#endif
float cityDice(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cityNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cityDice(i), cityDice(i + vec2(1, 0)), f.x), mix(cityDice(i + vec2(0, 1)), cityDice(i + vec2(1, 1)), f.x), f.y);
}
#endif
`;
/** Packs all of it into the fog. */
export const packed = (near: number, far: number, night: number, wet: number, snow: number): [number, number] => [
  Math.round(near) + (snow > 0.01 ? 0.5 + Math.min(1, snow) * 0.49 : Math.min(1, wet) * 0.49), Math.round(far) + Math.min(1, night) * 0.98,
];

const swap = (chunk: keyof typeof ShaderChunk, from: string, to: string): void => {
  if (!ShaderChunk[chunk].includes(from)) throw new Error(`three.js changed its ${chunk}`);
  (ShaderChunk as Record<string, string>)[chunk] = ShaderChunk[chunk].replaceAll(from, to);
};

/** Changes three's own shaders. Has to run before the first material is compiled. */
export function teachMaterials(): void {
  (ShaderChunk as Record<string, string>)['fog_pars_fragment'] = CITY;
  // The sky the city reflects goes dark and blue at night.
  swap('envmap_physical_pars_fragment', 'envMapColor.rgb * envMapIntensity', 'envMapColor.rgb * envMapIntensity * mix(vec3(1.0), vec3(0.06, 0.078, 0.135), cityNight())');
  // People stand out from the dark a little more than walls do, as they would on film.
  swap('envmap_physical_pars_fragment', 'vec3(0.06, 0.078, 0.135)', 'CITY_DARK');
  (ShaderChunk as Record<string, string>)['envmap_physical_pars_fragment'] = '#ifdef PERSON\n#define CITY_DARK vec3(0.2, 0.215, 0.29)\n#else\n#define CITY_DARK vec3(0.06, 0.078, 0.135)\n#endif\n' + CITY + ShaderChunk.envmap_physical_pars_fragment;
  // Snow lies on whatever faces up, thinner where it is steep.
  (ShaderChunk as Record<string, string>)['normal_fragment_maps'] = `${ShaderChunk.normal_fragment_maps}
#if defined( STANDARD ) && ! defined( NO_SNOW )
  {
    float lies = citySnow();
    if (lies > 0.0) {
      vec3 up = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      float cover = smoothstep(0.35, 0.75, up.y + (lies - 1.0) * 0.5) * lies;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.64, 0.71), cover);
      roughnessFactor = mix(roughnessFactor, 0.8, cover);
    }
  }
#endif`;
  // The look of it all: warm lights, cool shadows, a little more color than there is.
  swap('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
    color = ACESFilmicToneMapping(color);
    float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(l), color, 1.14);
    color += mix(vec3(-0.006, 0.004, 0.016), vec3(0.018, 0.004, -0.014), smoothstep(0.08, 0.62, l)) * smoothstep(0.0, 0.05, l);
    return clamp(color, 0.0, 1.0);
  }`);
}
