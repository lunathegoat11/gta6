import { TOUCH } from '../core/device';
import { ICONS } from './cityMap';

/** One line of a page on the phone. */
export interface Row { name: string; note: string; right?: string; /** Nothing happens when it is picked. */ still?: boolean; pick?: () => string | void }
export interface App { name: string; icon: keyof typeof ICONS; color: string; /** A page, or something that happens right away. */ open: () => Row[] | null; empty?: string }

/** The phone in the corner. Arrow keys or WASD move, E picks, and Backspace or Q goes back. */
export class Phone {
  open = false;
  private el = document.createElement('section');
  private at = 0;
  private app: App | null = null;
  private rows: Row[] = [];
  private said = '';

  constructor(root: HTMLElement, private apps: App[], private clock: () => string) {
    this.el.className = 'phone';
    this.el.setAttribute('aria-label', 'Phone');
    root.append(this.el);
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.phone-back')) {
        if (!this.back()) this.toggle(false);
        return;
      }
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (!t) return;
      this.at = Number(t.dataset['i']);
      this.pick();
    });
  }

  toggle(on = !this.open): void {
    this.open = on;
    this.el.classList.toggle('on', on);
    if (!on) return;
    this.app = null;
    this.at = 0;
    this.said = '';
    this.draw();
  }

  /** Straight to one of the apps. */
  show(name: string): void {
    this.toggle(true);
    this.at = this.apps.findIndex((a) => a.name === name);
    this.pick();
  }

  move(dx: number, dy: number): void {
    const n = this.app ? this.rows.length : this.apps.length;
    if (!n) return;
    this.at = (this.at + (this.app ? dy || dx : dx + dy * 3) + n * 3) % n;
    this.draw();
  }

  /** One step back. False if there was nowhere to go but away. */
  back(): boolean {
    if (!this.app) return false;
    this.at = this.apps.indexOf(this.app);
    this.app = null;
    this.said = '';
    this.draw();
    return true;
  }

  pick(): void {
    if (this.app) {
      const row = this.rows[this.at];
      if (!row?.pick) return;
      this.said = row.pick() ?? '';
      if (!this.open) return;
      this.rows = this.app.open() ?? [];
      this.at = Math.min(this.at, Math.max(0, this.rows.length - 1));
    } else {
      const app = this.apps[this.at]!;
      const rows = app.open();
      if (!rows) return;
      this.app = app;
      this.rows = rows;
      this.at = Math.max(0, rows.findIndex((r) => !r.still));
      this.said = '';
    }
    this.draw();
  }

  private draw(): void {
    const { app, at } = this;
    const text = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
    this.el.innerHTML = `<div class="screen"><div class="status"><span>${this.clock()}</span><span>5G</span></div>${app
      ? `<h3>${app.name}</h3><ul class="pagelist">${this.rows.length ? this.rows.map((r, i) => `<li data-i="${i}" class="${i === at && !r.still ? 'lit' : ''} ${r.still ? 'still' : ''}"><b><span>${text(r.name)}</span><span>${r.right ?? ''}</span></b>${text(r.note)}</li>`).join('') : `<li class="still">${app.empty ?? 'Nothing here yet.'}</li>`}</ul>`
      : `<h3>Hello</h3><div class="apps">${this.apps.map((a, i) => `<button type="button" class="app ${i === at ? 'lit' : ''}" data-i="${i}" style="--c:${a.color}"><svg viewBox="0 0 24 24"><path d="${ICONS[a.icon]}"/></svg>${a.name}</button>`).join('')}</div>`}
      <div class="hint" style="margin-top:auto">${this.said ? text(this.said) : TOUCH ? '' : `<kbd>E</kbd>Open <kbd>Q</kbd>${app ? 'Back' : 'Put away'}`}</div>${TOUCH ? `<button type="button" class="phone-back">${app ? 'Back' : 'Put away'}</button>` : ''}</div>`;
    this.el.querySelector('li.lit')?.scrollIntoView({ block: 'nearest' });
  }
}
