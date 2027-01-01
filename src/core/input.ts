import { Vector2 } from 'three';
import { TOUCH } from './device';

const KEYS = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyH', 'KeyR', 'KeyT', 'Space', 'ShiftLeft', 'ShiftRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyO', 'KeyN', 'KeyJ', 'Enter', 'KeyM', 'KeyX', 'Tab', 'KeyP', 'KeyC', 'KeyV', 'KeyG', 'Escape', 'Backspace',
] as const;
/** Asking about a key that isn't in the list above is a type error, not a key that never works. */
export type GameKey = (typeof KEYS)[number];
const GAME_KEYS = new Set<string>(KEYS);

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
  private clicked = false;
  /** The stick under a thumb, from -1 to 1 each way; run when it is pushed past its edge. */
  readonly stick = { x: 0, y: 0, run: false };

  /** For buttons on the glass: as if the key went down or came up. */
  hold(code: GameKey, on: boolean): void {
    if (on) {
      this.held.add(code);
      this.pressed.add(code);
    } else this.held.delete(code);
  }

  press(code: GameKey): void {
    this.pressed.add(code);
  }

  fire(on: boolean): void {
    if (on) this.clicked = true;
    this.trigger = on;
  }

  turnBy(x: number, y: number): void {
    this.look.x += x;
    this.look.y += y;
  }

  /** Mouse buttons held while the game has the mouse. */
  trigger = false;
  sights = false;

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
      this.dragging = this.trigger = this.sights = false;
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.locked || TOUCH) return;
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
    });
    // Pointer events only report the first button that goes down, and one aims with one and fires with the other.
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.clicked = this.trigger = true;
      if (e.button === 2) this.sights = true;
    });
    window.addEventListener('pointerup', () => (this.dragging = false));
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.trigger = false;
      if (e.button === 2) this.sights = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.trigger = this.sights = false;
      if (!this.locked && !this.letGo) this.escaped = true; // the browser keeps the Escape key itself
      this.letGo = false;
    });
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

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** The player pressed Escape while the game had the mouse. */
  private escaped = false;
  private letGo = false;
  takeEscape(): boolean {
    const e = this.escaped;
    this.escaped = false;
    return e;
  }

  /** Gives the mouse back, for menus. */
  release(): void {
    if (!this.locked) return;
    this.letGo = true;
    document.exitPointerLock();
  }

  /** Takes the mouse. Browsers allow it only right after a click or a key. */
  async capture(): Promise<void> {
    if (TOUCH) return;
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // Refused (embedded page, or just after Esc). Dragging still turns the camera.
    }
  }

  down(...codes: GameKey[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  /** +1, 0 or -1 from two opposing sets of keys. */
  axis(plus: GameKey[], minus: GameKey[]): number {
    return Number(this.down(...plus)) - Number(this.down(...minus));
  }

  get right(): number {
    return this.stick.x || this.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
  }
  get forward(): number {
    return this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) || this.stick.y;
  }
  get fast(): boolean {
    return this.stick.run || this.down('ShiftLeft', 'ShiftRight');
  }

  /** True once per key press, even if the key was released before this frame. */
  takePress(code: GameKey): boolean {
    return this.pressed.delete(code);
  }
  /** True once per click while the game has the mouse. The click that hands it over doesn't count. */
  takeClick(): boolean {
    const c = this.clicked;
    this.clicked = false;
    return c;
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
    this.clicked = false;
  }
}
