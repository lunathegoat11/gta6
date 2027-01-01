/** Short help along the bottom, on the H key. Everything else is in the pause menu. */
const HELP = {
  walk: [['WASD', 'Move'], ['Shift', 'Run'], ['Space', 'Jump'], ['E', 'Use'], ['Tab', 'Weapons'], ['C', 'Focus'], ['P', 'Phone'], ['M', 'Map'], ['Esc', 'Pause']],
  drive: [['W S', 'Gas, brake'], ['A D', 'Steer'], ['Space', 'Handbrake'], ['E', 'Get out'], ['Q', 'Horn'], ['V', 'Radio'], ['C', 'Focus'], ['P', 'Phone'], ['M', 'Map']],
  fly: [['Mouse', 'Look'], ['WASD', 'Fly'], ['E Q', 'Up, down'], ['Shift', 'Faster'], ['F', 'Back to playing']],
} as const;
export type Mode = keyof typeof HELP;

const GLYPH = {
  health: 'M12 21C5 15 2 11 3 7c1-4 7-5 9 0 2-5 8-4 9 0 1 4-2 8-9 14z',
  armor: 'M12 2l8 3v6c0 6-4 9-8 11-4-2-8-5-8-11V5z',
  stamina: 'M13 2L4 14h6l-1 8 9-12h-6z',
  focus: 'M12 5c6 0 10 7 10 7s-4 7-10 7S2 12 2 12s4-7 10-7zm0 3a4 4 0 100 8 4 4 0 000-8z',
  food: 'M6 3h2v6h1V3h2v7l-2 2v9H7v-9l-2-2V3zM15 3c3 1 4 5 3 9h-2v9h-2V3z',
  energy: 'M15 2a10 10 0 107 14A9 9 0 0115 2z',
  drink: 'M4 4h16l-7 8v6h4v2H7v-2h4v-6z',
  face: 'M12 3a4 4 0 110 8 4 4 0 010-8zM5 21c0-5 3-8 7-8s7 3 7 8z',
  car: 'M7 5h10l2.500 6H21v8h-3v-2H6v2H3v-8h1.500zM8 7l-1.500 4h11L16 7z',
  gun: 'M3 8h15v3h-2l-1 2h-4l-2 6H5l2-6H5L3 11z',
  heli: 'M3 4h18v2h-8v2c4 0 7 2 7 6h-8l-3-3H3V8h2v1h4V6H3zM8 17h12v2H8z',
} as const;
type Glyph = keyof typeof GLYPH;
const svg = (name: Glyph) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${GLYPH[name]}"/></svg>`;

const BARS = ['health', 'armor', 'stamina', 'focus', 'food', 'energy', 'drink'] as const;
export type Bar = (typeof BARS)[number];
const LABELS: Record<Bar, string> = { health: 'Health', armor: 'Armor', stamina: 'Stamina', focus: 'Focus', food: 'Food', energy: 'Sleep', drink: 'Drunk' };
const LINGERS = 3.2; // seconds a bar stays after it last changed
const STARS = 6;

/** Words between stars are lit in a color: *y:the pier*, *b:Dana*, *g:the package*, *r:Vincent*. */
export function marked(text: string): (string | HTMLElement)[] {
  return text.split(/(\*[ybgrp]:[^*]+\*)/).filter(Boolean).map((part) => {
    const m = /^\*([ybgrp]):([^*]+)\*$/.exec(part);
    return m ? Object.assign(document.createElement('em'), { className: `ink-${m[1]}`, textContent: m[2]! }) : part;
  });
}
export const plain = (text: string): string => text.replace(/\*[ybgrp]:([^*]+)\*/g, '$1');

export interface ResultRow { text: string; done?: boolean; value?: string }
export interface Outcome { ok: boolean; title: string; text: string; name?: string; rows?: ResultRow[] }

/** Everything drawn over the picture. Most of it is only there when it has something to say. */
export function addHud(root: HTMLElement) {
  const add = (className: string, html = '', hidden = false) => {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = html;
    el.hidden = hidden;
    root.append(el);
    return el;
  };
  const shade = add('shade');
  const bars = add('bars-hud', BARS.map((b) => `<div class="bar ${b}" role="meter" aria-label="${LABELS[b]}" aria-valuemin="0" aria-valuemax="100">${svg(b)}<i><u></u></i></div>`).join(''));
  const barEls = Object.fromEntries(BARS.map((b) => {
    const el = bars.querySelector<HTMLElement>(`.${b}`)!;
    return [b, { el, fill: el.querySelector('u')!, shown: -1, until: 0 }];
  })) as Record<Bar, { el: HTMLElement; fill: HTMLElement; shown: number; until: number }>;
  const tip = add('tip', '', true);
  tip.setAttribute('role', 'status');

  const top = add('top-right', `<div class="stars" hidden>${'<span>★</span>'.repeat(STARS)}</div><div class="knows" hidden></div>
    <div class="cash"></div><div class="gain"></div><div class="gun" hidden><img alt=""><b></b><span></span></div>`);
  const [stars, knows, cash, gain, gun] = ['.stars', '.knows', '.cash', '.gain', '.gun'].map((q) => top.querySelector<HTMLElement>(q)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const feed = add('feed');
  feed.setAttribute('aria-live', 'polite');
  const where = add('where', '<b></b><span></span><i></i>');
  const clock = add('clock', '<b></b><span></span>');
  const speed = add('speed', '<b>0</b><span>mph</span><div class="health" role="meter" aria-label="Car condition" aria-valuemin="0" aria-valuemax="100"><i></i></div>', true);
  const timer = add('timer', '<span></span><b></b>', true);
  const prompt = add('prompt', '', true);
  const subtitle = add('subtitle', '', true);
  const warning = add('warning', '', true);
  warning.setAttribute('role', 'alert');
  const help = add('help', '', true);
  const heading = add('heading', '<b></b><span></span>');
  const outcome = add('outcome');
  outcome.setAttribute('role', 'status');
  const dialogue = add('dialogue', '', true);
  const cross = add('cross', '<i></i><i></i><i></i><i></i><u></u>', true);
  const pain = add('pain');
  const lens = add('lens');
  const sleep = add('blackout sleep');
  const fade = add('blackout fade');
  const busted = add('banner busted', '<b>Busted</b><span></span>');
  const wasted = add('banner wasted', '<b>Wasted</b><span></span>');
  for (const el of [busted, wasted]) el.setAttribute('role', 'alert');
  const blackout = add('blackout');

  const digits = speed.querySelector('b')!;
  const carBar = speed.querySelector<HTMLElement>('.health')!;
  let carShown = -1;
  let message = '';
  let messageUntil = 0;
  let objective = '';
  let objectiveUntil = 0;
  let shownSpeed = -1;
  let shownStars = '';
  let shownKnows = '';
  let shownCash = Number.NaN;
  let standing = '';
  let shownPain = 0;
  let allBars = false;
  let tipUntil = 0;
  let headingTimer = 0;
  let placeShown = '';
  let clockShown = '';
  let timerShown = '';
  let hitUntil = 0;
  const now = () => performance.now() / 1000;

  const setMode = (mode: Mode) => {
    help.innerHTML = HELP[mode].map(([key, what]) => `<span><kbd>${key}</kbd>${what}</span>`).join('');
  };
  setMode('walk');

  const api = {
    setMode,
    toggleHelp: () => (help.hidden = !help.hidden),
    /** A short line in the middle for a moment, instead of the prompt. */
    flash(text: string): void {
      message = text;
      messageUntil = now() + Math.min(5, 1.5 + text.length * 0.035);
    },
    /** What E does here. An empty string hides it. The page is only touched when the text changes. */
    setPrompt(text: string): void {
      const shown = now() < messageUntil ? message : text;
      if (prompt.dataset['text'] !== shown) {
        prompt.dataset['text'] = shown;
        const m = /^([A-Z]) {2}(.+)$/.exec(shown);
        prompt.replaceChildren(...(m ? [Object.assign(document.createElement('kbd'), { textContent: m[1]! }), m[2]!] : marked(shown)));
      }
      if (prompt.hidden !== !shown) prompt.hidden = !shown;
    },
    /** A bar from 0 to 1. It shows when it changes, when it is low, or when everything is asked for; null takes it away. */
    setBar(bar: Bar, value: number | null, always = false): void {
      const b = barEls[bar];
      const percent = value === null ? -1 : Math.round(value * 100);
      if (percent !== b.shown) {
        if (percent >= 0 && b.shown >= 0 && Math.abs(percent - b.shown) >= 1) b.until = now() + LINGERS;
        b.shown = percent;
        b.fill.style.transform = `scaleX(${Math.max(0, percent) / 100})`;
        b.el.setAttribute('aria-valuenow', String(Math.max(0, percent)));
        b.el.classList.toggle('low', percent >= 0 && percent < 26 && bar !== 'drink');
      }
      const on = percent >= 0 && (always || allBars || now() < b.until);
      if (b.el.classList.contains('on') !== on) b.el.classList.toggle('on', on);
    },
    /** All bars together, as with the weapon wheel open. */
    showBars(on: boolean): void {
      allBars = on;
    },
    setCar(condition: number): void {
      const percent = Math.ceil(condition * 100);
      if (percent === carShown) return;
      carShown = percent;
      (carBar.firstElementChild as HTMLElement).style.transform = `scaleX(${percent / 100})`;
      carBar.dataset['state'] = percent > 60 ? 'good' : percent > 25 ? 'hurt' : 'bad';
      carBar.setAttribute('aria-valuenow', String(percent));
    },
    /** A line that can't be missed; an empty string hides it. */
    setWarning(text: string): void {
      if (warning.textContent !== text) warning.textContent = text;
      if (warning.hidden !== !text) warning.hidden = !text;
    },
    /** What to do now, like a subtitle. It fades once read, and comes back when it changes or is asked for. */
    setObjective(text: string, hidden = false): void {
      if (text !== objective) {
        objective = text;
        objectiveUntil = now() + 9;
        subtitle.replaceChildren(...marked(text));
      }
      const on = !!text && !hidden && now() < objectiveUntil;
      if (subtitle.hidden === on) subtitle.hidden = !on;
    },
    remind(): void {
      objectiveUntil = now() + 6;
    },
    /** A clock in the corner: seconds left, or anything else worth counting. */
    setTimer(label: string, value: number | string | null): void {
      const text = value === null ? '' : typeof value === 'string' ? value : `${Math.floor(Math.max(0, value) / 60)}:${String(Math.ceil(Math.max(0, value)) % 60).padStart(2, '0')}`;
      const key = `${label}|${text}`;
      if (key === timerShown) return;
      timerShown = key;
      timer.hidden = !text;
      timer.firstElementChild!.textContent = label;
      timer.lastElementChild!.textContent = text;
      timer.classList.toggle('short', typeof value === 'number' && value <= 10);
    },
    /** Who speaks, what they say and the answers to pick from; null hides it. pick gets the number of an answer. */
    setDialogue(box: { who: string; line: string; choices: string[] } | null, pick: (index: number) => void = () => {}): void {
      dialogue.hidden = !box;
      root.classList.toggle('talking', !!box);
      if (!box) return;
      const el = (tag: string, text: string, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
      const answers = box.choices.map((choice, i) => {
        const b = el('button', '', 'choice');
        b.append(el('kbd', String(i + 1)), choice);
        b.addEventListener('click', () => pick(i));
        return b;
      });
      const line = el('p', '');
      line.append(el('b', `${box.who}: `, `who-${box.who === 'You' ? 'me' : 'them'}`), box.line);
      const next = el('small', '');
      next.append(el('kbd', 'E'), 'Continue');
      const list = el('div', '', 'choices');
      list.append(...answers);
      dialogue.replaceChildren(line, answers.length ? list : next);
    },
    /** Eyes shut: passed out or asleep. */
    setSleep(on: boolean, text = 'Lights out'): void {
      if (on) sleep.textContent = text;
      sleep.classList.toggle('on', on);
    },
    /** Black for a moment, while something happens that nobody needs to see. */
    setFade(on: boolean): void {
      fade.classList.toggle('on', on);
    },
    /** The name of a job as it begins, large and slanted. */
    announce(name: string, under = ''): void {
      heading.firstElementChild!.textContent = name;
      heading.lastElementChild!.textContent = under;
      heading.classList.remove('on');
      void heading.offsetWidth; // starts the animation over
      heading.classList.add('on');
      window.clearTimeout(headingTimer);
      headingTimer = window.setTimeout(() => heading.classList.remove('on'), 5200);
    },
    /** What came of a job. */
    setResult(result: Outcome | null): void {
      outcome.classList.toggle('on', result !== null);
      if (!result) return;
      outcome.classList.toggle('bad', !result.ok);
      const el = (tag: string, text: string, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
      const list = el('ul', '');
      for (const row of result.rows ?? []) {
        const li = el('li', '', row.done === false ? 'missed' : '');
        li.append(el('i', row.done === undefined ? '' : row.done ? '✓' : '✕'), el('span', row.text), el('b', row.value ?? ''));
        list.append(li);
      }
      outcome.replaceChildren(el('b', result.title), ...(result.name ? [el('em', result.name)] : []), el('span', result.text), ...(result.rows?.length ? [list] : []));
    },
    /** Stars are white while they see the player and red once they have lost them, when they also begin to blink. */
    setWanted(count: number, searching: boolean, gone: number): void {
      const key = `${count} ${searching} ${searching && gone > 0.55}`;
      if (key === shownStars) return;
      const more = count > Number(shownStars.split(' ')[0] || 0);
      shownStars = key;
      stars.hidden = count === 0;
      stars.classList.toggle('lost', searching);
      stars.classList.toggle('going', searching && gone > 0.55);
      [...stars.children].forEach((s, i) => {
        s.classList.toggle('lit', i < count);
        if (more && i === count - 1) s.animate([{ transform: 'scale(2.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1)' });
      });
    },
    /** What the police go by: small red signs under the stars. */
    setKnown(what: readonly ('face' | 'car' | 'gun' | 'heli')[]): void {
      const key = what.join();
      if (key === shownKnows) return;
      shownKnows = key;
      knows.hidden = !what.length;
      const names = { face: 'They know your face', car: 'They know your car', gun: 'You are armed', heli: 'Helicopter' };
      knows.innerHTML = what.map((w) => `<span title="${names[w]}">${svg(w)}</span>`).join('');
    },
    /** Dead: the big word, what people will remember them as, and black at the very end. */
    setWasted(on: boolean, name = '', kills = 0, dark = false): void {
      blackout.classList.toggle('on', on && dark);
      if (wasted.classList.contains('on') === on) return;
      wasted.classList.toggle('on', on);
      root.classList.toggle('is-wasted', on);
      if (on) wasted.lastElementChild!.textContent = `${name}. ${kills === 0 ? 'You killed nobody' : kills === 1 ? 'You killed one person' : `You killed ${kills} people`}`;
    },
    /** What people think of the player: said when it changes. */
    setStanding(name: string, worst: boolean): void {
      if (standing === name) return;
      if (standing) api.notify('Reputation', name, worst ? 'bad' : '');
      standing = name;
    },
    /** Money, and what is in the gun: null when unarmed. */
    setPocket(money: number, rounds: { loaded: number; spare: number } | null, reloading: boolean, picture = ''): void {
      if (money !== shownCash) {
        const more = money - shownCash;
        if (Number.isFinite(more) && more !== 0) {
          const g = Object.assign(document.createElement('span'), { textContent: `${more > 0 ? '+' : '−'}$${Math.abs(more).toLocaleString('en-US')}`, className: more > 0 ? 'up' : 'down' });
          gain.append(g);
          g.addEventListener('animationend', () => g.remove());
        }
        shownCash = money;
        cash.textContent = `$${money.toLocaleString('en-US')}`;
      }
      if (gun.hidden !== !rounds) gun.hidden = !rounds;
      if (!rounds) return;
      const [img, loaded, spare] = gun.children as unknown as [HTMLImageElement, HTMLElement, HTMLElement];
      if (img.dataset['of'] !== picture) {
        img.src = picture;
        img.dataset['of'] = picture;
      }
      const text = reloading ? '··' : String(rounds.loaded);
      if (loaded.textContent !== text) loaded.textContent = text;
      if (spare.textContent !== String(rounds.spare)) spare.textContent = String(rounds.spare);
      gun.classList.toggle('empty', rounds.loaded === 0);
    },
    /** Off, or the gap between its lines in pixels. */
    setCrosshair(gap: number | null, onTarget: boolean): void {
      if (cross.hidden !== (gap === null)) cross.hidden = gap === null;
      if (gap === null) return;
      cross.style.setProperty('--gap', `${Math.round(gap)}px`);
      cross.classList.toggle('hot', onTarget);
      cross.classList.toggle('struck', now() < hitUntil);
    },
    /** A shot found someone. */
    struck(deadly: boolean): void {
      hitUntil = now() + (deadly ? 0.4 : 0.16);
      cross.classList.toggle('deadly', deadly);
    },
    /** The arrest, across the whole screen. */
    setBusted(on: boolean): void {
      busted.classList.toggle('on', on);
    },
    /** Being hit: the edges of the screen turn red and clear again. 0 to 1. */
    setPain(amount: number): void {
      const shown = amount < 0.02 ? 0 : Math.round(amount * 50) / 50;
      if (shown !== shownPain) pain.style.opacity = String((shownPain = shown));
    },
    setFocus(on: boolean): void {
      lens.classList.toggle('on', on);
    },
    /** Metres per second, or null when not driving. */
    setSpeed(value: number | null): void {
      if (speed.hidden !== (value === null)) speed.hidden = value === null;
      const mph = Math.round(Math.abs(value ?? 0) * 2.237);
      if (mph !== shownSpeed) digits.textContent = String((shownSpeed = mph));
    },
    /** The part of town, the street, and the car just entered: shown for a while whenever one of them changes. */
    setPlace(area: string, street: string, vehicle = ''): void {
      const key = `${area}|${street}|${vehicle}`;
      if (key === placeShown) return;
      placeShown = key;
      const [v, s, a] = where.children;
      v!.textContent = vehicle;
      s!.textContent = street;
      a!.textContent = area;
      where.classList.remove('on');
      void where.offsetWidth;
      where.classList.add('on');
    },
    setClock(time: string, weather: string): void {
      if (`${time}${weather}` === clockShown) return;
      clockShown = `${time}${weather}`;
      clock.firstElementChild!.textContent = time;
      clock.lastElementChild!.textContent = weather;
    },
    /** A message above the map, like one on a phone. */
    notify(title: string, text: string, tone: '' | 'bad' | 'good' = ''): void {
      const el = document.createElement('div');
      el.className = `note ${tone}`;
      el.append(Object.assign(document.createElement('b'), { textContent: title }), ...marked(text));
      feed.append(el);
      while (feed.children.length > 4) feed.firstElementChild!.remove();
      window.setTimeout(() => {
        el.classList.add('off');
        window.setTimeout(() => el.remove(), 400);
      }, 4200 + text.length * 40);
    },
    /** How something works, in the corner, for those who meet it for the first time. */
    explain(text: string, seconds = 8): void {
      tip.replaceChildren(...text.split(/(\[[^\]]+\])/).filter(Boolean).flatMap((part) => (part.startsWith('[') ? [Object.assign(document.createElement('kbd'), { textContent: part.slice(1, -1) })] : marked(part))));
      tip.hidden = false;
      tipUntil = now() + seconds;
    },
    /** Once a frame. */
    update(): void {
      if (!tip.hidden && now() > tipUntil) tip.hidden = true;
    },
    /** Nothing but the picture: for the menu, and for taking photographs. */
    hide(on: boolean): void {
      root.classList.toggle('bare', on);
    },
  };
  void shade;
  return api;
}
export type Hud = ReturnType<typeof addHud>;
