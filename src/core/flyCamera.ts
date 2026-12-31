import { Euler, MathUtils, Vector3, type PerspectiveCamera } from 'three';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);
const LIMIT = 220;

/**
 * Free camera. Clicking captures the mouse; dragging works as a fallback
 * where the browser refuses to capture it.
 */
export class FlyCamera {
  private keys = new Set<string>();
  private look: Euler;
  private velocity = new Vector3();
  private wish = new Vector3();
  private speed = 14;
  private dragging = false;

  constructor(private camera: PerspectiveCamera, private canvas: HTMLCanvasElement) {
    this.look = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');

    window.addEventListener('keydown', (e) => {
      // macOS drops keyup events while Cmd is held, which would leave keys stuck down.
      if (e.metaKey || e.ctrlKey || e.altKey) return this.keys.clear();
      if (!MOVE_KEYS.has(e.code)) return;
      this.keys.add(e.code);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = false;
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.locked) return;
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointerup', () => (this.dragging = false));
    canvas.addEventListener('pointercancel', () => (this.dragging = false));
    canvas.addEventListener('click', () => {
      if (!this.locked) this.capture();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.locked || this.dragging) this.turn(e.movementX, e.movementY);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.speed = MathUtils.clamp(this.speed * Math.exp(-e.deltaY * 0.001), 2, 60);
      },
      { passive: false },
    );
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  private async capture(): Promise<void> {
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // Refused (embedded page, or just after Esc). Dragging still turns the camera.
    }
  }

  private turn(dx: number, dy: number): void {
    const limit = Math.PI / 2 - 0.01;
    this.look.y -= dx * 0.0022;
    this.look.x = MathUtils.clamp(this.look.x - dy * 0.0022, -limit, limit);
    this.camera.quaternion.setFromEuler(this.look);
  }

  private axis(plus: string, minus: string): number {
    return Number(this.keys.has(plus)) - Number(this.keys.has(minus));
  }

  update(dt: number): void {
    this.wish
      .set(this.axis('KeyD', 'KeyA'), 0, this.axis('KeyS', 'KeyW'))
      .applyQuaternion(this.camera.quaternion);
    this.wish.y += this.axis('KeyE', 'KeyQ');
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (this.wish.lengthSq() > 0) this.wish.normalize().multiplyScalar(this.speed * (fast ? 3 : 1));

    // Exponential smoothing keeps the feel the same at any frame rate.
    this.velocity.lerp(this.wish, 1 - Math.exp(-10 * dt));
    const p = this.camera.position.addScaledVector(this.velocity, dt);
    p.x = MathUtils.clamp(p.x, -LIMIT, LIMIT);
    p.y = MathUtils.clamp(p.y, 0.6, 160);
    p.z = MathUtils.clamp(p.z, -LIMIT, LIMIT);
  }
}
