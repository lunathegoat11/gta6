import type { GameKey, Input } from '../core/input';

const REACH = 58; // pixels from the middle of the stick to its edge
const ICON = {
  jump: 'M12 3l7 8h-4v5H9v-5H5zM6 18h12v3H6z', fist: 'M7 8V6a2 2 0 014 0 2 2 0 014 0 2 2 0 014 1v6c0 4-2 8-7 8s-8-3-8-7v-3a2 2 0 013-2z', aim: 'M11 2h2v5h-2zM11 17h2v5h-2zM2 11h5v2H2zM17 11h5v2h-5zM12 9a3 3 0 110 6 3 3 0 010-6z',
  use: 'M9 3a2 2 0 014 0v7l5 1c2 0 2 2 2 3l-1 5c0 1-1 2-2 2h-6c-1 0-2 0-3-2l-4-6c1-2 3-1 5 1z', gun: 'M3 8h15v3h-2l-1 2h-4l-2 6H5l2-6H5L3 11z', reload: 'M12 4a8 8 0 018 8h3l-4 5-4-5h3a6 6 0 10-2 4.500l1.500 1.500A8 8 0 1112 4z',
  focus: 'M12 5c6 0 10 7 10 7s-4 7-10 7S2 12 2 12s4-7 10-7zm0 3a4 4 0 100 8 4 4 0 000-8z', gas: 'M12 3l8 10h-5v8H9v-8H4z', brake: 'M12 21l8-10h-5V3H9v8H4z', hand: 'M12 3a9 9 0 110 18 9 9 0 010-18zm-1.500 4v6h3V7zm0 7.500v2.500h3v-2.500z',
  horn: 'M3 9h4l8-5v16l-8-5H3zM17 8c2 2 2 6 0 8zM19 5c4 4 4 10 0 14z', out: 'M4 3h9v4h-2V5H6v14h5v-2h2v4H4zM14 8l6 4-6 4v-3H9v-2h5z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', phone: 'M7 2h10a1 1 0 011 1v18a1 1 0 01-1 1H7a1 1 0 01-1-1V3a1 1 0 011-1zm1 3v12h8V5zm3 13.500h2v1.500h-2z',
  job: 'M5 8h14l1 12H4zM9 8a3 3 0 016 0h-2a1 1 0 00-2 0z', radio: 'M9 3h11v4h-9v10a3.500 3.500 0 11-2-3zM18 7h2v8a3.500 3.500 0 11-2-3z', flip: 'M12 3a9 9 0 019 9h-3a6 6 0 00-6-6v3L7 5l5-4zM12 21a9 9 0 01-9-9h3a6 6 0 006 6v-3l5 4-5 4z', wheel: 'M12 2a10 10 0 110 20 10 10 0 010-20zm0 3a7 7 0 100 14 7 7 0 000-14zm0 4a3 3 0 110 6 3 3 0 010-6z',
} as const;
type Icon = keyof typeof ICON;

/** What the buttons have to know each frame. */
export interface Hands {
  driving: boolean;
  armed: boolean;
  /** Something E would do here, as the prompt says it. */
  prompt: string;
  /** No buttons at all: a menu is open, or somebody is talking. */
  away: boolean;
  /** Only a tap to go on. */
  talking: boolean;
  aiming: boolean;
  job: boolean;
  flip: boolean;
  owns: boolean;
}

/** A stick under the left thumb, buttons under the right one, and the rest of the glass to look around. */
export class TouchControls {
  private el = document.createElement('div');
  private stick: HTMLElement;
  private knob: HTMLElement;
  private stickId = -1;
  private lookId = -1;
  private from = { x: 0, y: 0 };
  private at = { x: 0, y: 0 };
  private buttons = new Map<string, HTMLButtonElement>();
  private shown = '';

  constructor(root: HTMLElement, private input: Input, canvas: HTMLCanvasElement, menu: { pause(): void; phone(): void; weapon(): void }) {
    this.el.className = 'touch';
    this.el.innerHTML = '<div class="stick"><i></i></div><div class="pad"></div><div class="pad top"></div><div class="acts"></div>';
    root.append(this.el);
    this.stick = this.el.querySelector('.stick')!;
    this.knob = this.stick.querySelector('i')!;
    const pad = this.el.querySelector('.pad')!;
    const top = this.el.querySelector('.pad.top')!;
    const svg = (icon: Icon) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${ICON[icon]}"/></svg>`;
    const hold = (name: string, label: string, icon: Icon, key: GameKey | 'trigger' | 'sights', into = pad) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tb tb-${name}`;
      b.setAttribute('aria-label', label);
      b.innerHTML = svg(icon);
      const set = (on: boolean) => {
        b.classList.toggle('down', on);
        if (key === 'trigger') input.fire(on);
        else if (key === 'sights') {
          if (on) input.press('KeyX');
        } else input.hold(key, on);
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        set(true);
      });
      for (const end of ['pointerup', 'pointercancel'] as const) b.addEventListener(end, () => set(false));
      // A thumb on the trigger still turns the view, as it slides.
      if (key === 'trigger') b.addEventListener('pointermove', (e) => b.classList.contains('down') && input.turnBy(e.movementX * 1.5, e.movementY * 1.5));
      into.append(b);
      this.buttons.set(name, b);
    };
    const tap = (name: string, label: string, icon: Icon, go: () => void, into: Element) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tb tb-${name}`;
      b.setAttribute('aria-label', label);
      b.innerHTML = svg(icon);
      b.addEventListener('click', go);
      into.append(b);
      this.buttons.set(name, b);
    };
    hold('jump', 'Jump', 'jump', 'Space');
    hold('fire', 'Punch or shoot', 'fist', 'trigger');
    hold('aim', 'Aim', 'aim', 'sights');
    hold('reload', 'Reload', 'reload', 'KeyR');
    hold('gas', 'Gas', 'gas', 'KeyW');
    hold('brake', 'Brake and reverse', 'brake', 'KeyS');
    hold('hand', 'Handbrake', 'hand', 'Space');
    hold('horn', 'Horn', 'horn', 'KeyQ');
    hold('out', 'Get out', 'out', 'KeyE');
    hold('flip', 'Flip or repair', 'flip', 'KeyR');
    hold('focus', 'Focus', 'focus', 'KeyC');
    hold('job', 'Start or end a job', 'job', 'KeyJ');
    hold('radio', 'Radio', 'radio', 'KeyV');
    tap('weapon', 'Next weapon', 'gun', menu.weapon, pad);
    tap('phone', 'Phone', 'phone', menu.phone, top);
    tap('pause', 'Pause', 'pause', menu.pause, top);
    const acts = this.el.querySelector<HTMLElement>('.acts')!;
    acts.addEventListener('pointerdown', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('.do');
      if (!act) return;
      e.preventDefault();
      input.press(act.dataset['key'] as GameKey);
    });

    // The left half moves, the right half looks.
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      if (this.talking) return void input.press('KeyE');
      if (e.clientX < window.innerWidth * 0.42 && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.from = this.at = { x: e.clientX, y: e.clientY };
        this.drawStick();
      } else if (this.lookId < 0) {
        this.lookId = e.pointerId;
        this.at = this.stickId < 0 ? { x: e.clientX, y: e.clientY } : this.at;
        this.seen = { x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) {
        this.at = { x: e.clientX, y: e.clientY };
        this.drawStick();
      } else if (e.pointerId === this.lookId) {
        input.turnBy((e.clientX - this.seen.x) * 1.9, (e.clientY - this.seen.y) * 1.9);
        this.seen = { x: e.clientX, y: e.clientY };
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        input.stick.x = input.stick.y = 0;
        input.stick.run = false;
        this.stick.classList.remove('on');
      }
      if (e.pointerId === this.lookId) this.lookId = -1;
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private seen = { x: 0, y: 0 };
  private talking = false;

  private drawStick(): void {
    const { stick } = this.input;
    let [x, y] = [this.at.x - this.from.x, this.at.y - this.from.y];
    const far = Math.hypot(x, y);
    if (far > REACH) [x, y] = [(x / far) * REACH, (y / far) * REACH];
    stick.x = Math.abs(x) < 7 ? 0 : x / REACH;
    stick.y = Math.abs(y) < 7 ? 0 : -y / REACH;
    stick.run = far > REACH * 1.15; // pushed past the edge: run
    this.stick.classList.add('on');
    this.stick.classList.toggle('run', stick.run);
    this.stick.style.transform = `translate(${this.from.x}px, ${this.from.y}px)`;
    this.knob.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Once a frame. */
  update(h: Hands): void {
    this.talking = h.talking;
    const key = JSON.stringify(h);
    if (key === this.shown) return;
    this.shown = key;
    this.el.classList.toggle('away', h.away);
    const on: Record<string, boolean> = {
      jump: !h.driving, fire: !h.driving, aim: !h.driving && h.armed, reload: !h.driving && h.armed, weapon: !h.driving && h.owns,
      gas: h.driving, brake: h.driving, hand: h.driving, horn: h.driving, out: h.driving, radio: h.driving, flip: h.driving && h.flip, job: h.job, focus: true, phone: true, pause: true,
    };
    for (const [name, b] of this.buttons) if (b.hidden !== !on[name]) b.hidden = !on[name];
    this.buttons.get('aim')!.classList.toggle('down', h.aiming);
    // One button for each thing that can be done here.
    const acts = this.el.querySelector<HTMLElement>('.acts')!;
    acts.replaceChildren(...(h.away ? [] : choicesIn(h.prompt)).map(({ key: code, text }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'do';
      b.dataset['key'] = code;
      b.textContent = text;
      return b;
    }));
  }
}

/** "E  Talk     Enter  Hand it over" as keys and words. Empty if the prompt isn't about keys. */
export function choicesIn(prompt: string): { key: GameKey; text: string }[] {
  return prompt.replace(/\*\w:([^*]+)\*/g, '$1').split(/ {4,}/).flatMap((part) => {
    const m = /^([A-Z]|Enter) {2}(.+)$/.exec(part.trim());
    return m ? [{ key: (m[1] === 'Enter' ? 'Enter' : `Key${m[1]}`) as GameKey, text: m[2]! }] : [];
  });
}
