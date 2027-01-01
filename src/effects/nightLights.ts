import {
  AdditiveBlending, DynamicDrawUsage, Group, InstancedMesh, Matrix4, PlaneGeometry, PointLight, Quaternion, ShaderMaterial, SpotLight, Vector3, Color, type Camera,
} from 'three';
import { TOUCH } from '../core/device';
import type { TrafficCar } from '../traffic/trafficCar';
import type { Car } from '../vehicle/car';
import { SIZES } from '../vehicle/ride';
import type { Prop } from '../world/props';

// Street lamps that really shine, always the closest. Every surface pays for each of them, by day as well, and on a
// phone that is a third of the work. There the glow on the ground has to do.
const NEAR = TOUCH ? 0 : 4;
const SEEN = 190; // metres at which cars still have lights
const WARM = new Color(1, 0.72, 0.42);
const WHITE = new Color(1, 0.94, 0.82);
const RED = new Color(1, 0.08, 0.04);

/** A lamp over the street: the middle of the light it throws on the ground, and its bulb. */
export interface Glow { x: number; y: number; z: number; bulb: number; size: number; prop?: Prop }

const additive = (fragment: string, facing: boolean) => new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, uniforms: { uPower: { value: 0 } },
  vertexShader: `varying vec2 vUv; varying vec3 vC; void main() { vUv = uv * 2.0 - 1.0; vC = instanceColor;
    ${facing ? `vec4 p = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0); p.xyz *= 1.0 - 0.35 / max(0.5, length(p.xyz)); p.xy += position.xy * length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * p;`
    : 'gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);'} }`,
  fragmentShader: `uniform float uPower; varying vec2 vUv; varying vec3 vC; void main() { float r = min(1.0, length(vUv)); ${fragment} }`,
});

/** Everything that shines after dark: street lamps, headlights and tail lights. All of it is off by day. */
export class NightLights {
  readonly group = new Group();
  private pools: InstancedMesh;
  private bulbs: InstancedMesh;
  private beams: InstancedMesh;
  private flares: InstancedMesh;
  private lamps = Array.from({ length: NEAR }, () => new PointLight(0xffc98a, 0, 19, 1.5));
  private own = new SpotLight(0xffefd2, 0, 62, 0.52, 0.65, 1.25);
  private m = new Matrix4();
  private at = new Vector3();
  private turn = new Quaternion();
  private flat = new Quaternion();
  private size = new Vector3();
  private order: number[];
  private sinceSort = 9;
  private standing: boolean[];

  constructor(private glows: readonly Glow[], private cars: readonly TrafficCar[]) {
    const make = (geometry: PlaneGeometry, material: ShaderMaterial, count: number, color: Color) => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      mesh.userData['casts'] = false;
      for (let i = 0; i < count; i++) {
        mesh.setMatrixAt(i, NONE);
        mesh.setColorAt(i, color);
      }
      this.group.add(mesh);
      return mesh;
    };
    const ground = () => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.pools = make(ground(), additive('gl_FragColor = vec4(vC * pow(1.0 - r, 1.7) * 0.5 * uPower, 1.0);', false), glows.length, WARM);
    this.bulbs = make(new PlaneGeometry(1, 1), additive('float c = pow(1.0 - r, 4.0); gl_FragColor = vec4((vC * c * 0.9 + c * c * 0.9) * uPower, 1.0);', true), glows.length, WARM);
    // A beam is narrow at the car and wide where it ends.
    this.beams = make(ground().translate(0, 0, 0.5) as PlaneGeometry, additive('float ahead = 0.5 - vUv.y * 0.5; float wide = 0.3 + ahead * 0.7; float a = smoothstep(1.0, 0.1, abs(vUv.x) / wide) * smoothstep(0.0, 0.1, ahead) * pow(1.0 - ahead, 1.3); gl_FragColor = vec4(vC * a * 0.34 * uPower, 1.0);', false), cars.length + 1, WHITE);
    this.flares = make(new PlaneGeometry(1, 1), additive('float c = pow(1.0 - r, 3.0); float s = pow(1.0 - min(1.0, abs(vUv.x)), 2.0) * exp(-abs(vUv.y) * 26.0) * 0.35; gl_FragColor = vec4((vC * (c + s) + c * c * 0.7) * uPower, 1.0);', true), (cars.length + 1) * 4, WHITE);
    for (let i = 0; i < (cars.length + 1) * 4; i++) this.flares.setColorAt(i, i % 4 < 2 ? WHITE : RED);
    glows.forEach((g, i) => this.stand(i, g));
    this.standing = glows.map(() => true);
    this.order = glows.map((_, i) => i);
    this.group.add(...this.lamps, this.own, this.own.target);
  }

  private stand(i: number, g: Glow | null): void {
    this.pools.setMatrixAt(i, g ? this.m.compose(this.at.set(g.x, g.y + 0.055, g.z), this.flat.identity(), this.size.set(g.size, 1, g.size)) : NONE);
    this.bulbs.setMatrixAt(i, g ? this.m.compose(this.at.set(g.x, g.bulb, g.z), this.flat, this.size.setScalar(2.4)) : NONE);
    this.pools.instanceMatrix.needsUpdate = this.bulbs.instanceMatrix.needsUpdate = true;
  }

  /** power is how much light the dark calls for, 0 to 1. */
  update(power: number, car: Car, carAt: Vector3, carTurn: Quaternion, blend: number, camera: Camera, dt: number): void {
    for (const mesh of [this.pools, this.bulbs, this.beams, this.flares]) {
      mesh.visible = power > 0.02;
      (mesh.material as ShaderMaterial).uniforms['uPower']!.value = power;
    }
    if (power <= 0.02) {
      for (const l of this.lamps) l.intensity = 0;
      this.own.intensity = 0;
      return;
    }
    this.glows.forEach((g, i) => {
      // One that was knocked over goes out.
      const up = !g.prop || g.prop.anchored;
      if (up === this.standing[i]) return;
      this.standing[i] = up;
      this.stand(i, up ? g : null);
    });
    if ((this.sinceSort += dt) > 0.25) {
      this.sinceSort = 0;
      const { x, z } = camera.position;
      this.order.sort((a, b) => Math.hypot(this.glows[a]!.x - x, this.glows[a]!.z - z) - Math.hypot(this.glows[b]!.x - x, this.glows[b]!.z - z));
    }
    this.lamps.forEach((l, i) => {
      const k = this.order[i];
      const g = k === undefined ? undefined : this.glows[k];
      if (!g || !this.standing[k!]) return void (l.intensity = 0);
      l.position.set(g.x, g.bulb - 0.5, g.z);
      // Comes up as one walks toward it, so nothing jumps when the closest ones change.
      const far = Math.hypot(g.x - camera.position.x, g.z - camera.position.z);
      l.intensity = 46 * power * Math.min(1, ((g.bulb - g.y) / 7.5) ** 1.6) * Math.min(1, Math.max(0, (70 - far) / 30));
    });

    const put = (i: number, at: Vector3, turn: Quaternion, kind: keyof typeof SIZES, broken: readonly boolean[], on: boolean) => {
      const far = at.distanceTo(camera.position);
      if (!on || far > SEEN) {
        this.beams.setMatrixAt(i, NONE);
        for (let k = 0; k < 4; k++) this.flares.setMatrixAt(i * 4 + k, NONE);
        return;
      }
      const { length, width } = SIZES[kind];
      this.at.set(0, 0, length / 2).applyQuaternion(turn).add(at);
      this.flat.setFromAxisAngle(UP, Math.atan2(2 * (turn.x * turn.z + turn.w * turn.y), 1 - 2 * (turn.x ** 2 + turn.y ** 2)));
      const lights = (broken[2] ? 0 : 0.5) + (broken[3] ? 0 : 0.5);
      this.beams.setMatrixAt(i, this.m.compose(this.at.setY(at.y + 0.05), this.flat, this.size.set(7.5 * Math.max(0.01, lights), 1, 15)));
      const tall = kind === 'van' || kind === 'ambulance' || kind === 'suv' ? 0.84 : 0.7;
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const dead = broken[front ? 2 + (k % 2) : k % 2];
        this.at.set((k % 2 ? -1 : 1) * (width / 2 - 0.32), tall + (front ? 0 : 0.16), (front ? 1 : -1) * (length / 2 - 0.02)).applyQuaternion(turn);
        // Seen from behind, a headlight doesn't blind anybody.
        const facing = this.at.clone().setY(0).normalize().dot(this.size.copy(camera.position).sub(at).setY(0).normalize());
        const glare = dead ? 0 : Math.max(0, facing + 0.1) * (front ? 1.5 + far * 0.016 : 0.8 + far * 0.008);
        this.flares.setMatrixAt(i * 4 + k, glare > 0.02 ? this.m.compose(this.at.add(at), this.flat.identity(), this.size.setScalar(glare)) : NONE);
      }
    };
    this.cars.forEach((c, i) => {
      this.at.lerpVectors(c.previousPosition, c.position, blend);
      this.turn.slerpQuaternions(c.previousRotation, c.rotation, blend);
      put(i, this.at.clone(), this.turn.clone(), c.ride.kind, WHOLE, c.state !== 'off' && c.state !== 'parked' && !c.ride.burnt && c.ride.health > 0.2);
    });
    const mine = carAt.clone().add(this.at.set(0, -0.7, 0).applyQuaternion(carTurn));
    put(this.cars.length, mine, carTurn, car.ride.kind, WHOLE, car.driver !== null && !car.ride.burnt);
    for (const mesh of [this.beams, this.flares]) mesh.instanceMatrix.needsUpdate = true;
    const on = car.driver !== null && !car.ride.burnt;
    this.own.intensity = on ? 150 * power : 0;
    this.own.position.set(0, 0.15, car.halfLength - 0.2).applyQuaternion(carTurn).add(carAt);
    this.own.target.position.set(0, -0.75, car.halfLength + 13).applyQuaternion(carTurn).add(carAt);
  }
}

const NONE = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);
const WHOLE = [false, false, false, false];
