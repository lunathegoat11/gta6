import {
  AdditiveBlending, CircleGeometry, Color, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, Vector3, type Object3D,
} from 'three';
import type { Helicopter } from '../police/helicopter';

/** Draws one police helicopter: the body, spinning rotors, a searchlight and its lamps. */
export class HelicopterView {
  readonly group = new Group();
  private body = new Group();
  private disc: Mesh;
  private beam: Mesh<ConeGeometry, ShaderMaterial>;
  private pool: Mesh;
  private lamps: Mesh[];
  private time = 0;
  private eye = new Vector3();
  private down = new Vector3();
  private on = new Vector3();

  constructor(private copter: Helicopter, body: Object3D, private rotor: Object3D, private tail: Object3D) {
    this.rotor.position.set(0, 1.75, 0);
    this.tail.position.set(0.17, 0.9, -6.35);
    this.disc = new Mesh(new CircleGeometry(5.1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x0a0b0d, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide }));
    this.disc.position.y = 1.77;
    const lamp = (color: number, x: number, y: number, z: number) => {
      const m = new Mesh(new CircleGeometry(0.16, 10), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(6), side: DoubleSide }));
      m.position.set(x, y, z);
      return m;
    };
    this.lamps = [lamp(0xff2010, 0.95, -0.1, 0.4), lamp(0x2060ff, -0.95, -0.1, 0.4), lamp(0xffffff, 0, 1.5, -6.2)];
    this.lamps[0]!.rotation.y = this.lamps[1]!.rotation.y = Math.PI / 2;
    this.body.add(body, this.rotor, this.tail, this.disc, ...this.lamps);
    // The beam is brightest at the lamp and has soft sides.
    this.beam = new Mesh(new ConeGeometry(1, 1, 28, 1, true).translate(0, -0.5, 0), new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: 'varying float vDown; varying vec3 vN; varying vec3 vV; void main() { vDown = -position.y; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * vec3(normal.x, 0.0, normal.z)); vV = normalize(-p.xyz + vec3(1e-5)); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying float vDown; varying vec3 vN; varying vec3 vV; void main() { float side = pow(max(0.0001, abs(dot(normalize(vN + vec3(1e-5)), vV))), 2.2); gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * side * (0.13 * pow(max(0.0001, 1.0 - vDown), 1.4) + 0.025), 1.0); }',
    }));
    this.pool = new Mesh(new CircleGeometry(1, 40).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main() { float r = length(vUv); gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * 0.045 * (1.0 - smoothstep(0.55, 1.0, r)), 1.0); }',
    }));
    this.beam.renderOrder = this.pool.renderOrder = 5;
    this.beam.frustumCulled = false;
    this.group.add(this.body, this.beam, this.pool);
    this.group.visible = false;
  }

  /** at is where the searchlight points, ground the height there. */
  update(at: Vector3, ground: number, blend: number, dt: number): void {
    const { copter } = this;
    this.group.visible = copter.active;
    if (!copter.active) return;
    this.time += dt;
    const flying = copter.state === 'flying';
    this.body.position.lerpVectors(copter.previous, copter.position, blend);
    this.body.quaternion.slerpQuaternions(copter.previousTurn, copter.turn, blend);
    const speed = copter.state === 'wreck' ? 0 : 1;
    this.rotor.rotation.y += dt * 34 * speed;
    this.tail.rotation.x += dt * 52 * speed * (flying ? 1 : 0.2);
    this.disc.visible = speed > 0;
    const blink = this.time % 1.1;
    this.lamps.forEach((l, i) => { l.visible = speed > 0 && (i < 2 ? (Math.floor(this.time * 6) + i) % 2 === 0 : blink < 0.09); });
    const lit = flying && this.body.position.distanceTo(at) < 120;
    this.beam.visible = this.pool.visible = lit;
    if (!lit) return;
    this.eye.set(0, -0.95, 2.1).applyQuaternion(this.body.quaternion).add(this.body.position);
    // It never points quite still.
    this.on.set(at.x + Math.sin(this.time * 1.3) * 0.5, ground, at.z + Math.cos(this.time * 1.7) * 0.5);
    this.down.copy(this.eye).sub(this.on);
    const far = this.down.length();
    this.beam.position.copy(this.eye);
    this.beam.quaternion.setFromUnitVectors(UP, this.down.divideScalar(far));
    this.beam.scale.set(3.4, far, 3.4);
    this.pool.position.copy(this.on).y += 0.05;
    this.pool.scale.set(3.6, 1, 3.6);
  }
}
const UP = new Vector3(0, 1, 0);
