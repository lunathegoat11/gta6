import { BoxGeometry, BufferAttribute, CanvasTexture, Color, type BufferGeometry } from 'three';

export function paint(geometry: BufferGeometry, color: number): BufferGeometry {
  const c = new Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** A box whose top can be narrower than its base: front and back are how far each end leans in. */
export function slab(
  color: number, w: number, h: number, d: number, y: number, z: number,
  { front = 0, back = 0, sides = 0 } = {}, x = 0,
): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Full lean at the top edge, none at the bottom, in proportion to how far out the point is.
    const up = p.getY(i) / h + 0.5;
    const along = p.getZ(i) / d;
    p.setZ(i, p.getZ(i) - 2 * Math.abs(along) * (along > 0 ? front : -back) * up);
    p.setX(i, p.getX(i) - 2 * (p.getX(i) / w) * sides * up);
  }
  g.computeVertexNormals();
  return paint(g.translate(x, y, z), color);
}

/** A blurred patch to put under a car instead of a real shadow. */
export function softRectangle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(7px)';
  ctx.fillRect(13, 13, 38, 102);
  return new CanvasTexture(canvas);
}

/** A burnt patch on the road, darkest in the middle. */
export function scorch(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(3px)';
  for (let i = 0; i < 60; i++) {
    const angle = i * 2.4 + Math.sin(i * 7.3);
    const far = 5 + (i / 60) * 44;
    ctx.fillStyle = `rgb(0 0 0 / ${38 - far * 0.55}%)`;
    ctx.beginPath();
    ctx.ellipse(64 + Math.cos(angle) * far, 64 + Math.sin(angle) * far, 9 + 6 * Math.abs(Math.sin(i * 3.1)), 7, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  return new CanvasTexture(canvas);
}
