import { Vector3, type PerspectiveCamera } from 'three';

/** Somewhere to go: a place in the world, at the height the marker should float. */
export interface Way { at: Vector3; label: string; color: string }

const MOST = 4;
const RIM = 64; // pixels kept from the edges of the screen

/** Markers over people and places the player is looking for. Off screen they wait at the edge and point the way. */
export class Waypoints {
  private els: { box: HTMLElement; icon: HTMLElement; text: HTMLElement; shown: string }[];
  private p = new Vector3();

  constructor(root: HTMLElement) {
    this.els = Array.from({ length: MOST }, () => {
      const box = document.createElement('div');
      box.className = 'way';
      box.hidden = true;
      box.innerHTML = '<i></i><b></b>';
      root.append(box);
      return { box, icon: box.querySelector('i')!, text: box.querySelector('b')!, shown: '' };
    });
  }

  update(camera: PerspectiveCamera, from: Vector3, ways: readonly Way[], hidden: boolean): void {
    const [w, h] = [window.innerWidth, window.innerHeight];
    this.els.forEach((el, i) => {
      const way = hidden ? undefined : ways[i];
      if (el.box.hidden !== !way) el.box.hidden = !way;
      if (!way) return;
      const { p } = this;
      p.copy(way.at).applyMatrix4(camera.matrixWorldInverse);
      const behind = p.z > -0.1;
      p.copy(way.at).project(camera);
      let [x, y] = [p.x * w * 0.5, -p.y * h * 0.5];
      if (behind) [x, y] = [-x, Math.abs(y) + h];
      // Pulled in along the line to the middle, so that the edge it sits on is the way to turn.
      // The text along the bottom is left in peace.
      const [mx, my] = [w / 2 - RIM, h / 2 - (y > 0 ? Math.max(RIM, h * 0.25) : RIM)];
      const out = Math.max(Math.abs(x) / mx, Math.abs(y) / my);
      const off = out > 1;
      if (off) [x, y] = [x / out, y / out];
      el.box.style.transform = `translate(${Math.round(w / 2 + x)}px, ${Math.round(h / 2 + y)}px)`;
      el.icon.style.transform = off ? `rotate(${Math.round((Math.atan2(y, x) * 180) / Math.PI - 90)}deg)` : '';
      el.box.classList.toggle('off', off);
      const far = Math.round(Math.hypot(way.at.x - from.x, way.at.z - from.z));
      const shown = `${way.label}|${far}|${way.color}`;
      if (shown === el.shown) return;
      el.shown = shown;
      el.text.textContent = `${way.label}  ${far} m`;
      el.box.style.setProperty('--way', way.color);
    });
  }
}
