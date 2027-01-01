import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import type { Shot } from '../weapons/bullet';
import { Random } from '../world/random';

/*
 * What a shot looks like, in the order it happens: a flash of a few jagged petals out of the barrel, a streak
 * along the bullet's way, then whatever it hits. Smoke, sparks and shells come from CrashEffects.
 */
const FLASHES = 14;
const TRACERS = 24;
const HOLES = 70;
const FLASH_LIFE = 0.06;
const BULLET_SPEED = 210; // metres per second; real ones are too fast to see
const STREAK = 7;

/** Three crossed petals along +z and a ragged star around the barrel. x of aShape is heat, y how far out. */
function flashShape(): BufferGeometry {
  const points: number[] = [];
  const shape: number[] = [];
  const add = (p: number[], heat: number, out: number) => { points.push(...p); shape.push(heat, out); };
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const at = (side: number, z: number) => [Math.cos(a) * side, Math.sin(a) * side, z];
    // A leaf shape: narrow at the barrel, widest a third of the way, then a long tip.
    const edge = [[0.02, 0], [0.1, 0.16], [0.065, 0.36], [0, 0.72]] as const;
    for (let i = 0; i < edge.length - 1; i++) for (const s of [-1, 1]) {
      const [[w0, z0], [w1, z1]] = [edge[i]!, edge[i + 1]!];
      add(at(0, z0), 1, z0); add(at(s * w0, z0), 0, z0); add(at(s * w1, z1), 0, z1);
      add(at(0, z0), 1, z0); add(at(s * w1, z1), 0, z1); add(at(0, z1), i === 2 ? 0 : 1, z1);
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const long = i % 2 ? 0.2 : 0.31;
    add([0, 0, 0.03], 1, 0);
    add([Math.cos(a - 0.22) * 0.07, Math.sin(a - 0.22) * 0.07, 0.03], 0.4, 0.1);
    add([Math.cos(a) * long, Math.sin(a) * long, 0.1], 0, 0.5);
    add([0, 0, 0.03], 1, 0);
    add([Math.cos(a) * long, Math.sin(a) * long, 0.1], 0, 0.5);
    add([Math.cos(a + 0.22) * 0.07, Math.sin(a + 0.22) * 0.07, 0.03], 0.4, 0.1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setAttribute('aShape', new BufferAttribute(new Float32Array(shape), 2));
  return g;
}

function holeTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const rnd = new Random(31);
  const ragged = (r: number, color: string) => {
    x.fillStyle = color;
    x.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const k = r * rnd.range(0.72, 1.15);
      x.lineTo(32 + Math.cos(a) * k, 32 + Math.sin(a) * k);
    }
    x.fill();
  };
  ragged(24, 'rgba(205,196,182,0.5)'); // the pale crater first, then soot, then the hole
  ragged(15, 'rgba(60,54,50,0.75)');
  ragged(7, 'rgba(4,4,5,1)');
  return new CanvasTexture(c);
}

export class Gunfire {
  readonly group = new Group();
  private time = 0;
  private flashes: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private tracers: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private holes: InstancedMesh;
  /** One light does for all barrels; shots are too short for anyone to notice. */
  private light = new PointLight(0xffb066, 0, 16, 1.8);
  private nextFlash = 0;
  private nextTracer = 0;
  private nextHole = 0;
  private quietAt = 0;
  private rnd = new Random(808);
  private m = new Matrix4();
  private q = new Quaternion();
  private v = new Vector3();
  private s = new Vector3();

  constructor() {
    const attribute = (g: InstancedBufferGeometry, name: string, count: number, size: number, fill = 0) => {
      const a = new InstancedBufferAttribute(new Float32Array(count * size).fill(fill), size).setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
    };
    const petals = new InstancedBufferGeometry().copy(flashShape() as InstancedBufferGeometry);
    petals.instanceCount = FLASHES;
    attribute(petals, 'aAt', FLASHES, 4, -100); // where, and when
    attribute(petals, 'aWay', FLASHES, 4); // which way, and a random number
    this.flashes = new Mesh(petals, new ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec2 aShape; attribute vec4 aAt; attribute vec4 aWay; uniform float uTime; varying vec2 vShape; varying float vAge;
        void main() {
          vAge = (uTime - aAt.w) / ${FLASH_LIFE.toFixed(3)};
          if (vAge < 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vShape = aShape;
          vec3 f = normalize(aWay.xyz + vec3(1e-5)), r = normalize(cross(vec3(0.0, 1.0, 0.01), f)), u = cross(f, r);
          float roll = aWay.w * 6.283, c = cos(roll), s = sin(roll);
          vec3 p = position * (0.75 + 0.6 * aWay.w) * vec3(1.0, 1.0, 0.55 + 0.75 * sqrt(max(0.0001, vAge)));
          p.xy = mat2(c, s, -s, c) * p.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + r * p.x + u * p.y + f * p.z, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vShape; varying float vAge;
        void main() {
          float heat = clamp(vShape.x * 1.15 - vShape.y * 0.35, 0.0, 1.0);
          vec3 c = mix(vec3(1.6, 0.35, 0.04), vec3(7.0, 3.6, 1.1), smoothstep(0.1, 0.5, heat));
          c = mix(c, vec3(16.0, 13.0, 8.5), smoothstep(0.55, 0.95, heat));
          gl_FragColor = vec4(c, (1.0 - vAge * vAge) * smoothstep(0.0, 0.16, heat + 0.1));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));

    const strip = new InstancedBufferGeometry();
    strip.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    strip.setIndex([0, 1, 2, 2, 1, 3]);
    strip.instanceCount = TRACERS;
    attribute(strip, 'aFrom', TRACERS, 4, -100);
    attribute(strip, 'aTo', TRACERS, 3);
    this.tracers = new Mesh(strip, new ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aFrom; attribute vec3 aTo; uniform float uTime; varying vec2 vUv;
        void main() {
          float whole = max(0.01, distance(aFrom.xyz, aTo)), head = (uTime - aFrom.w) * ${BULLET_SPEED.toFixed(1)};
          if (head < 0.0 || head > whole + ${STREAK.toFixed(1)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vUv = position.xy;
          vec3 way = (aTo - aFrom.xyz) / whole;
          vec3 p = aFrom.xyz + way * clamp(head - ${STREAK.toFixed(1)} * (1.0 - position.x), 0.0, whole);
          vec4 view = viewMatrix * vec4(p, 1.0);
          vec2 d = (viewMatrix * vec4(way, 0.0)).xy;
          d = normalize(d + vec2(1e-5));
          view.xy += vec2(-d.y, d.x) * position.y * (0.009 + 0.0011 * -view.z);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          float line = 1.0 - abs(vUv.y), tail = vUv.x * vUv.x;
          gl_FragColor = vec4(mix(vec3(3.0, 1.0, 0.2), vec3(12.0, 9.0, 5.0), line * tail), line * tail);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    for (const m of [this.flashes, this.tracers]) {
      m.frustumCulled = false;
      m.renderOrder = 5;
    }

    this.holes = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshStandardMaterial({ map: holeTexture(), color: 0x77756f, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), HOLES,
    );
    this.holes.frustumCulled = false;
    this.holes.receiveShadow = true;
    for (let i = 0; i < HOLES; i++) this.holes.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    this.group.add(this.flashes, this.tracers, this.holes, this.light);
  }

  fire({ from, to, normal, hit, pellet }: Shot): void {
    const way = this.v.copy(to).sub(from).normalize();
    if (!pellet) this.flash(from, way);
    const t = this.tracers.geometry;
    const j = this.nextTracer;
    this.nextTracer = (j + 1) % TRACERS;
    (t.getAttribute('aFrom') as InstancedBufferAttribute).setXYZW(j, from.x + way.x, from.y + way.y, from.z + way.z, this.time).needsUpdate = true;
    (t.getAttribute('aTo') as InstancedBufferAttribute).setXYZ(j, to.x, to.y, to.z).needsUpdate = true;
    this.quietAt = this.time + 0.5;
    // Cars drive off with their dents; holes stay where they are, so only walls and the road get them.
    if (hit !== 'wall' || !normal) return;
    const size = this.rnd.range(0.1, 0.15);
    this.q.setFromUnitVectors(FORWARD, normal);
    this.m.compose(this.v.copy(to).addScaledVector(normal, 0.012), this.q, this.s.set(size, size, 1));
    this.holes.setMatrixAt(this.nextHole, this.m);
    this.holes.instanceMatrix.needsUpdate = true;
    this.nextHole = (this.nextHole + 1) % HOLES;
  }

  private flash(from: Vector3, way: Vector3): void {
    const f = this.flashes.geometry;
    const i = this.nextFlash;
    this.nextFlash = (i + 1) % FLASHES;
    (f.getAttribute('aAt') as InstancedBufferAttribute).setXYZW(i, from.x, from.y, from.z, this.time).needsUpdate = true;
    (f.getAttribute('aWay') as InstancedBufferAttribute).setXYZW(i, way.x, way.y, way.z, this.rnd.next()).needsUpdate = true;
    this.light.position.copy(from).addScaledVector(way, 0.4);
    this.light.intensity = 46;
  }

  update(dt: number): void {
    this.time += dt;
    this.flashes.visible = this.tracers.visible = this.time < this.quietAt;
    this.flashes.material.uniforms['uTime']!.value = this.tracers.material.uniforms['uTime']!.value = this.time;
    this.light.intensity = this.light.intensity < 0.2 ? 0 : this.light.intensity * Math.exp(-38 * dt);
  }
}

const FORWARD = new Vector3(0, 0, 1);
