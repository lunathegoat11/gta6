import {
  AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  NormalBlending, ShaderMaterial, type Color, type Vector3,
} from 'three';

export interface Puff {
  velocity: Vector3;
  /** Height of the ground here, so particles don't sink into it. */
  ground: number;
  life: number;
  /** How quickly the air stops it, per second. */
  drag: number;
  /** Vertical acceleration: negative falls, positive rises. */
  lift: number;
  size: number;
  grow: number;
  color: Color;
  alpha: number;
}

const FLIGHT = /* glsl */ `
  attribute vec4 aStart;    // position, ground height
  attribute vec4 aVelocity; // velocity, drag
  attribute vec4 aTiming;   // birth, life, lift, random number
  attribute vec4 aLook;     // size, final size, alpha
  attribute vec3 aColor;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAge;
  varying float vAlpha;
  varying float vSeed;

  // The whole path comes from the launch values, so the CPU touches a particle only once.
  vec3 flight(float age, float bounce) {
    float drag = max(aVelocity.w, 0.001);
    vec3 p = aStart.xyz + aVelocity.xyz * (1.0 - exp(-drag * age)) / drag;
    p.y += 0.5 * aTiming.z * age * age;
    float over = p.y - aStart.w;
    p.y = aStart.w + (over < 0.0 ? -over * bounce : over);
    return p;
  }
`;

const PUFF_VERTEX = /* glsl */ `
  ${FLIGHT}
  varying float vHeight;
  varying float vDistance;
  void main() {
    float age = uTime - aTiming.x;
    vAge = age / aTiming.y;
    if (vAge < 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vUv = position.xy * 2.0;
    vColor = aColor;
    vAlpha = aLook.z;
    vSeed = aTiming.w;
    float size = mix(aLook.x, aLook.y, 1.0 - (1.0 - vAge) * (1.0 - vAge));
    float spin = vSeed * 6.283 + age * (vSeed - 0.5) * 1.5;
    vec2 corner = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy * size;
    vec3 centre = flight(age, 0.0);
    centre.y = max(centre.y, aStart.w + size * 0.25);
    vec4 view = viewMatrix * vec4(centre, 1.0);
    view.xy += corner;
    // Height above the road, for fading out where the puff would cut into it.
    vHeight = centre.y - aStart.w + corner.y;
    vDistance = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const PUFF_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAge;
  varying float vAlpha;
  varying float vSeed;
  varying float vHeight;
  varying float vDistance;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float lump = noise(vUv * 2.2 + vSeed * 40.0);
    // Eats away from the edges as it ages, instead of fading evenly.
    float body = 1.0 - smoothstep(0.25, 0.95, length(vUv) + (lump - 0.5) * 0.7 + vAge * 0.25);
    float alpha = vAlpha * body * smoothstep(0.0, 0.08, vAge) * (1.0 - smoothstep(0.35, 1.0, vAge));
    alpha *= smoothstep(-0.05, 0.3, vHeight) * smoothstep(0.5, 2.0, vDistance);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor * (0.72 + 0.45 * lump), alpha);
    #include <colorspace_fragment>
  }
`;

/** Shares the shape and motion of a puff, but is colored by its own heat. */
const FLAME_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAge;
  varying float vAlpha;
  varying float vSeed;
  varying float vDistance;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float lump = noise(vUv * 2.6 + vSeed * 40.0) * 0.65 + noise(vUv * 6.0 - vSeed * 23.0) * 0.35;
    float body = 1.0 - smoothstep(0.1, 0.9, length(vUv) + (lump - 0.5) * 0.9 + vAge * 0.35);
    float heat = clamp(body * 1.5 * (1.0 - vAge) + (lump - 0.5) * 0.35, 0.0, 1.0);
    vec3 color = mix(vec3(0.16, 0.03, 0.01), vec3(0.95, 0.2, 0.02), smoothstep(0.05, 0.35, heat));
    color = mix(color, vec3(1.0, 0.62, 0.1), smoothstep(0.35, 0.65, heat));
    color = mix(color, vec3(1.0, 0.93, 0.6), smoothstep(0.7, 1.0, heat));
    float alpha = vAlpha * smoothstep(0.0, 0.35, body) * smoothstep(0.0, 0.06, vAge) * (1.0 - smoothstep(0.55, 1.0, vAge));
    alpha *= smoothstep(0.4, 1.6, vDistance);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color * vColor, alpha);
    #include <colorspace_fragment>
  }
`;

const SPARK_VERTEX = /* glsl */ `
  ${FLIGHT}
  void main() {
    float age = uTime - aTiming.x;
    vAge = age / aTiming.y;
    if (vAge < 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vUv = position.xy * 2.0;
    vColor = aColor;
    vAlpha = aLook.z;
    vSeed = aTiming.w;
    // A streak from where the spark was a moment ago to where it is now.
    vec3 head = (viewMatrix * vec4(flight(age, 0.35), 1.0)).xyz;
    vec3 tail = (viewMatrix * vec4(flight(max(0.0, age - 0.035), 0.35), 1.0)).xyz;
    vec2 along = head.xy - tail.xy;
    along = length(along) > 0.0001 ? normalize(along) : vec2(1.0, 0.0);
    float width = aLook.x * (1.0 - vAge * 0.6);
    vec3 view = mix(tail, head, position.x + 0.5);
    view.xy += along * position.x * width + vec2(-along.y, along.x) * position.y * width;
    gl_Position = projectionMatrix * vec4(view, 1.0);
  }
`;

const SPARK_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAge;
  varying float vAlpha;
  void main() {
    float line = (1.0 - abs(vUv.y)) * smoothstep(-1.0, 0.8, vUv.x);
    // White hot, then the given color, then dull red.
    vec3 heat = mix(vec3(1.0, 0.93, 0.75), vColor, smoothstep(0.0, 0.35, vAge));
    heat = mix(heat, vec3(0.5, 0.06, 0.01), smoothstep(0.5, 1.0, vAge));
    gl_FragColor = vec4(heat, line * vAlpha * (1.0 - smoothstep(0.7, 1.0, vAge)));
    #include <colorspace_fragment>
  }
`;

/** A fixed number of particles in one draw call, flown by the graphics card and hidden when none are alive. */
export class Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private time = 0;
  private emptyAt = 0;
  private next = 0;
  private data: InstancedBufferAttribute[];
  private seed = 0;

  constructor(kind: 'puff' | 'spark' | 'flame', private max: number) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3,
    ));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.data = ([['aStart', 4], ['aVelocity', 4], ['aTiming', 4], ['aLook', 4], ['aColor', 3]] as const).map(([name, n]) => {
      const a = new InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(DynamicDrawUsage);
      if (name === 'aTiming') for (let i = 0; i < max; i++) a.setXY(i, -100, 1); // long dead
      geometry.setAttribute(name, a);
      return a as InstancedBufferAttribute;
    });
    geometry.instanceCount = max;
    const spark = kind === 'spark';
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: spark ? SPARK_VERTEX : PUFF_VERTEX,
      fragmentShader: spark ? SPARK_FRAGMENT : kind === 'flame' ? FLAME_FRAGMENT : PUFF_FRAGMENT,
      transparent: true, depthWrite: false, blending: spark ? AdditiveBlending : NormalBlending,
    }));
    this.mesh.frustumCulled = false; // particles fly off without the CPU knowing where
    this.mesh.renderOrder = { puff: 2, flame: 3, spark: 4 }[kind]; // glass is 1
  }

  emit(at: Vector3, p: Puff): void {
    const i = this.next;
    this.next = (i + 1) % this.max;
    this.seed = (this.seed + 0.618034) % 1; // evenly spread, never repeating side by side
    const [start, velocity, timing, look, color] = this.data as [
      InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute,
    ];
    start.setXYZW(i, at.x, at.y, at.z, p.ground);
    velocity.setXYZW(i, p.velocity.x, p.velocity.y, p.velocity.z, p.drag);
    timing.setXYZW(i, this.time, p.life, p.lift, this.seed);
    look.setXYZW(i, p.size, p.grow, p.alpha, 0);
    color.setXYZ(i, p.color.r, p.color.g, p.color.b);
    for (const a of this.data) {
      a.addUpdateRange(i * a.itemSize, a.itemSize);
      a.needsUpdate = true;
    }
    this.emptyAt = Math.max(this.emptyAt, this.time + p.life);
  }

  update(dt: number): void {
    this.time += dt;
    this.mesh.material.uniforms['uTime']!.value = this.time;
    this.mesh.visible = this.time < this.emptyAt;
  }
}
