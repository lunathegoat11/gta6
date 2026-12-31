import { Vector2 } from 'three';

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyH', 'KeyR', 'Space', 'ShiftLeft', 'ShiftRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

/**
 * Keyboard and mouse state. Clicking captures the mouse; dragging works as a
 * fallback where the browser refuses to capture it.
 */
export class Input {
  private held = new Set<string>();
  private pressed = new Set<string>();
  private look = new Vector2();
  private scroll = 0;
  private dragging = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      // macOS drops keyup events while Cmd is held, which would leave keys stuck down.
      if (e.metaKey || e.ctrlKey || e.altKey) return this.held.clear();
      if (!GAME_KEYS.has(e.code)) return;
      e.preventDefault();
      this.held.add(e.code);
      if (!e.repeat) this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => {
      this.held.clear();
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
      if (!this.locked) void this.capture();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.locked && !this.dragging) return;
      this.look.x += e.movementX;
      this.look.y += e.movementY;
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.scroll += e.deltaY;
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

  down(...codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  /** +1, 0 or -1 from two opposing sets of keys. */
  axis(plus: string[], minus: string[]): number {
    return Number(this.down(...plus)) - Number(this.down(...minus));
  }

  get right(): number {
    return this.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
  }
  get forward(): number {
    return this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  }
  get fast(): boolean {
    return this.down('ShiftLeft', 'ShiftRight');
  }

  /** True once per key press, even if the key was released before this frame. */
  takePress(code: string): boolean {
    return this.pressed.delete(code);
  }
  takeLook(out: Vector2): Vector2 {
    out.copy(this.look);
    this.look.set(0, 0);
    return out;
  }
  takeScroll(): number {
    const s = this.scroll;
    this.scroll = 0;
    return s;
  }
  /** Drops presses nobody used, so they don't fire later. */
  endFrame(): void {
    this.pressed.clear();
  }
}
