import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, Group, MathUtils, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_LENGTH, RIDE, WHEELS, WHEEL_RADIUS, type Car, type Impact } from './car';
import { Dents } from './dents';

const BODY = 0xb23a2e;
const STRIPE = 0xeee3cc;
const GLASS = 0x1b242c;
const TRIM = 0x24262a;

function paint(geometry: BufferGeometry, color: number): BufferGeometry {
  const c = new Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** A box whose top can be narrower than its base: front and back are how far each end leans in. */
function slab(
  color: number, w: number, h: number, d: number, y: number, z: number,
  { front = 0, back = 0, sides = 0 } = {}, x = 0,
): BufferGeometry {
  // Cut into pieces of about 25 cm, so dents have something to bend.
  const pieces = (size: number) => Math.max(1, Math.round(size / 0.25));
  const g = new BoxGeometry(w, h, d, pieces(w), pieces(h), pieces(d));
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Full lean at the top edge, none at the bottom, in proportion to how far out the point is.
    const up = p.getY(i) / h + 0.5;
    const along = p.getZ(i) / d;
    p.setZ(i, p.getZ(i) - 2 * Math.abs(along) * (along > 0 ? front : -back) * up);
    p.setX(i, p.getX(i) - 2 * (p.getX(i) / w) * sides * up);
  }
  g.computeVertexNormals();
  return paint(g.translate(x, y, z), color);
}

/** An invented two-door, faced along +z. Heights are measured from the body's origin. */
export class CarModel {
  readonly root = new Group();
  readonly shadow: Mesh;
  private shell = new Group();
  private wheels: Group[] = [];
  private tires: Mesh[] = [];
  private tail: MeshBasicMaterial;
  private dents: Dents;
  private spin = [0, 0, 0, 0];
  private roll = 0;
  private pitch = 0;
  private up = new Vector3();
  private flat = new Quaternion();

  constructor() {
    const body = mergeGeometries([
      slab(BODY, 1.8, 0.34, 4.3, -0.13, 0),
      slab(BODY, 1.78, 0.2, 1.5, 0.14, 1.38, { front: 0.12, sides: 0.05 }), // hood
      slab(BODY, 1.78, 0.2, 0.85, 0.14, -1.7, { back: 0.08, sides: 0.05 }), // trunk
      slab(BODY, 1.8, 0.2, 2.1, 0.14, -0.3),
      slab(STRIPE, 1.81, 0.05, 4.31, -0.02, 0),
      slab(GLASS, 1.62, 0.42, 2.15, 0.45, -0.3, { front: 0.62, back: 0.42, sides: 0.13 }),
      slab(BODY, 1.38, 0.06, 1.14, 0.69, -0.4, { front: 0.05, back: 0.05 }),
      slab(TRIM, 1.84, 0.16, 0.16, -0.22, 2.13),
      slab(TRIM, 1.84, 0.16, 0.16, -0.22, -2.13),
      slab(TRIM, 0.9, 0.14, 0.04, 0.0, 2.15),
      ...[-1, 1].flatMap((s) => [
        slab(0xfff4d0, 0.34, 0.15, 0.05, 0.02, 2.15, {}, s * 0.68),
        slab(BODY, 0.2, 0.12, 0.12, 0.34, 0.55, {}, s * 0.92),
      ]),
    ]);
    const paintwork = new Mesh(body, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    paintwork.receiveShadow = true;
    this.tail = new MeshBasicMaterial({ color: 0x6b1712 });
    const lamps = new Mesh(
      mergeGeometries([-1, 1].map((s) => new BoxGeometry(0.42, 0.13, 0.05).translate(s * 0.62, 0.03, -HALF_LENGTH))),
      this.tail,
    );
    this.dents = new Dents([paintwork.geometry, lamps.geometry]);
    this.shell.add(paintwork, lamps);
    this.root.add(this.shell);

    const tire = mergeGeometries([
      paint(new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.24, 16), 0x17181a),
      paint(new CylinderGeometry(0.2, 0.2, 0.26, 8), 0xa9adb1),
      paint(new BoxGeometry(0.34, 0.27, 0.07), 0x5e6266), // spoke, so you can see it turn
    ]).rotateZ(Math.PI / 2);
    const rubber = new MeshLambertMaterial({ vertexColors: true });
    for (const w of WHEELS) {
      const hub = new Group();
      hub.position.set(w.x, 0, w.z);
      const mesh = new Mesh(tire, rubber);
      hub.add(mesh);
      this.root.add(hub);
      this.wheels.push(hub);
      this.tires.push(mesh);
    }
    this.shadow = new Mesh(
      new PlaneGeometry(2.7, 5.3).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: softRectangle(), transparent: true, depthWrite: false }),
    );
  }

  /** Bends the bodywork where it was hit. */
  crumple(impact: Impact, car: Car): void {
    this.flat.copy(car.rotation).invert();
    this.dents.hit(
      this.up.copy(impact.point).sub(car.position).applyQuaternion(this.flat),
      new Vector3().copy(impact.direction).applyQuaternion(this.flat), impact.strength, impact.spread,
    );
  }

  repair(): void {
    this.dents.repair();
  }

  /** at and turn are smoothed between physics ticks; ground is the height below the car. */
  update(car: Car, at: Vector3, turn: Quaternion, ground: number, dt: number): void {
    this.root.position.copy(at);
    this.root.quaternion.copy(turn);

    // The springs lean the body a little; this exaggerates it so weight shifts are easy to read.
    const settled = car.wheelsDown > 2 ? 1 : 0;
    this.roll = MathUtils.damp(this.roll, MathUtils.clamp(car.sideForce * 0.0062, -0.1, 0.1) * settled, 8, dt);
    this.pitch = MathUtils.damp(this.pitch, MathUtils.clamp(-car.pushForce * 0.0052, -0.06, 0.06) * settled, 8, dt);
    this.shell.rotation.set(this.pitch, 0, this.roll);

    WHEELS.forEach((w, i) => {
      const length = car.vehicle.wheelSuspensionLength(i) ?? 0.2;
      const hub = this.wheels[i]!;
      hub.position.y = MathUtils.damp(hub.position.y, -0.17 - length, 30, dt);
      if (w.front) hub.rotation.y = car.steering;
      // The rear wheels stop when locked and race when spun up.
      const surface = w.front ? car.speed : car.rearSpin;
      this.spin[i] = (this.spin[i]! + (surface / WHEEL_RADIUS) * dt) % (Math.PI * 2);
      this.tires[i]!.rotation.x = this.spin[i]!;
    });
    this.tail.color.setHex(car.braking ? 0xff3322 : 0x6b1712);

    this.up.set(0, 1, 0);
    this.flat.setFromAxisAngle(this.up, car.heading);
    this.shadow.quaternion.copy(this.flat);
    this.shadow.position.set(at.x, ground + 0.03, at.z);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.75 / (1 + Math.max(0, at.y - ground - RIDE) * 1.5);
  }
}

function softRectangle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(7px)';
  ctx.fillRect(13, 13, 38, 102);
  return new CanvasTexture(canvas);
}
