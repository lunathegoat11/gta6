import type { Vector3 } from 'three';
import type { Police } from '../police/police';
import { AVENUE, BLOCK_X, BLOCK_Z, STREET } from '../world/grid';
import { BRIDGE, BROOKLYN, HIGHWAY, PIER, RIVER } from '../world/places';

const SIZE = 188;
const REACH = 95; // metres from the middle to the edge

/** A round map in the corner. Up is where the camera looks. */
export class Radar {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private time = 0;

  constructor(root: HTMLElement) {
    const scale = Math.min(2, window.devicePixelRatio);
    this.canvas.className = 'radar';
    this.canvas.width = this.canvas.height = SIZE * scale;
    this.canvas.setAttribute('aria-hidden', 'true');
    root.append(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(scale, scale);
  }

  /** yaw is the camera's; heading the player's own. marks are places worth finding. */
  draw(at: Vector3, yaw: number, heading: number, police: Police, marks: { x: number; z: number; color: string }[], dt: number): void {
    this.time += dt;
    const { ctx } = this;
    const k = SIZE / 2 / REACH;
    ctx.save();
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 20, 26, 0.84)';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.rotate(yaw);
    ctx.scale(k, k);
    ctx.translate(-at.x, -at.z);

    // Blocks lie on the roads, as in the city itself.
    ctx.fillStyle = '#59616c';
    ctx.fillRect(-400, -400, 1200, 800);
    for (let i = -2; i <= 1; i++) for (let j = -4; j <= 4; j++) {
      const [x, z] = [i * (BLOCK_X + AVENUE), j * (BLOCK_Z + STREET)];
      ctx.fillStyle = '#343b45';
      ctx.fillRect(x - BLOCK_X / 2, z - BLOCK_Z / 2, BLOCK_X, BLOCK_Z);
      ctx.fillStyle = '#20252c';
      for (const s of [-1, 1]) ctx.fillRect(x - BLOCK_X / 2 + 4.5, z + s * 13.5 - 10, BLOCK_X - 9, 20);
    }
    ctx.fillStyle = '#8a7442';
    ctx.fillRect(HIGHWAY.west, -400, HIGHWAY.east - HIGHWAY.west, 800);
    ctx.fillStyle = '#1d4258';
    ctx.fillRect(RIVER.west, -400, RIVER.east - RIVER.west, 800);
    ctx.fillStyle = '#59616c';
    ctx.fillRect(RIVER.west - 2, PIER.z - PIER.half, PIER.end - RIVER.west + 2, PIER.half * 2);
    ctx.fillStyle = '#343b45';
    for (const z of [-170, -102, -34, 42, 110]) ctx.fillRect(442, z, BROOKLYN.loop - 452, 58);
    ctx.fillRect(BROOKLYN.end - 8, -400, 300, 800);
    ctx.fillStyle = '#7d8794';
    ctx.fillRect(BRIDGE.up, BRIDGE.z - 6, BRIDGE.land - BRIDGE.up, 12);
    const { wanted } = police;
    if (wanted.searching) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
      ctx.fillStyle = `rgba(70, 130, 255, ${0.13 + 0.1 * pulse})`;
      ctx.strokeStyle = 'rgba(120, 170, 255, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(wanted.last.x, wanted.last.z, wanted.area, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const dot = (x: number, z: number, r: number, color: string) => {
      // Anything out of reach sits on the rim.
      const [dx, dz] = [x - at.x, z - at.z];
      const far = Math.hypot(dx, dz);
      const pull = Math.min(1, (REACH - 5) / Math.max(far, 0.01));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(at.x + dx * pull, at.z + dz * pull, r / k, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const m of marks) dot(m.x, m.z, 5.5, m.color);
    if (police.stars > 0) {
      const red = Math.floor(this.time * 5) % 2 === 0;
      for (const c of police.cars) dot(c.position.x, c.position.z, 5, red ? '#ff3b30' : '#3b82ff');
      for (const o of police.officers) if (o.able) dot(o.body.feet.x, o.body.feet.z, 3, o.swat ? '#ffffff' : '#8fb6ff');
      for (const h of police.helicopters) if (h.state === 'flying') {
        dot(h.position.x, h.position.z, 7.5, red ? '#ff3b30' : '#3b82ff');
        dot(h.position.x, h.position.z, 3.5, '#ffffff');
      }
    }
    ctx.translate(at.x, at.z);
    ctx.rotate(-heading);
    ctx.scale(1 / k, 1 / k);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#11151a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 8.5);
    ctx.lineTo(-6, -6);
    ctx.lineTo(0, -2.6);
    ctx.lineTo(6, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(8, 10, 13, 0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
