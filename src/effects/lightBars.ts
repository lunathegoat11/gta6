import {
  AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, PointLight, Quaternion, ShaderMaterial,
  Vector3, type Camera,
} from 'three';
import type { TrafficCar } from '../traffic/trafficCar';

/** Where the red and the blue lamp sit: across, up, along. */
const ROOF = { police: [0.3, 1.6, -0.35], suv: [0.34, 1.72, 0.52], van: [0.5, 2.36, 0.9] } as const;
const RED = new Color(1, 0.05, 0.02);
const BLUE = new Color(0.06, 0.18, 1);

/**
 * The lights of patrol cars at work. Each side flashes three times quickly and hands over to the other. A lamp
 * is a hot block with a cross-shaped flare in front of it and a pool of color on the road; the nearest car also
 * throws real light on whatever is around it.
 */
export class LightBars {
  readonly group = new Group();
  private lamps: InstancedMesh;
  private flares: InstancedMesh;
  private pools: InstancedMesh;
  private lights = [new PointLight(RED, 0, 26, 1.5), new PointLight(BLUE, 0, 26, 1.5)];
  private time = 0;
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private m = new Matrix4();
  private at = new Vector3();
  private turn = new Quaternion();
  private flat = new Quaternion();
  private size = new Vector3();
  private color = new Color();
  private none = new Matrix4().makeScale(0, 0, 0);

  constructor(private cars: readonly TrafficCar[]) {
    const n = cars.length * 2;
    const glow = (fragment: string) => new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: 'varying vec2 vUv; varying vec3 vC; void main() { vUv = uv * 2.0 - 1.0; vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; varying vec3 vC; void main() { float r = length(vUv); ${fragment}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.lamps = new InstancedMesh(new BoxGeometry(0.5, 0.115, 0.285), new MeshBasicMaterial(), n);
    this.flares = new InstancedMesh(new PlaneGeometry(1, 1), glow(`
      float core = pow(max(0.0001, 1.0 - min(1.0, r)), 3.0);
      float streak = pow(max(0.0001, 1.0 - min(1.0, abs(vUv.x))), 2.0) * exp(-abs(vUv.y) * 42.0) + 0.35 * pow(max(0.0001, 1.0 - min(1.0, abs(vUv.y))), 3.0) * exp(-abs(vUv.x) * 48.0);
      gl_FragColor = vec4(vC * (core * 1.5 + streak * 2.4) + vec3(1.0) * dot(vC, vec3(0.3)) * core * core, 1.0);`), n);
    this.pools = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glow('gl_FragColor = vec4(vC * pow(max(0.0001, 1.0 - min(1.0, r)), 1.7) * 0.16, 1.0);'), n);
    for (const mesh of [this.lamps, this.flares, this.pools]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < n; i++) {
        mesh.setMatrixAt(i, this.none);
        mesh.setColorAt(i, i % 2 ? BLUE : RED);
      }
      this.group.add(mesh);
    }
    this.flares.renderOrder = 6;
    this.group.add(...this.lights);
  }

  /** on says which cars are at work. */
  update(on: (car: TrafficCar) => boolean, blend: number, camera: Camera, dt: number): void {
    this.time += dt;
    let nearest = 55;
    let lit = -1;
    this.cars.forEach((car, i) => {
      const working = car.state !== 'off' && !car.ride.burnt && on(car);
      if (!working) {
        for (const mesh of [this.lamps, this.flares, this.pools]) for (const s of [0, 1]) mesh.setMatrixAt(i * 2 + s, this.none);
        return;
      }
      const [x, y, z] = ROOF[car.ride.kind === 'suv' || car.ride.kind === 'van' ? car.ride.kind : 'police'];
      this.turn.slerpQuaternions(car.previousRotation, car.rotation, blend);
      for (const s of [0, 1]) {
        const power = this.strobe(s, i);
        this.at.set(s ? -x : x, y, z).applyQuaternion(this.turn);
        this.at.x += car.previousPosition.x + (car.position.x - car.previousPosition.x) * blend;
        this.at.y += car.previousPosition.y + (car.position.y - car.previousPosition.y) * blend;
        this.at.z += car.previousPosition.z + (car.position.z - car.previousPosition.z) * blend;
        const far = this.at.distanceTo(camera.position);
        const k = i * 2 + s;
        this.lamps.setMatrixAt(k, this.m.compose(this.at, this.turn, this.size.setScalar(car.ride.kind === 'suv' ? 0.45 : 1.03)));
        this.lamps.setColorAt(k, this.color.copy(s ? BLUE : RED).multiplyScalar(0.12 + power * 14));
        // Toward the camera a little, so the roof doesn't cut the flare in half.
        const spread = power * (1.5 + far * 0.035);
        this.size.set(spread * 1.7, spread, 1);
        const glare = this.flat.copy(camera.quaternion);
        this.flares.setMatrixAt(k, this.m.compose(this.at.lerp(camera.position, Math.min(0.5, 0.5 / far)), glare, this.size));
        if (s === 0 && far < nearest) [nearest, lit] = [far, i];
        this.at.set((s ? -1 : 1) * 2.6, 0.05, 0).applyQuaternion(this.turn).add(car.position);
        this.at.y = 0.045;
        this.pools.setMatrixAt(k, this.m.compose(this.at, this.flat.identity(), this.size.set(11, 1, 11).multiplyScalar(power)));
      }
    });
    for (const mesh of [this.lamps, this.flares, this.pools]) mesh.instanceMatrix.needsUpdate = true;
    this.lamps.instanceColor!.needsUpdate = true;
    this.lights.forEach((light, s) => {
      const car = this.cars[lit];
      if (!car) {
        light.intensity = 0;
        return;
      }
      light.intensity = this.strobe(s, lit) * 70;
      light.position.set(s ? -1.1 : 1.1, 2.1, -0.3).applyQuaternion(car.rotation).add(car.position);
    });
  }

  /** Three short flashes on one side, then three on the other. */
  private strobe(side: number, car: number): number {
    // Those who ask their system for less motion get a slow change from side to side instead.
    if (this.calm.matches) return 0.35 + 0.3 * Math.sin(this.time * 2.4 + side * Math.PI);
    const t = (this.time * 1.55 + car * 0.37 + side * 0.5) % 1;
    if (t > 0.42) return 0;
    const beat = (t / 0.14) % 1;
    return beat < 0.55 ? 1 - beat * 0.5 : 0;
  }
}
