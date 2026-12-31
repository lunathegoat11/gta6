import { GUNS, SPECS, type Arsenal, type Gun } from '../weapons/arsenal';

type Slot = Gun | null;
const SLOTS: Slot[] = [null, ...GUNS]; // fists at the top, then around
const PULL = 26; // pixels of mouse movement before a direction counts

/** The wheel to pick a weapon from. Open while Tab is held; whatever is lit when it is let go is drawn. */
export class GunWheel {
  open = false;
  private el = document.createElement('div');
  private slots: HTMLElement[];
  private middle: HTMLElement;
  private at = 0;
  private x = 0;
  private y = 0;

  constructor(root: HTMLElement, private arsenal: Arsenal, private pictures: Record<Gun, string>) {
    this.el.className = 'wheel';
    this.el.innerHTML = '<div class="wheel-disc"></div><div class="wheel-middle"></div>';
    const disc = this.el.querySelector('.wheel-disc')!;
    this.middle = this.el.querySelector('.wheel-middle')!;
    this.slots = SLOTS.map((_, i) => {
      const s = document.createElement('div');
      const a = (i / SLOTS.length) * Math.PI * 2;
      s.className = 'wheel-slot';
      s.style.transform = `translate(-50%, -50%) translate(${Math.sin(a) * 176}px, ${-Math.cos(a) * 176}px)`;
      disc.append(s);
      return s;
    });
    root.append(this.el);
  }

  show(): void {
    this.open = true;
    this.x = this.y = 0;
    this.at = SLOTS.indexOf(this.arsenal.held);
    this.el.classList.add('on');
    SLOTS.forEach((gun, i) => {
      const s = this.slots[i]!;
      const has = gun === null || this.arsenal.has(gun);
      s.classList.toggle('empty', !has);
      s.innerHTML = gun === null ? '<b>Fists</b>' : has ? `<img src="${this.pictures[gun]}" alt=""><b>${SPECS[gun].name}</b><i>${this.arsenal.ammo(gun)}</i>` : '';
    });
    this.light();
  }

  /** Mouse movement or keys while it is open. */
  steer(dx: number, dy: number, turn: number): void {
    this.x += dx;
    this.y += dy;
    const far = Math.hypot(this.x, this.y);
    if (far > 90) {
      this.x *= 90 / far;
      this.y *= 90 / far;
    }
    let to = this.at;
    if (turn) {
      this.x = this.y = 0;
      do to = (to + turn + SLOTS.length) % SLOTS.length; while (!this.usable(to));
    } else if (far > PULL) {
      const a = Math.atan2(this.x, -this.y) / (Math.PI * 2);
      const aimed = (Math.round(a * SLOTS.length) + SLOTS.length) % SLOTS.length;
      if (this.usable(aimed)) to = aimed;
    }
    if (to === this.at) return;
    this.at = to;
    this.light();
  }

  /** Closes it. Returns what was picked. */
  close(): Slot {
    this.open = false;
    this.el.classList.remove('on');
    return SLOTS[this.at]!;
  }

  private usable(i: number): boolean {
    const gun = SLOTS[i];
    return gun === null || (gun !== undefined && this.arsenal.has(gun));
  }

  private light(): void {
    this.slots.forEach((s, i) => s.classList.toggle('lit', i === this.at));
    const gun = SLOTS[this.at];
    this.middle.innerHTML = this.arsenal.owned.length === 0 ? '<b>No guns yet</b><span>Hollow Point Guns sells them. It is the green dot on the radar.</span>'
      : gun ? `<b>${SPECS[gun].name}</b><span>${this.arsenal.ammo(gun)} rounds</span>` : '<b>Fists</b><span>Free, and quiet</span>';
  }
}
