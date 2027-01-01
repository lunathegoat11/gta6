import { TOUCH } from '../core/device';
import { GOALS, completion, stats } from '../core/stats';
import { keepSettings, settings, type Settings } from '../core/settings';
import { LIMITS } from '../world/places';
import { ICONS, drawBlip, drawCity, drawRoute, type Blip } from './cityMap';
import { plain } from './hud';

const TABS = ['Map', 'Brief', 'Stats', 'Settings', 'Controls'] as const;
type Tab = (typeof TABS)[number];

/** What the menu shows of the game. */
export interface Paused {
  cash: number;
  time: string;
  day: string;
  standing: string;
  /** How many of Dana's jobs are done. */
  story: number;
  mission: { name: string; objective: string };
  /** Lines heard lately, the newest last. */
  heard: readonly { who: string; line: string }[];
  at: { x: number; z: number; heading: number };
  blips: readonly Blip[];
  route: readonly { x: number; z: number }[];
  goal: { x: number; z: number } | null;
}

interface Does {
  setGoal(at: { x: number; z: number } | null): void;
  changed(): void;
  resume(): void;
  startOver(): void;
  /** Back to the front of the app, if there is one. */
  leave: (() => void) | null;
  /** Gives up the job at hand. */
  quit(): void;
}

const CONTROLS: [string, [string, string][]][] = [
  ['On foot', [['W A S D', 'Move'], ['Mouse', 'Look'], ['Shift', 'Run'], ['Space', 'Jump'], ['E', 'Talk, enter, use'], ['Click or Q', 'Punch'], ['Scroll', 'Zoom']]],
  ['Weapons', [['Tab (hold)', 'Weapon wheel'], ['Right click or X', 'Aim'], ['Click', 'Shoot'], ['R', 'Reload'], ['C', 'Focus: slow time down']]],
  ['Driving', [['W S', 'Gas, brake and reverse'], ['A D', 'Steer'], ['Space', 'Handbrake'], ['Q', 'Horn, or siren'], ['V', 'Change the radio'], ['E', 'Get out, or bail out'], ['R', 'Flip or repair, when stopped'], ['J', 'Start or end a job in this car'], ['C', 'Focus']]],
  ['Anywhere', [['P or Up', 'Phone'], ['M', 'Map'], ['Esc', 'Pause'], ['G', 'Say again what to do'], ['H', 'Keys on screen'], ['F', 'Free camera']]],
];

/** Everything stands still, and here is the map. */
export class PauseMenu {
  open = false;
  private el = document.createElement('section');
  private tab: Tab = 'Map';
  private now: Paused | null = null;
  private view = { x: 0, z: 0, k: 1.4 };
  private moved = false;
  private drag: { x: number; y: number; far: number } | null = null;
  private canvas: HTMLCanvasElement | null = null;

  constructor(root: HTMLElement, private does: Does) {
    this.el.className = 'pause';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Paused');
    root.append(this.el);
    this.el.addEventListener('click', (e) => this.click(e.target as HTMLElement));
    this.el.addEventListener('input', (e) => this.set(e.target as HTMLInputElement));
    window.addEventListener('resize', () => this.open && this.draw());
  }

  show(now: Paused, tab: Tab = 'Map'): void {
    this.open = true;
    this.now = now;
    this.tab = tab;
    this.view = { x: now.at.x, z: now.at.z, k: 2 };
    this.el.hidden = false;
    this.render();
    this.el.querySelector<HTMLButtonElement>('nav .lit')?.focus({ preventScroll: true });
  }

  close(): void {
    this.open = false;
    this.el.hidden = true;
    this.canvas = null;
  }

  /** The next or the one before. */
  turn(by: number): void {
    this.tab = TABS[(TABS.indexOf(this.tab) + by + TABS.length) % TABS.length]!;
    this.render();
  }

  private click(t: HTMLElement): void {
    const b = t.closest<HTMLElement>('button');
    if (!b) return;
    const { tab, go, does } = b.dataset;
    if (tab) {
      this.tab = tab as Tab;
      this.render();
    } else if (go) {
      const blip = this.now!.blips[Number(go)]!;
      this.aim({ x: blip.x, z: blip.z });
      Object.assign(this.view, { x: blip.x, z: blip.z });
      this.draw();
    } else if (does === 'resume') this.does.resume();
    else if (does === 'quit') this.does.quit();
    else if (does === 'leave') this.does.leave?.();
    else if (does === 'full') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
    else if (does === 'again') {
      // Once to ask, once to do it.
      if (b.dataset['sure']) return this.does.startOver();
      b.dataset['sure'] = '1';
      b.textContent = 'Money, guns and story will be gone. Click again';
    }
  }

  private set(t: HTMLInputElement): void {
    const key = t.dataset['key'] as keyof Settings | undefined;
    if (!key) return;
    Object.assign(settings, { [key]: t.type === 'checkbox' ? t.checked : t.type === 'range' ? Number(t.value) : t.value });
    keepSettings();
    this.does.changed();
  }

  private aim(at: { x: number; z: number } | null): void {
    this.does.setGoal(at);
    this.now!.goal = at;
  }

  /** Called with fresh facts after the goal has changed. */
  refresh(now: Paused): void {
    this.now = now;
    this.draw();
  }

  private render(): void {
    const n = this.now!;
    this.el.innerHTML = `<header><div><h1>Grand Theft Auto New York City</h1><nav>${TABS.map((t) => `<button type="button" data-tab="${t}" class="${t === this.tab ? 'lit' : ''}">${t}</button>`).join('')}</nav></div>
      <div class="who"><b>$${n.cash.toLocaleString('en-US')}</b><br>${n.day}, ${n.time}<br>${n.standing}</div></header><main></main>
      <footer><button type="button" class="back" data-does="resume"><kbd>Esc</kbd>Back to the game</button><span><kbd>Tab</kbd>Next page</span>${this.tab === 'Map' ? `<span>${TOUCH ? 'Tap the map to set a route. Drag to move.' : 'Click the map to set a route. Drag to move, scroll to zoom.'}</span>` : ''}</footer>`;
    const main = this.el.querySelector('main')!;
    this.canvas = null;
    if (this.tab === 'Map') return this.map(main);
    main.innerHTML = { Brief: () => this.brief(n), Stats: () => this.numbers(n), Settings: () => this.settings(), Controls: () => this.controls() }[this.tab]();
  }

  private map(main: HTMLElement): void {
    const n = this.now!;
    const kinds = new Map<string, number>();
    n.blips.forEach((b, i) => { if (b.icon && b.label && !kinds.has(b.label)) kinds.set(b.label, i); });
    main.innerHTML = `<div class="mapbox"><canvas></canvas><div class="legend">${[...kinds].map(([label, i]) => {
      const b = n.blips[i]!;
      return `<button type="button" data-go="${i}"><i style="background:${b.color}"><svg viewBox="0 0 24 24"><path d="${ICONS[b.icon!]}"/></svg></i>${label}</button>`;
    }).join('')}</div></div>`;
    const canvas = (this.canvas = main.querySelector('canvas')!);
    canvas.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY, far: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const [dx, dy] = [e.clientX - this.drag.x, e.clientY - this.drag.y];
      this.drag = { x: e.clientX, y: e.clientY, far: this.drag.far + Math.hypot(dx, dy) };
      this.view.x = Math.max(LIMITS.west, Math.min(LIMITS.east, this.view.x - dx / this.view.k));
      this.view.z = Math.max(LIMITS.north, Math.min(LIMITS.south, this.view.z - dy / this.view.k));
      this.draw();
    });
    canvas.addEventListener('pointerup', (e) => {
      const was = this.drag;
      this.drag = null;
      if (!was || was.far > 6) return;
      const box = canvas.getBoundingClientRect();
      const at = { x: this.view.x + (e.clientX - box.left - box.width / 2) / this.view.k, z: this.view.z + (e.clientY - box.top - box.height / 2) / this.view.k };
      const g = this.now!.goal;
      // A click on the flag takes it away again.
      this.aim(g && Math.hypot(g.x - at.x, g.z - at.z) * this.view.k < 16 ? null : at);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.k = Math.max(0.8, Math.min(7, this.view.k * Math.exp(-e.deltaY * 0.0016)));
      this.draw();
    }, { passive: false });
    this.moved = false;
    this.draw();
  }

  private draw(): void {
    const { canvas, view } = this;
    const n = this.now;
    if (!canvas || !n) return;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const scale = Math.min(2, window.devicePixelRatio);
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#1b4a63';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(view.k, view.k);
    ctx.translate(-view.x, -view.z);
    drawCity(ctx);
    drawRoute(ctx, n.route, 4.5 / view.k);
    ctx.restore();
    const put = (x: number, z: number, paint: () => void) => {
      ctx.save();
      ctx.translate(w / 2 + (x - view.x) * view.k, h / 2 + (z - view.z) * view.k);
      paint();
      ctx.restore();
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const [x, z, name, size] of [[0, 0, 'East Village', 19], [0, -140, 'Gramercy', 19], [0, 140, 'Alphabet City', 19], [349, -110, 'East River', 21], [500, -60, 'DUMBO', 19], [349, 33, 'Brooklyn Bridge', 13], [244, -50, 'FDR', 13]] as const) {
      put(x, z, () => {
        ctx.font = `400 ${size}px "Titan One"`;
        ctx.strokeStyle = 'rgb(18 20 27 / 65%)';
        ctx.lineWidth = 4;
        ctx.strokeText(name, 0, 0);
        ctx.fillStyle = 'rgb(255 255 255 / 82%)';
        ctx.fillText(name, 0, 0);
      });
    }
    for (const b of n.blips) put(b.x, b.z, () => drawBlip(ctx, b, b.icon ? 25 : 15));
    if (n.goal) put(n.goal.x, n.goal.z, () => drawBlip(ctx, { x: 0, z: 0, color: '#ff5fae', icon: 'flag' }, 27));
    put(n.at.x, n.at.z, () => {
      ctx.rotate(Math.PI - n.at.heading);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#14161d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(9, 10);
      ctx.lineTo(0, 5);
      ctx.lineTo(-9, 10);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    });
    void this.moved;
  }

  private brief(n: Paused): string {
    return `<div class="sheet"><div><h2>${n.mission.name}</h2><p>${plain(n.mission.objective) || 'Nothing at the moment. The city is yours.'}</p>
      <button type="button" data-does="quit">Give up this job</button></div>
      <div><h2>Heard lately</h2>${n.heard.length ? n.heard.slice(-9).map((h) => `<p><b>${h.who}:</b> ${h.line}</p>`).join('') : '<p>Nobody has said anything yet.</p>'}</div></div>`;
  }

  private numbers(n: Paused): string {
    const miles = (m: number) => `${(m / 1609).toFixed(1)} mi`;
    const rows = (list: [string, string | number][]) => `<dl>${list.map(([a, b]) => `<dt>${a}</dt><dd>${typeof b === 'number' ? b.toLocaleString('en-US') : b}</dd>`).join('')}</dl>`;
    const s = stats;
    const played = `${Math.floor(s.played / 3600)} h ${Math.floor((s.played % 3600) / 60)} min`;
    return `<div class="sheet"><div><h2>${completion(n.story).toFixed(1)}% complete</h2>${rows(GOALS.map((g) => [g.name, `${Math.min(g.most, g.of(s, n.story))} / ${g.most}`]))}</div>
      <div><h2>On the road</h2>${rows([['Time played', played], ['Driven', miles(s.driven)], ['On foot', miles(s.walked)], ['Top speed', `${Math.round(s.fastest * 2.237)} mph`], ['Longest jump', `${s.airtime.toFixed(1)} s`], ['Near misses', s.nearMisses], ['Crashes', s.crashes], ['Cars stolen', s.stolen]])}</div>
      <div><h2>Crime and money</h2>${rows([['Earned', `$${s.earned.toLocaleString('en-US')}`], ['Spent', `$${s.spent.toLocaleString('en-US')}`], ['People killed', s.kills], ['Head shots', s.headshots], ['Accuracy', s.shots ? `${Math.round((100 * s.hits) / s.shots)}%` : 'No shots yet'], ['Most stars', s.worstStars], ['Police escaped', s.escapes], ['Busted', s.busted], ['Wasted', s.wasted]])}</div></div>`;
  }

  private settings(): string {
    const slider = (key: keyof Settings, label: string, most: number, least = 0) => `<label>${label}<input type="range" min="${least}" max="${most}" step="0.05" value="${String(settings[key])}" data-key="${key}"></label>`;
    const tick = (key: keyof Settings, label: string) => `<label>${label}<input type="checkbox" data-key="${key}" ${settings[key] ? 'checked' : ''}></label>`;
    const sky = (['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'] as const).map((w) => `<option value="${w}" ${settings.weather === w ? 'selected' : ''}>${w === 'auto' ? 'Changes by itself' : w[0]!.toUpperCase() + w.slice(1)}</option>`).join('');
    return `<div class="sheet"><div><h2>Sound</h2>${slider('volume', 'Volume', 1)}${slider('music', 'Radio and club', 1)}<h2 style="margin-top:22px">Mouse</h2>${slider('mouse', 'Speed', 2, 0.2)}${tick('invert', 'Look up by pulling back')}</div>
      <div><h2>Picture</h2>${slider('sharp', 'Sharpness', 1, 0.5)}${slider('shake', 'Camera shake', 1)}<label>Weather<select data-key="weather">${sky}</select></label>${tick('gentle', 'No flashing lights, no freeze on hits')}${tick('fps', 'Show the frame rate')}<button type="button" data-does="full">Full screen</button></div>
      <div><h2>Help</h2>${tick('markers', 'Markers over people and places')}${tick('tips', 'Tips for new things')}<h2 style="margin-top:22px">Game</h2><p>The game saves by itself.</p>${this.does.leave ? '<button type="button" data-does="leave">Back to Crosstown</button>' : ''}<button type="button" data-does="again">Start the story over</button></div></div>`;
  }

  private controls(): string {
    return `<div class="sheet">${CONTROLS.map(([name, keys]) => `<div><h2>${name}</h2><dl>${keys.map(([k, what]) => `<dt>${what}</dt><dd>${k}</dd>`).join('')}</dl></div>`).join('')}</div>`;
  }
}
