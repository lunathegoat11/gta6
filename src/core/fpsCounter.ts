import type { WebGLRenderer } from 'three';

/**
 * FPS is capped by the display, so CPU time per frame is shown too:
 * it tells how much of the 16.7 ms budget is still free.
 */
export class FpsCounter {
  private el = document.createElement('div');
  private frames: number[] = [];
  private cpu = 0;
  private lastPaint = 0;

  constructor(root: HTMLElement, private renderer: WebGLRenderer) {
    this.el.className = 'fps';
    this.el.textContent = 'Measuring…';
    root.append(this.el);
  }

  show(on: boolean): void {
    this.el.hidden = !on;
  }

  /** Forget old samples, e.g. after the tab was in the background. */
  reset(): void {
    this.frames.length = 0;
    this.cpu = 0;
  }

  update(now: number, frameMs: number, cpuMs: number): void {
    this.frames.push(frameMs);
    if (this.frames.length > 120) this.frames.shift();
    this.cpu += (cpuMs - this.cpu) * 0.05;
    if (now - this.lastPaint < 250 || this.frames.length < 10) return;
    this.lastPaint = now;

    const total = this.frames.reduce((a, b) => a + b, 0);
    const fps = Math.round((1000 * this.frames.length) / total);
    const slowest = Math.max(...this.frames);
    const { calls, triangles } = this.renderer.info.render;
    this.el.dataset.level = fps >= 57 ? 'ok' : fps >= 40 ? 'low' : 'bad';
    this.el.innerHTML =
      `<b>${fps}</b> FPS<br>slowest frame ${slowest.toFixed(1)} ms<br>` +
      `CPU ${this.cpu.toFixed(1)} ms<br>${calls} draw calls<br>` +
      `${triangles.toLocaleString('en-US')} triangles`;
  }
}
