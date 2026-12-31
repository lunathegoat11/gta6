import { CanvasTexture, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { Random } from '../world/random';

/** Splats kept on the ground. The oldest is taken when a new one needs room. */
export const SPLATS = 90;

/** A red blob with a few droplets around it, drawn once. Stylized on purpose: bright, flat, no gore detail. */
export function bloodTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const rnd = new Random(77);
  ctx.filter = 'blur(1.5px)';
  const blob = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const k = r * (0.7 + rnd.next() * 0.45);
      const px = x + Math.cos(a) * k;
      const py = y + Math.sin(a) * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };
  blob(64, 64, 38, '#7d0b10');
  blob(64, 64, 30, '#b3141b');
  for (let i = 0; i < 12; i++) {
    const a = rnd.next() * Math.PI * 2;
    const d = 36 + rnd.next() * 20;
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2.5 + rnd.next() * 4, '#a1101a');
  }
  const texture = new CanvasTexture(canvas);
  return texture;
}

/** Pooled blood on the ground. One instanced draw call for every splat. */
export class Blood {
  readonly mesh: InstancedMesh;
  private next = 0;
  private rnd = new Random(2025);
  private matrix = new Matrix4();
  private turn = new Quaternion();
  private at = new Vector3();
  private scale = new Vector3();
  private up = new Vector3(0, 1, 0);

  constructor() {
    this.mesh = new InstancedMesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        map: bloodTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      }),
      SPLATS,
    );
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    const none = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SPLATS; i++) this.mesh.setMatrixAt(i, none);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A splat on the ground under at. size 1 is about a metre across. */
  splat(at: Vector3, size: number): void {
    this.at.set(at.x, at.y + 0.03, at.z);
    this.turn.setFromAxisAngle(this.up, this.rnd.next() * Math.PI * 2);
    const s = size * this.rnd.range(0.8, 1.25);
    this.scale.set(s, 1, s * this.rnd.range(0.75, 1.1));
    this.matrix.compose(this.at, this.turn, this.scale);
    this.mesh.setMatrixAt(this.next, this.matrix);
    this.next = (this.next + 1) % SPLATS;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
