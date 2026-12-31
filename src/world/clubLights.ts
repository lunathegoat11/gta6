import { AdditiveBlending, Color, ConeGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import type { ShopPlan } from './block';

const BEAMS = 8;
const COLORS = [0xff2f8f, 0x3a5bff, 0x20e0c0, 0xffa020, 0x9a3cff].map((c) => new Color(c));

/** The lit floor, moving beams and mirror ball of the club, all in step with the music. */
export class ClubLights {
  readonly group = new Group();
  private floor: ShaderMaterial;
  private beams: { mesh: Mesh<ConeGeometry, ShaderMaterial>; phase: number }[] = [];
  private ball: Mesh;
  private down = new Vector3();
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** Color of the room right now, for the lamp that lights people. */
  readonly color = new Color();

  constructor(plan: ShopPlan, ceiling: number) {
    const { floor, inside } = plan;
    this.floor = new ShaderMaterial({
      uniforms: { uBeat: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform float uBeat;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec2 grid = vUv * vec2(8.0, 7.0);
          vec2 cell = floor(grid);
          float step1 = floor(uBeat);
          float pick = hash(cell + step1 * 3.7);
          float wave = 0.5 + 0.5 * sin(length(cell - vec2(3.5, 3.0)) * 1.3 - uBeat * 3.14159);
          float hue = fract(pick * 2.3 + floor(uBeat / 8.0) * 0.31);
          vec3 color = hue < 0.34 ? vec3(1.0, 0.06, 0.5) : hue < 0.67 ? vec3(0.1, 0.25, 1.0) : vec3(0.05, 0.85, 0.75);
          float lit = step(0.52, pick) * (0.35 + 0.65 * exp(-fract(uBeat) * 2.6)) + wave * 0.22;
          vec2 edge = smoothstep(0.0, 0.05, fract(grid)) * smoothstep(0.0, 0.05, 1.0 - fract(grid));
          gl_FragColor = vec4(color * lit * edge.x * edge.y * 1.5 + vec3(0.006), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const tiles = new Mesh(new PlaneGeometry(floor!.width, floor!.depth).rotateX(-Math.PI / 2), this.floor);
    tiles.position.set(floor!.x, 0.19, floor!.z);
    this.ball = new Mesh(new SphereGeometry(0.34, 20, 14), new MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.12, metalness: 1, flatShading: true }));
    this.ball.position.set(floor!.x, ceiling - 0.55, floor!.z);
    this.group.add(tiles, this.ball);
    for (let i = 0; i < BEAMS; i++) {
      const material = new ShaderMaterial({
        uniforms: { uColor: { value: new Color() } },
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
        vertexShader: 'varying float vDown; varying vec3 vN; varying vec3 vV; void main() { vDown = -position.y; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * vec3(normal.x, 0.0, normal.z)); vV = normalize(-p.xyz + vec3(1e-5)); gl_Position = projectionMatrix * p; }',
        fragmentShader: 'uniform vec3 uColor; varying float vDown; varying vec3 vN; varying vec3 vV; void main() { float side = pow(max(0.0001, abs(dot(normalize(vN + vec3(1e-5)), vV))), 2.0); gl_FragColor = vec4(uColor * side * pow(max(0.0001, 1.0 - vDown), 1.3) * 0.55, 1.0); }',
      });
      const mesh = new Mesh(new ConeGeometry(1, 1, 20, 1, true).translate(0, -0.5, 0), material);
      mesh.position.set(plan.x + ((i % 4) - 1.5) * (inside.half * 0.46), ceiling - 0.12, i < 4 ? inside.back + 3.4 : floor!.z + 2.4);
      mesh.scale.set(0.5, 4.2, 0.5);
      mesh.renderOrder = 5;
      this.beams.push({ mesh, phase: i * 1.7 });
      this.group.add(mesh);
    }
  }

  /** beat counts up with the music. */
  update(beat: number, visible: boolean, dt: number): void {
    this.group.visible = visible;
    if (!visible) return;
    this.floor.uniforms['uBeat']!.value = this.calm.matches ? beat * 0.25 : beat;
    this.ball.rotation.y += dt * 0.7;
    const bar = Math.floor(beat / 4);
    const hit = this.calm.matches ? 0.7 : 0.45 + 0.55 * Math.exp(-(beat % 1) * 3);
    this.beams.forEach(({ mesh, phase }, i) => {
      const swing = beat * 0.39 + phase;
      this.down.set(Math.sin(swing) * 0.75, 1, Math.cos(swing * 0.8 + i) * 0.6).normalize();
      mesh.quaternion.setFromUnitVectors(UP, this.down);
      (mesh.material.uniforms['uColor']!.value as Color).copy(COLORS[(i + bar) % COLORS.length]!).multiplyScalar(hit);
    });
    this.color.copy(COLORS[bar % COLORS.length]!).lerp(COLORS[(bar + 1) % COLORS.length]!, (beat % 4) / 4).multiplyScalar(0.55 + 0.45 * hit);
  }
}
const UP = new Vector3(0, 1, 0);
