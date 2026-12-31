import {
  CanvasTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, LinearSRGBColorSpace, Matrix4, MeshStandardMaterial, PlaneGeometry,
  Quaternion, Vector3,
} from 'three';
import { Random } from '../world/random';

/** Marks kept in the world. The oldest is taken when a new one needs room. */
export const SPLATS = 260;
const TILE = 256;
const [COLUMNS, ROWS] = [4, 2];
const POOL = [0, 1];
const SPATTER = [2, 3];
const DRIP = [4];
const STREAK = [5];
const RUNS = [6, 7]; // on walls, where it runs down
const DRIES = 70; // seconds until a mark is brown and dull
const SPREADS = 9; // seconds a pool takes to reach its full size

/**
 * How thick the blood is, drawn from round drops that melt together. Eight pictures side by side: two pools,
 * two spatters, one drip, one streak, two for walls.
 */
function thickness(): CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [TILE * COLUMNS, TILE * ROWS];
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(canvas.width, canvas.height);
  const rnd = new Random(77);
  type Drop = [x: number, y: number, r: number, stretch: number, angle: number];
  const turn = () => rnd.next() * Math.PI * 2;
  const pictures: Drop[][] = [];
  for (const _ of POOL) {
    const drops: Drop[] = [[0, 0, 0.42, 1, 0]];
    for (let i = 0; i < 15; i++) {
      const a = turn();
      const d = rnd.range(0.2, 0.52);
      drops.push([Math.cos(a) * d, Math.sin(a) * d, rnd.range(0.1, 0.25), rnd.range(1, 1.6), a]);
    }
    pictures.push(drops);
  }
  for (const _ of SPATTER) {
    const drops: Drop[] = [[0, 0, 0.13, 1.2, 0]];
    // Thrown outward: the further out, the smaller and the longer.
    for (let i = 0; i < 74; i++) {
      const a = turn();
      const d = rnd.next() ** 0.7 * 0.9;
      drops.push([Math.cos(a) * d, Math.sin(a) * d, rnd.range(0.012, 0.075) * (1.15 - d), 1 + d * rnd.range(0.6, 3), a]);
    }
    pictures.push(drops);
  }
  pictures.push([[0, 0, 0.5, 1.12, 0.4], [0.62, 0.3, 0.1, 1, 0], [-0.4, 0.66, 0.08, 1, 0], [0.2, -0.72, 0.07, 1.4, -1.3]]);
  const smear: Drop[] = [];
  for (let i = 0; i < 46; i++) smear.push([rnd.range(-0.32, 0.32) * (1 - i / 70), -0.88 + (i / 46) * 1.7, rnd.range(0.03, 0.12) * (1.1 - i / 52), rnd.range(2, 6), Math.PI / 2]);
  pictures.push(smear);
  for (const _ of RUNS) {
    const drops: Drop[] = [[0, 0.35, 0.16, 1, 0]];
    for (let i = 0; i < 52; i++) {
      const a = turn();
      const d = rnd.next() ** 0.8 * 0.55;
      const [x, y, r] = [Math.cos(a) * d, 0.35 + Math.sin(a) * d, rnd.range(0.012, 0.06)];
      drops.push([x, y, r, 1 + d * 2, a]);
      // The big ones run.
      if (r > 0.042) for (let k = 1; k < rnd.int(5, 17); k++) drops.push([x + Math.sin(k * 0.6 + a) * 0.008, y - k * 0.055, r * (0.62 - k * 0.012), 1.6, Math.PI / 2]);
    }
    pictures.push(drops);
  }
  pictures.forEach((drops, tile) => {
    const field = new Float32Array(TILE * TILE);
    for (const [x, y, r, stretch, angle] of drops) {
      const [cx, cy, cr] = [((x + 1) / 2) * TILE, ((1 - y) / 2) * TILE, (r / 2) * TILE];
      const reach = Math.ceil(cr * stretch * 1.9);
      const [c, s] = [Math.cos(angle), -Math.sin(angle)];
      for (let py = Math.max(2, Math.floor(cy - reach)); py < Math.min(TILE - 2, cy + reach); py++) {
        for (let px = Math.max(2, Math.floor(cx - reach)); px < Math.min(TILE - 2, cx + reach); px++) {
          const [dx, dy] = [px - cx, py - cy];
          const u = (dx * c + dy * s) / (cr * stretch);
          const v = (-dx * s + dy * c) / cr;
          const d = u * u + v * v;
          if (d < 3.4) field[py * TILE + px]! += (1 - d / 3.4) ** 2 * 1.35;
        }
      }
    }
    const [ox, oy] = [(tile % COLUMNS) * TILE, Math.floor(tile / COLUMNS) * TILE];
    for (let i = 0; i < field.length; i++) {
      const to = ((oy + Math.floor(i / TILE)) * canvas.width + ox + (i % TILE)) * 4;
      const f = field[i]!;
      const there = Math.max(0, Math.min(1, (f - 0.42) / 0.16));
      const deep = Math.max(0, Math.min(1, (f - 0.42) / 1.5));
      image.data[to] = image.data[to + 1] = image.data[to + 2] = 255 * Math.sqrt(deep);
      image.data[to + 3] = 255 * there;
    }
  });
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = LinearSRGBColorSpace;
  texture.anisotropy = 4;
  texture.premultiplyAlpha = false;
  return texture;
}

const UP = new Vector3(0, 1, 0);
const OUT = new Vector3(0, 0, 1);

/** Blood on the ground and on walls. It is wet at first, spreads, dries and turns brown. One draw call for all of it. */
export class Blood {
  readonly mesh: InstancedMesh;
  private next = 0;
  private rnd = new Random(2025);
  private time = { value: 0 };
  private matrix = new Matrix4();
  private turn = new Quaternion();
  private spin = new Quaternion();
  private at = new Vector3();
  private scale = new Vector3();
  /** Picture, moment it landed, seconds it spreads. */
  private info: InstancedBufferAttribute;

  constructor() {
    const map = thickness();
    const material = new MeshStandardMaterial({
      map, color: 0xffffff, metalness: 0, envMapIntensity: 0.35, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms['uTime'] = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aInfo;\nuniform float uTime;\nvarying float vAge;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv = (uv + vec2(mod(aInfo.x, ${COLUMNS}.0), ${ROWS - 1}.0 - floor(aInfo.x / ${COLUMNS}.0))) / vec2(${COLUMNS}.0, ${ROWS}.0);
          vAge = uTime - aInfo.y;`)
        .replace('#include <begin_vertex>', `vec3 transformed = position;
          if (aInfo.z > 0.0) transformed *= 0.16 + 0.84 * (1.0 - pow(1.0 - clamp(vAge / aInfo.z, 0.0, 1.0), 2.5));`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAge;\nfloat bloodDry;\nfloat bloodDeep;')
        .replace('#include <map_fragment>', `
          vec4 blood = texture2D(map, vMapUv);
          bloodDeep = blood.r;
          // Thin edges dry first.
          bloodDry = smoothstep(0.0, 1.0, vAge / ${DRIES}.0 * (1.5 - bloodDeep));
          vec3 wet = mix(vec3(0.17, 0.004, 0.002), vec3(0.042, 0.0008, 0.0006), sqrt(bloodDeep));
          diffuseColor.rgb = mix(wet, vec3(0.05, 0.011, 0.007), bloodDry * 0.85);
          diffuseColor.a = blood.a * mix(0.9, 0.97, bloodDeep);
          if (diffuseColor.a < 0.02) discard;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.24, 0.85, bloodDry);')
        // The rim of a wet drop catches the light.
        .replace('#include <normal_fragment_maps>', `
          vec2 slope = vec2(texture2D(map, vMapUv + vec2(0.0012, 0.0)).r - bloodDeep, texture2D(map, vMapUv + vec2(0.0, 0.0024)).r - bloodDeep);
          vec3 bloodU = normalize(dFdx(vViewPosition) * dFdy(vMapUv).y - dFdy(vViewPosition) * dFdx(vMapUv).y + vec3(1e-6));
          vec3 bloodV = cross(normal, bloodU);
          normal = normalize(normal - (bloodU * slope.x + bloodV * slope.y) * 2.2 * (1.0 - bloodDry));`);
    };
    const geometry = new PlaneGeometry(1, 1);
    this.info = new InstancedBufferAttribute(new Float32Array(SPLATS * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geometry.setAttribute('aInfo', this.info);
    this.mesh = new InstancedMesh(geometry, material, SPLATS);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    const none = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SPLATS; i++) this.mesh.setMatrixAt(i, none);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    this.time.value += dt;
  }

  /** normal is the way the surface faces; spin turns the picture on it. */
  private put(pictures: number[], at: Vector3, normal: Vector3, spin: number, width: number, height: number, spreads: number): void {
    this.at.copy(at).addScaledVector(normal, 0.012 + this.rnd.next() * 0.012);
    if (normal.y > 0.7) this.turn.setFromAxisAngle(UP, spin).multiply(this.spin.setFromAxisAngle(this.scale.set(1, 0, 0), -Math.PI / 2));
    else this.turn.setFromAxisAngle(UP, Math.atan2(normal.x, normal.z)).multiply(this.spin.setFromAxisAngle(OUT, spin));
    this.matrix.compose(this.at, this.turn, this.scale.set(width, height, 1));
    this.mesh.setMatrixAt(this.next, this.matrix);
    this.info.setXYZ(this.next, this.rnd.pick(pictures), this.time.value, spreads);
    this.next = (this.next + 1) % SPLATS;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }

  /** Drops thrown over the ground. size 1 is about two metres across. */
  splat(at: Vector3, size: number): void {
    const s = size * this.rnd.range(1.4, 2.2);
    this.put(SPATTER, at, UP, this.rnd.next() * Math.PI * 2, s, s * this.rnd.range(0.75, 1.1), 0);
  }

  /** A single drop from someone who is bleeding. */
  drip(at: Vector3, size = 1): void {
    const s = this.rnd.range(0.05, 0.13) * size;
    this.put(DRIP, at, UP, this.rnd.next() * Math.PI * 2, s, s, 0);
  }

  /** It runs out from under someone lying still. */
  pool(at: Vector3, size: number): void {
    this.put(POOL, at, UP, this.rnd.next() * Math.PI * 2, size, size * this.rnd.range(0.8, 1), SPREADS);
  }

  /** Someone was dragged along the road this way. */
  streak(at: Vector3, way: Vector3, length: number): void {
    this.put(STREAK, at, UP, Math.atan2(-way.x, -way.z), 0.75, length, 0);
  }

  /** On a wall behind someone who was shot. */
  wall(at: Vector3, normal: Vector3, size: number): void {
    this.put(RUNS, at, normal, this.rnd.range(-0.12, 0.12), size, size * 1.25, 0);
  }
}
