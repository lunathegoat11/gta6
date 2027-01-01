import type { Vector3 } from 'three';
import type { Police } from '../police/police';
import { drawBlip, drawCity, drawRoute, type Blip } from './cityMap';

const WIDE = 250;
const TALL = 164;
const INSET = 13; // pixels from the edge at which far things are pinned

/** The small map in the corner. Up is where the camera looks. */
export class Radar {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private time = 0;
  /** Metres from the middle to the top; further when driving fast. */
  private reach = 60;

  constructor(root: HTMLElement) {
    const scale = Math.min(2, window.devicePixelRatio);
    this.canvas.className = 'radar';
    this.canvas.width = WIDE * scale;
    this.canvas.height = TALL * scale;
    this.canvas.setAttribute('aria-hidden', 'true');
    root.append(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(scale, scale);
  }

  /** yaw is the camera's; heading the player's own. speed is in metres per second. */
  draw(at: Vector3, yaw: number, heading: number, speed: number, police: Police, blips: readonly Blip[], way: readonly { x: number; z: number }[], dt: number): void {
    this.time += dt;
    this.reach += (62 + Math.min(70, speed * 2.4) - this.reach) * Math.min(1, dt * 1.6);
    const { ctx } = this;
    const k = TALL / 2 / this.reach;
    // The player sits below the middle: what lies ahead matters more.
    const [cx, cy] = [WIDE / 2, TALL * 0.64];
    ctx.save();
    ctx.clearRect(0, 0, WIDE, TALL);
    ctx.beginPath();
    ctx.roundRect(0, 0, WIDE, TALL, 14);
    ctx.clip();
    ctx.fillStyle = '#2b2f3a';
    ctx.fillRect(0, 0, WIDE, TALL);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(yaw);
    ctx.scale(k, k);
    ctx.translate(-at.x, -at.z);
    drawCity(ctx);
    drawRoute(ctx, way, 4.2 / k);
    const { wanted } = police;
    if (wanted.searching) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      ctx.fillStyle = `rgb(255 60 90 / ${Math.round(20 + 12 * pulse)}%)`;
      ctx.strokeStyle = 'rgb(255 120 140 / 90%)';
      ctx.lineWidth = 2 / k;
      ctx.beginPath();
      ctx.arc(wanted.last.x, wanted.last.z, wanted.area, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    if (wanted.stars > 0) {
      // Hunted: the whole map turns red, more so the closer they are.
      const beat = 0.5 + 0.5 * Math.sin(this.time * 6);
      ctx.fillStyle = `rgb(255 30 70 / ${wanted.searching ? 12 : 14 + Math.round(10 * beat)}%)`;
      ctx.fillRect(0, 0, WIDE, TALL);
    }

    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const put = (b: Blip, size: number) => {
      const [dx, dz] = [(b.x - at.x) * k, (b.z - at.z) * k];
      let [x, y] = [dx * cos - dz * sin, dx * sin + dz * cos];
      const out = Math.max(x / (WIDE - cx - INSET), -x / (cx - INSET), y / (TALL - cy - INSET), -y / (cy - INSET), 1);
      if (out > 1 && b.near) return;
      [x, y] = [x / out, y / out];
      ctx.save();
      ctx.translate(cx + x, cy + y);
      drawBlip(ctx, b, out > 1 ? size * 0.82 : size);
      ctx.restore();
    };
    for (const b of blips) put(b, b.icon ? 19 : 15);
    if (police.stars > 0) {
      const red = Math.floor(this.time * 5) % 2 === 0;
      for (const c of police.cars) put({ x: c.position.x, z: c.position.z, color: red ? '#ff4a5e' : '#4a8dff', near: true }, 15);
      for (const o of police.officers) if (o.able) put({ x: o.body.feet.x, z: o.body.feet.z, color: '#9fc3ff', near: true }, 9);
      for (const h of police.helicopters) if (h.state === 'flying') put({ x: h.position.x, z: h.position.z, color: red ? '#ff4a5e' : '#4a8dff' }, 20);
    }
    // North stays on the rim.
    {
      const [nx, ny] = [sin, -cos];
      const out = Math.max(Math.abs(nx) / (nx > 0 ? WIDE - cx - 11 : cx - 11), Math.abs(ny) / (ny > 0 ? TALL - cy - 11 : cy - 11));
      ctx.fillStyle = 'rgb(12 14 20 / 82%)';
      ctx.beginPath();
      ctx.arc(cx + nx / out, cy + ny / out, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '800 10px Archivo, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', cx + nx / out, cy + ny / out + 0.5);
    }
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgb(12 14 20 / 82%)';
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(yaw - heading + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.2, 5.6);
    ctx.lineTo(0, 2.8);
    ctx.lineTo(-5.2, 5.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
