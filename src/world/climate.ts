import { BackSide, BoxGeometry, Color, DataTexture, DoubleSide, Fog, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, RGBAFormat, RepeatWrapping, ShaderMaterial, SphereGeometry, Vector3, Vector4, type Camera, type Scene, type WebGLRenderer } from 'three';
import { settings, type Settings } from '../core/settings';
import { QUALITY } from '../core/device';
import { packed } from './cityShader';
import type { Random } from './random';
import type { Sunlight } from './sunlight';

export type Weather = Exclude<Settings['weather'], 'auto'>;
/** What each kind of weather is made of, from 0 to 1. */
interface Mix { clouds: number; rain: number; snow: number; fog: number; wind: number }
const KINDS: Record<Weather, Mix> = {
  clear: { clouds: 0.22, rain: 0, snow: 0, fog: 0, wind: 0.2 },
  cloudy: { clouds: 0.78, rain: 0, snow: 0, fog: 0.12, wind: 0.4 },
  rain: { clouds: 0.95, rain: 0.6, snow: 0, fog: 0.3, wind: 0.5 },
  storm: { clouds: 1, rain: 1, snow: 0, fog: 0.42, wind: 1 },
  fog: { clouds: 0.7, rain: 0, snow: 0, fog: 1, wind: 0.05 },
  snow: { clouds: 0.92, rain: 0, snow: 1, fog: 0.4, wind: 0.3 },
};
export const WEATHER_NAMES: Record<Weather, string> = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', fog: 'Fog', snow: 'Snow' };
/** What comes after what, and how likely. */
const NEXT: Record<Weather, [Weather, number][]> = {
  clear: [['cloudy', 0.7], ['clear', 0.15], ['fog', 0.15]],
  cloudy: [['clear', 0.4], ['rain', 0.38], ['snow', 0.12], ['storm', 0.1]],
  rain: [['storm', 0.3], ['cloudy', 0.5], ['fog', 0.2]],
  storm: [['rain', 0.6], ['cloudy', 0.4]],
  fog: [['clear', 0.6], ['cloudy', 0.4]],
  snow: [['cloudy', 0.7], ['clear', 0.3]],
};
const HOUR = 110; // seconds
const CHANGES = 26; // seconds for the weather to turn
const DROPS = QUALITY.drops;
const SPLASHES = 700;

const NOISE = /* glsl */ `
  uniform sampler2D uNoise;
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(uNoise, (i + f + 0.5) / 64.0).r; }
  float cloud(vec2 p) { return noise(p) * 0.52 + noise(p * 2.1 + 3.7) * 0.27 + noise(p * 4.3 + 9.1) * 0.14 + noise(p * 9.1 + 1.3) * 0.07; }`;

const smooth = (x: number, a: number, b: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The time of day and the weather: where the sun stands, what the sky looks like, and what falls out of it. */
export class Climate {
  readonly group = new Group();
  /** Hours since midnight. */
  hour = 16.6;
  weather: Weather = 'clear';
  readonly mix: Mix = { ...KINDS.clear };
  /** How wet the road is, and how much snow lies. Both take their time. */
  wet = 0;
  snow = 0;
  /** 0 by day, 1 at night. */
  night = 0;
  /** How much lightning there is in the sky right now, and seconds until its thunder is heard. */
  flash = 0;
  private thunderIn: number[] = [];
  /** How loud each clap of thunder is that is heard in this frame. */
  readonly thunder: number[] = [];
  private left = 300;
  private nextBolt = 6;
  private sky: Mesh<SphereGeometry, ShaderMaterial>;
  private rain: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private splashes: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private toward = new Vector3();
  private drawn = new Vector3();
  private fog: Fog;
  private c = new Color();
  private d = new Color();
  private sinceShadow = 9;

  /** roofs: places it doesn't rain in, as [x, z, half width, half depth]. */
  constructor(private scene: Scene, private renderer: WebGLRenderer, private sun: Sunlight, private rnd: Random, roofs: readonly [number, number, number, number][]) {
    scene.background = null;
    this.fog = scene.fog as Fog;
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) pixels.fill(rnd.int(0, 255), i * 4, i * 4 + 4);
    const noise = new DataTexture(pixels, 64, 64, RGBAFormat);
    noise.wrapS = noise.wrapT = RepeatWrapping;
    noise.magFilter = noise.minFilter = LinearFilter;
    noise.needsUpdate = true;

    this.sky = new Mesh(new SphereGeometry(1500, 32, 20), new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        uNoise: { value: noise }, uSun: { value: new Vector3(0, 1, 0) }, uTime: { value: 0 }, uTop: { value: new Color() }, uLow: { value: new Color() }, uGlow: { value: new Color() },
        uClouds: { value: 0 }, uCloudLit: { value: new Color() }, uCloudDark: { value: new Color() }, uNight: { value: 0 }, uFlash: { value: 0 }, uHaze: { value: 0 },
      },
      vertexShader: 'varying vec3 vWay; void main() { vWay = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        varying vec3 vWay; uniform vec3 uSun, uTop, uLow, uGlow, uCloudLit, uCloudDark; uniform float uTime, uClouds, uNight, uFlash, uHaze;
        ${NOISE}
        void main() {
          vec3 way = normalize(vWay);
          float up = max(0.0, way.y);
          float toSun = max(0.0, dot(way, uSun));
          vec3 color = mix(uLow, uTop, pow(smoothstep(0.0, 0.62, up), 0.62));
          color += uGlow * (pow(toSun, 5.0) * 0.55 + pow(toSun, 42.0) * 0.8) * (1.0 - up * 0.6);
          // Stars, where no cloud is in the way.
          vec2 grid = vec2(atan(way.z, way.x) * 95.0, way.y * 150.0);
          vec2 cell = floor(grid);
          float n = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          float star = step(0.985, n) * smoothstep(0.32, 0.0, length(fract(grid) - 0.5)) * (0.5 + 0.5 * sin(uTime * 2.0 + n * 900.0));
          color += star * uNight * smoothstep(0.03, 0.3, up) * 0.9;
          // By night the light comes from the moon.
          float disc = mix(smoothstep(0.99955, 0.9997, toSun) * 26.0, smoothstep(0.99915, 0.99928, toSun) * (1.25 - 0.5 * noise(way.xy * 90.0)), uNight);
          color += disc * mix(uGlow + vec3(0.4), vec3(0.85, 0.9, 1.0), uNight);
          float seen = smoothstep(0.015, 0.16, up);
          if (seen > 0.0) {
            vec2 at = way.xz / (up + 0.13);
            vec2 drift = vec2(uTime * 0.006, uTime * 0.0023);
            float d = cloud(at * 1.15 + drift);
            float cover = smoothstep(0.74 - uClouds * 0.56, 0.98 - uClouds * 0.56, d + 0.06);
            float lit = clamp(0.62 + (d - cloud((at + uSun.xz * 0.16) * 1.15 + drift)) * 3.2, 0.0, 1.0);
            vec3 c = mix(uCloudDark, uCloudLit, lit) + uGlow * pow(toSun, 9.0) * 0.5 * (1.0 - cover * 0.6);
            c += vec3(0.75, 0.8, 1.0) * uFlash * (0.35 + 1.5 * pow(d, 3.0));
            color = mix(color, c, cover * seen * (0.9 + 0.1 * uClouds));
          }
          color = mix(color, uLow, max(uHaze * (1.0 - up * 0.55), smoothstep(0.06, 0.0, way.y) * 0.9));
          color += vec3(0.4, 0.45, 0.6) * uFlash * 0.35;
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.renderOrder = -1000;
    this.sky.frustumCulled = false;

    const seeds = (count: number) => {
      const s = new Float32Array(count * 4);
      for (let i = 0; i < s.length; i++) s[i] = rnd.range(0, 1);
      return new InstancedBufferAttribute(s, 4);
    };
    const quad = (count: number, flat: boolean) => {
      const g = new InstancedBufferGeometry();
      const box = new BoxGeometry(1, 1, 1);
      // The front of a box, or its top, is a square as good as any.
      g.setAttribute('position', box.getAttribute('position'));
      g.setAttribute('uv', box.getAttribute('uv'));
      g.setIndex([...(box.getIndex()!.array as unknown as number[])].slice(flat ? 12 : 24, flat ? 18 : 30));
      g.setAttribute('seed', seeds(count));
      g.instanceCount = count;
      return g;
    };
    const boxes = Array.from({ length: 8 }, (_, i) => { const r = roofs[i]; return r ? [...r] : [9999, 9999, 0, 0]; }).flat();
    const shelter = /* glsl */ `
      uniform vec4 uRoofs[8];
      bool dry(vec3 p) { for (int i = 0; i < 8; i++) { vec4 r = uRoofs[i]; if (abs(p.x - r.x) < r.z && abs(p.z - r.y) < r.w && p.y < 5.0) return true; } return false; }`;
    const roofsValue = { value: Array.from({ length: 8 }, (_, i) => boxes.slice(i * 4, i * 4 + 4)).map(([x, y, z, w]) => new Vector4(x, y, z, w)) };
    this.rain = new Mesh(quad(DROPS, false), new ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: DoubleSide,
      uniforms: { uTime: { value: 0 }, uEye: { value: new Vector3() }, uAmount: { value: 0 }, uSnow: { value: 0 }, uWind: { value: 0 }, uLight: { value: 1 }, uRoofs: roofsValue },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime, uAmount, uSnow, uWind; uniform vec3 uEye; varying vec2 vUv; varying float vFade;
        ${shelter}
        void main() {
          vUv = uv;
          const vec3 room = vec3(34.0, 17.0, 34.0);
          float speed = mix(17.0 + seed.w * 5.0, 1.3 + seed.w * 0.7, uSnow);
          vec3 p = seed.xyz * room;
          p.y -= uTime * speed;
          p.x += uTime * uWind * mix(3.4, 1.4, uSnow) + uSnow * sin(uTime * 0.9 + seed.w * 40.0) * 0.5;
          p.z += uSnow * cos(uTime * 0.7 + seed.w * 60.0) * 0.5;
          p = mod(p - uEye, room) - room * 0.5 + uEye;
          vec3 fall = normalize(vec3(uWind * 3.4, -speed, 0.0));
          vec4 eye = viewMatrix * vec4(p, 1.0);
          vec3 along = (viewMatrix * vec4(fall, 0.0)).xyz;
          vec2 dir = normalize(along.xy + vec2(0.0001, 0.0));
          float near = smoothstep(0.9, 2.6, -eye.z);
          if (uSnow > 0.5) eye.xy += position.xy * (0.022 + seed.w * 0.03);
          else eye.xyz += vec3(vec2(-dir.y, dir.x) * position.x * 0.017, 0.0) + along * position.y * (0.34 + seed.w * 0.3);
          gl_Position = projectionMatrix * eye;
          vFade = near * smoothstep(17.0, 9.0, length(p.xz - uEye.xz));
          if (seed.w > uAmount || p.y < 0.0 || dry(p)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uSnow, uLight; varying vec2 vUv; varying float vFade;
        void main() {
          float a = uSnow > 0.5 ? smoothstep(0.5, 0.15, length(vUv - 0.5)) * 0.92 : smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.5, vUv.y) * 0.5;
          gl_FragColor = vec4(mix(vec3(0.72, 0.8, 0.9), vec3(0.95), uSnow) * uLight, a * vFade);
        }`,
    }));
    this.splashes = new Mesh(quad(SPLASHES, true), new ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: DoubleSide,
      uniforms: { uTime: { value: 0 }, uEye: { value: new Vector3() }, uAmount: { value: 0 }, uLight: { value: 1 }, uRoofs: roofsValue },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime, uAmount; uniform vec3 uEye; varying vec2 vUv; varying float vAge;
        ${shelter}
        void main() {
          vUv = position.xz * 2.0;
          float t = uTime * 2.6 + seed.w * 17.0;
          vAge = fract(t);
          vec2 r = fract(sin(vec2(floor(t) + seed.x * 91.7, floor(t) * 1.7 + seed.y * 47.3)) * 43758.5453);
          vec2 at = mod((r + seed.xy) * 26.0 - uEye.xz, 26.0) - 13.0 + uEye.xz;
          // Sidewalks lie higher than the road; this is the street plan in two lines.
          vec2 block = abs(mod(at + vec2(78.0, 33.0), vec2(156.0, 66.0)) - vec2(78.0, 33.0));
          float y = at.x < 226.0 && block.x < 70.0 && block.y < 28.0 ? 0.185 : at.x > 261.0 && at.x < 268.0 ? 0.185 : 0.03;
          vec3 p = vec3(at.x, y, at.y);
          p.xz += position.xz * (0.05 + vAge * 0.17);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          if (seed.z > uAmount || (at.x > 267.5 && at.x < 430.0 && abs(at.y - 99.0) > 8.0) || dry(p)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight; varying vec2 vUv; varying float vAge;
        void main() { float r = length(vUv); gl_FragColor = vec4(vec3(0.8, 0.88, 0.96) * uLight, smoothstep(0.25, 0.0, abs(r - 0.72)) * (1.0 - vAge) * 0.42); }`,
    }));
    for (const m of [this.rain, this.splashes]) {
      m.frustumCulled = false;
      m.renderOrder = 8;
    }
    this.group.add(this.sky, this.rain, this.splashes);
    this.group.traverse((o) => { o.userData['casts'] = false; });
  }

  get clock(): string {
    const minutes = Math.floor(this.hour * 60);
    const h = Math.floor(minutes / 60) % 24;
    return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }

  /** How well tires hold on, compared with a dry road. */
  get grip(): number {
    return 1 - 0.24 * this.wet - 0.38 * this.snow;
  }

  /** Jumps to another time, as after a night's sleep. */
  skipTo(hour: number): void {
    this.hour = hour;
    this.left = 0;
    this.sinceShadow = 99;
  }

  private turn(dt: number): void {
    if (settings.weather !== 'auto') this.weather = settings.weather;
    else if ((this.left -= dt) <= 0) {
      let pick = this.rnd.range(0, 1);
      for (const [to, share] of NEXT[this.weather]) {
        this.weather = to;
        if ((pick -= share) <= 0) break;
      }
      this.left = this.rnd.range(170, 380) * (this.weather === 'clear' ? 1.5 : 1);
    }
    const aim = KINDS[this.weather];
    const step = dt / CHANGES;
    for (const k of Object.keys(aim) as (keyof Mix)[]) this.mix[k] += Math.max(-step, Math.min(step, aim[k] - this.mix[k]));
    // It never rains snow.
    if (aim.snow > 0) this.mix.rain = Math.max(0, this.mix.rain - step * 2);
    this.wet = Math.min(1, Math.max(0, this.wet + (this.mix.rain > 0.1 ? dt / 24 : -dt / 95)));
    this.snow = Math.min(1, Math.max(0, this.snow + (this.mix.snow > 0.3 ? dt / 50 : -dt / 60)));
  }

  /** eye is the camera. dt is game time. */
  update(camera: Camera, dt: number): void {
    this.hour = (this.hour + dt / HOUR) % 24;
    this.turn(dt);
    const { mix, hour, sky } = this;
    // Up at six in the east, over the south at noon, down in the west at eight in the evening.
    const day = hour > 6 && hour < 20;
    const a = day ? ((hour - 6) / 14) * Math.PI : ((((hour + 4) % 24) / 10) * Math.PI) % Math.PI;
    this.toward.set(Math.cos(a), Math.sin(a) * (day ? 0.95 : 1.1), 0.34 + Math.sin(a) * 0.3).normalize();
    const high = this.toward.y;
    this.night = day ? 1 - smooth(high, 0.02, 0.24) : 1;
    const { night } = this;
    const dusk = day ? 1 - smooth(high, 0.1, 0.52) : 0;
    const thick = smooth(mix.clouds, 0.5, 1);

    this.flash *= Math.exp(-9 * dt);
    this.thunder.length = 0;
    if (mix.rain > 0.8 && (this.nextBolt -= dt) <= 0) {
      this.nextBolt = this.rnd.range(4, 15);
      const far = this.rnd.range(0.3, 4);
      if (!settings.gentle) this.flash = 1.1 - far * 0.18;
      this.thunderIn.push(far);
    }
    this.thunderIn = this.thunderIn.map((t) => t - dt).filter((t) => {
      if (t <= 0) this.thunder.push(1);
      return t > 0;
    });

    // Light from the sun, or a little from the moon.
    const light = this.sun.city;
    const strength = day ? 5.8 * smooth(high, 0.0, 0.2) * (1 - thick * 0.88) : 0.5 * smooth(high, 0, 0.3) * (1 - thick * 0.8);
    light.intensity = strength + this.flash * 2.4;
    light.color.set(day ? 0xfff0dc : 0x9db8ff).lerp(this.c.set(0xff8f45), dusk * 0.85);
    const dim = 1 - thick * 0.42 * (1 - night * 0.8);
    this.scene.environmentIntensity = 1.9 * dim + this.flash;
    this.renderer.toneMappingExposure = 0.72 + night * 0.5 + thick * (1 - night) * 0.12;

    const u = sky.material.uniforms;
    const grey = this.d.set(0x77818d).multiplyScalar(1 - night * 0.93);
    (u['uTop']!.value as Color).set(0x1a4f9e).multiplyScalar(1.15).lerp(this.c.set(0x2b2c6b), dusk * 0.75).lerp(this.c.set(0x03050f), night).lerp(grey, thick * 0.85);
    (u['uLow']!.value as Color).set(0xa9c8e6).multiplyScalar(1.1).lerp(this.c.set(0xff9a62), dusk * 0.85).lerp(this.c.set(0x1a1c33), night * 0.96).lerp(this.c.copy(grey).multiplyScalar(1.35), thick * 0.85);
    (u['uGlow']!.value as Color).set(0xffd9a0).lerp(this.c.set(0xff6a3c), dusk).multiplyScalar((1 - thick) * (day ? smooth(high, -0.05, 0.1) : 0) * 1.4);
    (u['uCloudLit']!.value as Color).set(0xffffff).multiplyScalar(1.25).lerp(this.c.set(0xffb08a), dusk * 0.8).lerp(this.c.set(0x23263a), night * 0.96).lerp(this.c.copy(grey).multiplyScalar(1.5), thick * 0.8);
    (u['uCloudDark']!.value as Color).set(0x8fa3ba).lerp(this.c.set(0x7c4a72), dusk * 0.75).lerp(this.c.set(0x0a0c17), night * 0.97).lerp(this.c.copy(grey).multiplyScalar(0.62), thick * 0.85);
    (u['uSun']!.value as Vector3).copy(this.toward);
    u['uTime']!.value += dt;
    u['uClouds']!.value = mix.clouds;
    u['uNight']!.value = night;
    u['uFlash']!.value = this.flash;
    u['uHaze']!.value = mix.fog * 0.85;
    this.fog.color.copy(u['uLow']!.value as Color).lerp(u['uTop']!.value as Color, 0.12 + night * 0.1).multiplyScalar(1 + this.flash * 0.4);
    // The fog is added after tone mapping, where colors are as the eye sees them.
    this.fog.color.multiplyScalar(this.renderer.toneMappingExposure * 0.95);
    const near = 130 - 118 * mix.fog;
    const far = 1500 - 1330 * mix.fog ** 0.6;
    [this.fog.near, this.fog.far] = packed(near, far, night, this.wet, this.snow);

    this.sinceShadow += dt;
    if (this.sinceShadow > 1.5 && this.toward.angleTo(this.drawn) > 0.006) {
      this.sinceShadow = 0;
      this.drawn.copy(this.toward);
      // Too low a sun would throw shadows across the whole map.
      this.sun.stand(this.toward.clone().setY(Math.max(0.2, this.toward.y)).normalize());
    }

    const bright = 0.34 + 0.66 * (1 - night) + this.flash;
    for (const m of [this.rain, this.splashes]) {
      const q = m.material.uniforms;
      q['uTime']!.value = (q['uTime']!.value as number) + dt;
      (q['uEye']!.value as Vector3).copy(camera.position);
      q['uLight']!.value = bright;
    }
    const falls = Math.max(mix.rain, mix.snow);
    this.rain.visible = falls > 0.02;
    this.rain.material.uniforms['uAmount']!.value = falls;
    this.rain.material.uniforms['uSnow']!.value = mix.snow > mix.rain ? 1 : 0;
    this.rain.material.uniforms['uWind']!.value = mix.wind;
    this.splashes.visible = mix.rain > 0.05;
    this.splashes.material.uniforms['uAmount']!.value = mix.rain;
  }
}
