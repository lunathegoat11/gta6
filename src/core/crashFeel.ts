import type { PerspectiveCamera } from 'three';

const FADE = 1.5; // per second

/** Camera shake and a short slow-down on hard hits. Both follow how hard the hit was. */
export class CrashFeel {
  private trauma = 0;
  private time = 0;
  private freeze = 0;
  /** Extra field of view, degrees. */
  kick = 0;
  /** People who ask their system for less motion get a hint of shake and no slow-down. */
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  hit(strength: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, strength - 0.5) / 17);
    if (this.calm.matches) return;
    this.kick = Math.min(9, this.kick + strength * 0.35);
    if (strength > 8 && this.freeze <= 0) this.freeze = Math.min(0.09, strength * 0.0045);
  }

  /** How fast the world runs this frame. Give it real time. */
  timeScale(dt: number): number {
    this.kick *= Math.exp(-6 * dt);
    if (this.freeze <= 0) return 1;
    this.freeze -= dt;
    return 0.06;
  }

  /** Call after the camera has been placed for this frame. */
  apply(camera: PerspectiveCamera, dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - FADE * dt);
    if (this.trauma === 0) return;
    // Squared, so taps barely register and big hits throw the view around.
    const amount = this.trauma * this.trauma * (this.calm.matches ? 0.2 : 1);
    const wave = (speed: number, offset: number) => Math.sin(this.time * speed + offset) * Math.sin(this.time * speed * 0.61 + offset * 2);
    camera.position.x += 0.34 * amount * wave(71, 1);
    camera.position.y += 0.34 * amount * wave(83, 2);
    camera.rotateZ(0.07 * amount * wave(67, 3));
    camera.rotateX(0.03 * amount * wave(77, 4));
  }
}
