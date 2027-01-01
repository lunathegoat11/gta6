import { BufferAttribute, Color, MathUtils, Matrix4, Vector3, type BufferGeometry } from 'three';
import { PANEL, PANELS, type Bodywork } from './bodywork';

/*
 * How a car gives way. Sheet metal doesn't dent like clay: it is pushed flat against whatever it hits, and the metal
 * behind folds into sharp creases. The ends of a car are made to crumple, the cabin is made not to. Lids and bumpers
 * are panels of their own: they fold in the middle, hang by one corner, or fall off.
 */

const CREASE = Math.cos(MathUtils.degToRad(24)); // edges sharper than this stay sharp
const FOLD = 0.3; // metres from one crease to the next
const ENDS = 0.74; // metres the nose or the tail can be shortened
const SIDES = 0.27;
const ROOF = 0.24;

/** How far metal gives when a car loses this much speed in one crash: 1 cm at a walk, 15 at 20 mph, half a metre at 35. */
const crushAt = (speed: number): number => Math.min(ENDS, 0.006 * speed + 0.0029 * Math.max(0, speed - 1.8) ** 2);
/** Up and down in straight lines, from -1 to 1: folds, not waves. */
const fold = (t: number): number => 4 * Math.abs(t - Math.floor(t + 0.5)) - 1;
const smooth = MathUtils.smoothstep;

/** One of the meshes a car is made of, as it was when new and as it is now. */
interface Skin {
  geometry: BufferGeometry;
  home: Float32Array;
  panel: Uint8Array | null;
  index: ArrayLike<number>;
  /** Places after the dents, before panels swing. */
  bent: Float32Array;
  tint: Float32Array | null;
  fresh: { normal: Float32Array };
  /** The corners of triangles that meet at each point. */
  around: { start: Uint32Array; faces: Uint32Array };
  kind: 'paint' | 'trim' | 'glass';
}

/** A panel that came off: what it looks like, around its own middle. */
export interface Loose { geometry: BufferGeometry; kind: 'paint' | 'trim'; at: Vector3 }

/** The state of one panel. */
interface Hung { swing: number; tilt: number; gone: boolean }

const meetings = new WeakMap<ArrayLike<number>, Skin['around']>();
function around(index: ArrayLike<number>, count: number): Skin['around'] {
  let known = meetings.get(index);
  if (known) return known;
  const start = new Uint32Array(count + 1);
  for (let i = 0; i < index.length; i++) start[index[i]! + 1]!++;
  for (let i = 0; i < count; i++) start[i + 1]! += start[i]!;
  const next = start.slice();
  const faces = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) faces[next[index[i]!]!++] = Math.floor(i / 3);
  meetings.set(index, (known = { start, faces }));
  return known;
}

/** Damage to the bodywork of one car. */
export class Dents {
  /** What each front or rear corner has been through, for the wheels: front left, front right, rear left, rear right. */
  readonly corners = [0, 0, 0, 0];
  /** Panels that came off since the last look. */
  readonly loose: Loose[] = [];
  private skins: Skin[];
  private hung: Hung[] = Array.from({ length: PANELS }, () => ({ swing: 0, tilt: 0, gone: false }));
  /** How much shorter each end has become on the left and on the right. */
  private nose = [0, 0];
  private tail = [0, 0];
  private stale = false;
  private p = new Vector3();
  private o = new Vector3();
  private out = new Vector3();
  private bare = new Color();

  /** Takes over the geometries, which must be this car's own. */
  constructor(private work: Bodywork, parts: { paint: BufferGeometry; trim: BufferGeometry; glass: BufferGeometry | null }, color: number) {
    // Bare steel under this paint: what the paint's own color has to be multiplied by.
    const c = new Color(color);
    this.bare.setRGB(0.3 / Math.max(0.004, c.r), 0.31 / Math.max(0.004, c.g), 0.33 / Math.max(0.004, c.b));
    this.skins = (['paint', 'trim', 'glass'] as const).flatMap((kind) => {
      const geometry = parts[kind];
      if (!geometry) return [];
      const home = geometry.getAttribute('position').array as Float32Array;
      const normal = geometry.getAttribute('normal').array as Float32Array;
      const index = work[kind]!.getIndex()!.array;
      const skin: Skin = {
        geometry, home, kind, index, bent: home.slice(), panel: kind === 'glass' ? null : work.panels[kind],
        tint: geometry.hasAttribute('color') ? (geometry.getAttribute('color').array as Float32Array).slice() : null,
        fresh: { normal }, around: around(index, home.length / 3),
      };
      // Every corner gets a normal of its own, or a crease would be shaded as a soft wave.
      const corners = index.length;
      geometry.setIndex(null);
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners * 3), 3));
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(corners * 3), 3));
      if (skin.tint) geometry.setAttribute('color', new BufferAttribute(new Float32Array(corners * 3), 3));
      const uv = geometry.getAttribute('uv');
      if (uv) {
        const spread = new Float32Array(corners * 2);
        for (let i = 0; i < corners; i++) spread.set([uv.getX(index[i]!), uv.getY(index[i]!)], i * 2);
        geometry.setAttribute('uv', new BufferAttribute(spread, 2));
      }
      return [skin];
    });
    this.stale = true;
  }

  /**
   * point and direction are in the car's own frame, direction being the way the metal gets pushed. strength is the
   * speed lost, spread half the width of what was hit, and before what the same crash had taken already.
   */
  hit(point: Vector3, direction: Vector3, strength: number, spread: number, before = 0): void {
    const { frame } = this.work;
    const total = before + strength;
    const flat = Math.hypot(direction.x, direction.z);
    const above = direction.y < -0.75;
    const along = !above && flat > 0 && Math.abs(direction.z) / flat > 0.6;
    const way = this.o.copy(direction).clone();
    if (!above) way.setY(0);
    way.normalize();
    const most = above ? ROOF : along ? ENDS : SIDES;
    const crush = Math.min(most, crushAt(total)) - Math.min(most, crushAt(before));
    if (crush < 0.002) return;
    const reach = along ? Math.min(1.3, 0.5 + crush * 2.2) : 0.3 + crush * 1.3; // how deep the folding goes
    const soft = 0.22 + crush * 0.55; // how far to the side metal is dragged along
    const strain = Math.min(0.45, crush / reach);
    const ripple = (FOLD / 4) * Math.sqrt((1 / (1 - strain)) ** 2 - 1);
    const wide = Math.max(0, spread * 0.95);

    for (const skin of this.skins) {
      const { home, bent, tint, panel, kind } = skin;
      for (let i = 0; i < home.length; i += 3) {
        const own = panel ? panel[i / 3]! : PANEL.shell;
        if (this.hung[own]!.gone) continue;
        const [hx, hy, hz] = [home[i]!, home[i + 1]!, home[i + 2]!];
        this.p.set(bent[i]!, bent[i + 1]!, bent[i + 2]!);
        this.out.copy(this.p).sub(point);
        const s = this.out.dot(way);
        if (s > reach) continue;
        this.out.addScaledVector(way, -s);
        const aside = Math.max(0, Math.hypot(this.out.x, this.out.z) - wide) / soft;
        const tall = Math.max(0, Math.abs(this.out.y) - (along ? 0.42 : 0.25)) / 0.5;
        if (aside >= 1 || tall >= 1) continue;
        const held = (1 - smooth(aside, 0, 1)) * (1 - smooth(tall, 0, 1));
        const give = this.give(hx, hy, hz, along, above);
        const share = s < 0 ? 1 : 1 - s / reach;
        // Lids fold as a whole, further down.
        const lid = along && (own === PANEL.hood || own === PANEL.trunk);
        if (!lid) this.p.addScaledVector(way, (crush * share + Math.max(0, Math.min(crush, -s))) * held * give);

        // The metal that no longer fits folds outward and inward, in straight creases that don't quite line up.
        const t = along ? hz / FOLD + 0.32 * fold(hy * 1.9 + 0.2) + 0.27 * fold(hx * 1.3 + 0.4)
          : hz / 1.15 + 0.55 * fold(hy * 0.9 + 0.3) + 0.2;
        // Doors are wide and braced: a few long creases, where the ends of a car fold up like a bellows.
        const crease = along || above ? fold(t) * 0.75 + fold(t * 0.43 + hy * 1.1 + hx * 0.7) * 0.45 : fold(t) * 0.42 - 0.3 * (1 - Math.min(1, Math.abs(hy - point.y - 0.06) / 0.09));
        const top = Math.max(0, (hy - frame.belt + 0.22) / 0.22);
        const side = Math.abs(hx / frame.half) ** 3;
        const end = Math.max(0, Math.abs(hz) - frame.end + 0.3) * 1.5;
        const size = Math.hypot(side, top, end) || 1;
        const deep = ripple * crease * held * Math.sqrt(share) * give * (lid ? 0.35 : 1) * (kind === 'glass' ? 0 : 1);
        this.p.x += (Math.sign(hx) * side * deep) / size;
        this.p.y += (top * deep) / size;
        this.p.z += (Math.sign(hz) * end * deep) / size;

        const limit = this.limit(hx, hy, hz, along, above);
        this.p.x -= hx;
        this.p.y -= hy;
        this.p.z -= hz;
        this.p.clampLength(0, limit);
        bent[i] = hx + this.p.x;
        bent[i + 1] = hy + this.p.y;
        bent[i + 2] = hz + this.p.z;
        if (tint) this.scratch(skin, i, held * give, s, strength, crease);
      }
    }
    if (along) this.shorten(point, way, crush, wide, soft);
    this.shake(point, way, total, along, above, wide);
    this.stale = true;
  }

  /** How willingly the bodywork gives way at a place: 1 at the ends, next to nothing around the cabin. */
  private give(x: number, y: number, z: number, along: boolean, above: boolean): number {
    const { cabin: [back, front], belt } = this.work.frame;
    const inside = Math.min(smooth(z, back - 0.1, back + 0.35), 1 - smooth(z, front - 0.35, front + 0.1));
    const pillars = smooth(y, belt - 0.04, belt + 0.1);
    if (above) return 0.35 + 0.65 * pillars;
    if (along) return 1 - inside * 0.93;
    return 1 - inside * (0.2 + 0.55 * pillars) - 0.1 * Number(Math.abs(x) < 0.3);
  }

  /** How far a place may ever move. */
  private limit(_x: number, y: number, z: number, along: boolean, above: boolean): number {
    const { cabin: [back, front], belt, end } = this.work.frame;
    const ahead = z > 0 ? (z - front) / Math.max(0.2, end - front) : (back - z) / Math.max(0.2, end + back);
    const zone = MathUtils.clamp(ahead, 0, 1);
    if (above) return y > belt ? ROOF + 0.06 : 0.16 + zone * 0.1;
    return Math.max(along ? 0.05 : SIDES + 0.05, (ENDS + 0.1) * Math.sqrt(zone));
  }

  /** Scratches down to the steel where something touched, dirt in the folds, and broken lamps. */
  private scratch(skin: Skin, i: number, held: number, s: number, strength: number, crease: number): void {
    const tint = skin.tint!;
    const [r, g, b] = [tint[i]!, tint[i + 1]!, tint[i + 2]!];
    const { home } = skin;
    if (skin.kind === 'trim') {
      const lens = strength > 3.5 && held > 0.3 && s < 0.35 && (r > 0.8 || (r > 0.08 && g < 0.02));
      const dull = lens ? 0.07 + 0.1 * Math.abs(crease) : 1 - 0.3 * held;
      for (let k = 0; k < 3; k++) tint[i + k]! *= dull;
      return;
    }
    if (r < 0.1) return; // already dark inside
    // Along the flanks things scrape lengthwise.
    const flank = Math.abs(home[i + 2]!) < this.work.frame.end - 0.5;
    const streak = flank ? fold(home[i + 1]! * 7.3) - 0.35 : fold(home[i + 1]! * 9 + home[i + 2]! * 1.7 + home[i]! * 2.3) + 0.6 * fold(home[i + 1]! * 23 + home[i + 2]! * 5);
    const rub = held * (1 - smooth(s, 0.02, 0.2)) * smooth(streak + strength * 0.05, 0.25, 0.8) * Math.min(0.85, strength * 0.09);
    const dirt = 1 - 0.42 * held * smooth(-crease, 0.1, 1) * Math.min(1, strength / 9);
    tint[i] = MathUtils.lerp(r, this.bare.r, rub) * dirt;
    tint[i + 1] = MathUtils.lerp(g, this.bare.g, rub) * dirt;
    tint[i + 2] = MathUtils.lerp(b, this.bare.b, rub) * dirt;
  }

  /** An end of the car got shorter: its lid has to fold, and the wheels there may be pushed out of line. */
  private shorten(point: Vector3, way: Vector3, crush: number, wide: number, soft: number): void {
    const front = way.z < 0;
    const end = front ? this.nose : this.tail;
    [1, -1].forEach((side, i) => {
      const held = 1 - smooth(Math.max(0, Math.abs(side * 0.6 - point.x) - wide) / (soft + 0.45), 0, 1);
      end[i] = Math.min(0.52, end[i]! + crush * held * 0.85);
      this.corners[(front ? 0 : 2) + i] = Math.max(this.corners[(front ? 0 : 2) + i]!, end[i]!);
    });
  }

  /** What a knock does to everything that hangs on hinges, clips and bolts. */
  private shake(point: Vector3, way: Vector3, total: number, along: boolean, above: boolean, wide: number): void {
    const { hung, work: { frame } } = this;
    if (along) {
      const front = way.z < 0;
      const bumper = front ? PANEL.front : PANEL.rear;
      const side = Math.abs(point.x) < 0.12 ? (frame.end * 7.3) % 1 > 0.5 ? 1 : -1 : Math.sign(point.x);
      const b = hung[bumper]!;
      if (total > 13.5 || (total > 7 && b.swing !== 0)) this.drop(bumper);
      else if (total > 6) b.swing = side * MathUtils.clamp((total - 4) * 0.035, 0.07, 0.26);
      if (front && total > 11) for (const d of frame.doors) hung[d.panel]!.swing = Math.max(hung[d.panel]!.swing, 0.02 + (total - 11) * 0.008);
      return;
    }
    if (above) return;
    for (const d of frame.doors) {
      if (Math.sign(point.x) !== d.side || Math.abs(point.z - d.hinge + 0.5) > 0.8 + wide) continue;
      const door = hung[d.panel]!;
      if (total > 15 && door.swing > 0.1) this.drop(d.panel);
      else if (total > 7) door.swing = Math.min(0.5, door.swing + (total - 6) * 0.03);
    }
    for (const [i, side] of [[0, 1], [1, -1]] as const) {
      if (Math.sign(point.x) === side && total > 4 && point.z > -0.3) {
        this.drop(i ? PANEL.mirrorR : PANEL.mirrorL);
        if (Math.abs(Math.abs(point.z) - frame.axle) < 0.5) this.corners[(point.z > 0 ? 0 : 2) + i] = Math.max(0.2, this.corners[(point.z > 0 ? 0 : 2) + i]!);
      }
    }
  }

  /** It blew up: lids and doors fly open from the inside. */
  burst(): void {
    for (const d of this.work.frame.doors) this.hung[d.panel]!.swing = 0.75;
    this.hung[PANEL.trunk]!.tilt = 0.9;
    this.drop(PANEL.hood);
    this.drop(PANEL.front);
    this.stale = true;
  }

  /** A panel comes off. Its shape goes to whoever throws it on the road. */
  private drop(panel: number): void {
    const h = this.hung[panel]!;
    if (h.gone || !this.work.panels.paint.includes(panel)) return;
    this.pose();
    for (const skin of this.skins) {
      if (!skin.panel || skin.kind === 'glass') continue;
      const corners: number[] = [];
      for (let i = 0; i < skin.index.length; i++) if (skin.panel[skin.index[i]!] === panel) corners.push(i);
      if (!corners.length) continue;
      const geometry = skin.geometry.clone();
      for (const name of ['position', 'normal', 'color']) {
        const from = skin.geometry.getAttribute(name).array;
        const to = new Float32Array(corners.length * 3);
        corners.forEach((c, k) => { for (let n = 0; n < 3; n++) to[k * 3 + n] = from[c * 3 + n]!; });
        geometry.setAttribute(name, new BufferAttribute(to, 3));
      }
      geometry.computeBoundingBox();
      const at = this.loose.length && skin.kind === 'trim' ? this.loose[this.loose.length - 1]!.at.clone() : geometry.boundingBox!.getCenter(new Vector3());
      geometry.translate(-at.x, -at.y, -at.z);
      geometry.computeBoundingSphere();
      this.loose.push({ geometry, kind: skin.kind, at });
    }
    h.gone = true;
    this.stale = true;
  }

  /** Where each panel hangs now, as a movement of its points. Panels nothing has happened to have none. */
  private swings(): (Matrix4 | null)[] {
    const { frame } = this.work;
    return this.hung.map(({ swing, tilt, gone }, panel) => {
      if (gone) return null;
      const about = (x: number, y: number, z: number, turn: Matrix4) => new Matrix4().makeTranslation(x, y, z).multiply(turn).multiply(new Matrix4().makeTranslation(-x, -y, -z));
      if ((panel === PANEL.front || panel === PANEL.rear) && swing) {
        // Held by the far corner, the near one on its way to the road.
        const z = panel === PANEL.front ? frame.end : -frame.end;
        return about(-Math.sign(swing) * 0.75, 0.52, z, new Matrix4().makeRotationZ(-swing))
          .premultiply(new Matrix4().makeTranslation(0, -0.02, Math.sign(z) * 0.05));
      }
      const door = frame.doors.find((d) => d.panel === panel);
      if (door && swing) return about(door.side * frame.half, 0, door.hinge, new Matrix4().makeRotationY(door.side * -swing));
      if (panel === PANEL.trunk && frame.trunk && tilt) return about(0, frame.belt, frame.trunk.to, new Matrix4().makeRotationX(tilt));
      return null;
    });
  }

  /** Hood and trunk: the far edge comes closer to the hinge, so the lid folds up in the middle and lifts off its lock. */
  private lids(panel: number, home: Float32Array, i: number, p: Vector3): void {
    const { hood, trunk } = this.work.frame;
    const front = panel === PANEL.hood;
    const [hinge, lip] = front ? [hood.from, hood.to] : [trunk!.to, trunk!.from];
    const [left, right] = front ? this.nose : this.tail;
    const [x, z] = [home[i]!, home[i + 2]!];
    const c = MathUtils.lerp(right!, left!, smooth(x, -0.6, 0.6));
    if (c < 0.015) return;
    const length = Math.abs(lip - hinge);
    const t = MathUtils.clamp((z - hinge) / (lip - hinge), 0, 1);
    const peak = 0.47 + 0.05 * fold(x * 0.8);
    const tent = t < peak ? t / peak : (1 - t) / (1 - peak);
    const short = Math.min(c, length * 0.45);
    const high = Math.min(0.4, 0.62 * Math.sqrt((length / 2) ** 2 - ((length - short) / 2) ** 2));
    // Sheet metal stays straight between its folds, with a smaller crease on either side of the big one.
    const small = 0.16 * fold(t * 2.6 + x * 0.5) * (1 - Math.abs(2 * t - 1));
    p.y += high * (tent + small) + t * Math.min(0.09, c * 0.35);
    p.z -= Math.sign(lip - hinge) * short * t;
  }

  /** Puts every point where it belongs by now. */
  private pose(): void {
    if (!this.stale) return;
    this.stale = false;
    const { p, hung } = this;
    const swings = this.swings();
    for (const skin of this.skins) {
      const { home, bent, index, panel, tint, geometry, fresh, around: near } = skin;
      const count = home.length / 3;
      const now = new Float32Array(home.length);
      const moved = new Uint8Array(count);
      for (let v = 0, i = 0; v < count; v++, i += 3) {
        const own = panel ? panel[v]! : PANEL.shell;
        p.set(bent[i]!, bent[i + 1]!, bent[i + 2]!);
        if (own === PANEL.hood || own === PANEL.trunk) this.lids(own, home, i, p);
        const swing = swings[own];
        if (swing) p.applyMatrix4(swing);
        if (hung[own]!.gone) p.set(0, 0.5, 0); // nothing left to see
        p.toArray(now, i);
        moved[v] = Math.abs(p.x - home[i]!) + Math.abs(p.y - home[i + 1]!) + Math.abs(p.z - home[i + 2]!) > 0.006 ? 1 : 0;
      }
      const faces = index.length / 3;
      const flat = new Float32Array(faces * 3);
      const [ab, ac] = [this.o, this.out];
      for (let f = 0; f < faces; f++) {
        const [a, b, c] = [index[f * 3]! * 3, index[f * 3 + 1]! * 3, index[f * 3 + 2]! * 3];
        ab.set(now[b]! - now[a]!, now[b + 1]! - now[a + 1]!, now[b + 2]! - now[a + 2]!);
        ac.set(now[c]! - now[a]!, now[c + 1]! - now[a + 1]!, now[c + 2]! - now[a + 2]!);
        ab.cross(ac).normalize().toArray(flat, f * 3);
      }
      const position = geometry.getAttribute('position') as BufferAttribute;
      const normal = geometry.getAttribute('normal') as BufferAttribute;
      const color = tint ? (geometry.getAttribute('color') as BufferAttribute) : null;
      for (let k = 0; k < index.length; k++) {
        const v = index[k]!;
        const f = Math.floor(k / 3) * 3;
        for (let n = 0; n < 3; n++) position.array[k * 3 + n] = now[v * 3 + n]!;
        if (color) for (let n = 0; n < 3; n++) color.array[k * 3 + n] = tint![v * 3 + n]!;
        if (!moved[index[f]!] && !moved[index[f + 1]!] && !moved[index[f + 2]!]) {
          for (let n = 0; n < 3; n++) normal.array[k * 3 + n] = fresh.normal[v * 3 + n]!;
          continue;
        }
        p.set(0, 0, 0);
        const [x, y, z] = [flat[f]!, flat[f + 1]!, flat[f + 2]!];
        for (let m = near.start[v]!; m < near.start[v + 1]!; m++) {
          const g = near.faces[m]! * 3;
          if (flat[g]! * x + flat[g + 1]! * y + flat[g + 2]! * z < CREASE) continue;
          p.x += flat[g]!;
          p.y += flat[g + 1]!;
          p.z += flat[g + 2]!;
        }
        if (p.lengthSq() < 1e-6) p.set(x, y, z || 1e-3);
        p.normalize().toArray(normal.array, k * 3);
      }
      position.needsUpdate = normal.needsUpdate = true;
      if (color) color.needsUpdate = true;
      geometry.computeBoundingSphere();
    }
  }

  /** Brings the drawn shape up to date. Once a frame is enough, however many hits there were. */
  smooth(): void {
    this.pose();
  }
}
