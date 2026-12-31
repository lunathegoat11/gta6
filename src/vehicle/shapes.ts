import { BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function paint(geometry: BufferGeometry, color: number): BufferGeometry {
  const c = new Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A box whose top can be narrower than its base: front and back are how far each end leans in.
 * piece is the size it is cut into, for bodywork that has to bend.
 */
export function slab(
  color: number, w: number, h: number, d: number, y: number, z: number,
  { front = 0, back = 0, sides = 0 } = {}, x = 0, piece = Infinity,
): BufferGeometry {
  const pieces = (size: number) => Math.max(1, Math.round(size / piece));
  const g = new BoxGeometry(w, h, d, pieces(w), pieces(h), pieces(d));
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

export function wheelShape(radius: number, sides = 16): BufferGeometry {
  return mergeGeometries([
    paint(new CylinderGeometry(radius, radius, 0.24, sides), 0x17181a),
    paint(new CylinderGeometry(0.2, 0.2, 0.26, 8), 0xa9adb1),
    paint(new BoxGeometry(0.34, 0.27, 0.07), 0x5e6266), // spoke, so you can see it turn
  ]).rotateZ(Math.PI / 2);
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
