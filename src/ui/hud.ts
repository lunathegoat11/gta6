const HELP = {
  walk: [['Click', 'to look with the mouse, or drag'], ['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['Click', 'punch or shoot'], ['Right click or X', 'aim'], ['Tab', 'guns'], ['R', 'reload'], ['M', 'sound'], ['O', 'options'],
    ['E', 'get in, or steal a car'], ['J', 'end your shift'], ['T', 'reset the street and car'], ['Scroll', 'zoom'], ['F', 'fly camera'], ['H', 'hide']],
  drive: [['W', 'gas'], ['S', 'brake, reverse'], ['A D', 'steer'], ['Space', 'handbrake'], ['E', 'get out, or bail out'], ['J', 'taxi shift'],
    ['R', 'repair the car'], ['T', 'reset the street'], ['Scroll', 'zoom'], ['F', 'fly camera'], ['H', 'hide']],
  fly: [['Mouse', 'look'], ['W A S D', 'fly'], ['E', 'up'], ['Q', 'down'], ['Shift', 'faster'],
    ['Scroll', 'speed'], ['F', 'back to playing'], ['H', 'hide']],
} as const;

export type Mode = keyof typeof HELP;

/** Key help, speedometer and the prompt in the middle of the screen. */
export function addHud(root: HTMLElement) {
  const add = (className: string) => {
    const el = document.createElement('div');
    el.className = className;
    root.append(el);
    return el;
  };
  const help = add('hud help');
  const living = add('living');
  living.hidden = true;
  let lived = '';
  const speed = add('speed');
  const prompt = add('prompt');
  const body = add('body');
  body.innerHTML = 'You<div class="health" role="meter" aria-label="Your health" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="vest"><i></i></div>';
  const vest = body.querySelector<HTMLElement>('.vest')!;
  const warning = add('warning');
  const wanted = add('wanted');
  wanted.hidden = true;
  const objective = add('objective');
  objective.hidden = true;
  const outcome = add('outcome');
  outcome.setAttribute('role', 'status');
  const dialogue = add('dialogue');
  dialogue.hidden = true;
  warning.setAttribute('role', 'alert');
  const cash = add('cash');
  const ammo = add('ammo');
  const cross = add('cross');
  cross.innerHTML = '<i></i><i></i><i></i><i></i>';
  cross.hidden = true;
  const sleep = add('blackout sleep');
  sleep.textContent = 'Lights out';
  const glass = add('glass');
  glass.hidden = true;
  glass.innerHTML = '<span></span><div><i></i></div>';
  const pain = add('pain');
  let shownPain = 0;
  const busted = add('busted');
  busted.innerHTML = '<b>Busted</b><span>You walk free a few hours later</span>';
  const wasted = add('wasted');
  wasted.setAttribute('role', 'alert');
  wasted.innerHTML = '<b>Wasted</b><p></p><span></span>';
  const blackout = add('blackout');
  const standing = add('standing');
  speed.innerHTML = '<b>0</b> mph<div class="health" role="meter" aria-label="Car condition" aria-valuemin="0" aria-valuemax="100"><i></i></div>';
  speed.hidden = prompt.hidden = warning.hidden = true;
  const digits = speed.querySelector('b')!;
  const meter = (parent: HTMLElement) => {
    const gauge = parent.querySelector<HTMLElement>('.health')!;
    const bar = gauge.querySelector('i')!;
    let shown = -1;
    return (value: number) => {
      const percent = Math.ceil(value * 100);
      if (percent === shown) return;
      shown = percent;
      bar.style.transform = `scaleX(${percent / 100})`;
      gauge.dataset['state'] = percent > 60 ? 'good' : percent > 25 ? 'hurt' : 'bad';
      gauge.setAttribute('aria-valuenow', String(percent));
    };
  };
  const setCarMeter = meter(speed);
  const setBodyMeter = meter(body);
  let message = '';
  let messageUntil = 0;
  let shownSpeed = 0;

  const setMode = (mode: Mode) => {
    help.innerHTML = HELP[mode].map(([key, what]) => `<span><kbd>${key}</kbd> ${what}</span>`).join('');
  };
  setMode('walk');

  return {
    setMode,
    toggleHelp: () => (help.hidden = !help.hidden),
    /** Shows a short message that replaces the prompt for a moment. */
    flash(text: string): void {
      message = text;
      messageUntil = performance.now() + 1600;
    },
    /** Call every frame; an empty string hides it. The page is only touched when the text changes. */
    setPrompt(text: string): void {
      const shown = performance.now() < messageUntil ? message : text;
      if (prompt.textContent !== shown) prompt.textContent = shown;
      if (prompt.hidden !== !shown) prompt.hidden = !shown;
    },
    /** Both from 0 to 1. The player's own bar only shows when it isn't full. */
    setHealth(car: number, player: number, armor: number): void {
      vest.hidden = armor <= 0;
      if (armor > 0) (vest.firstElementChild as HTMLElement).style.transform = `scaleX(${armor.toFixed(2)})`;
      setCarMeter(car);
      setBodyMeter(player);
      const well = player >= 1 && armor <= 0;
      if (body.hidden !== well) body.hidden = well;
    },
    /** A line that can't be missed; an empty string hides it. */
    setWarning(text: string): void {
      if (warning.textContent !== text) warning.textContent = text;
      if (warning.hidden !== !text) warning.hidden = !text;
    },
    /** The mission's current goal, or '' for none. */
    setObjective(text: string): void {
      if (objective.textContent !== text) objective.textContent = text;
      if (objective.hidden !== !text) objective.hidden = !text;
    },
    /** Who speaks, what they say and the answers to pick from; null hides it. pick gets the number of an answer. */
    setDialogue(box: { who: string; line: string; choices: string[] } | null, pick: (index: number) => void = () => {}): void {
      dialogue.hidden = !box;
      if (!box) return;
      const el = (tag: string, text: string, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
      const answers = box.choices.map((choice, i) => {
        const b = el('button', '', 'choice');
        b.append(el('kbd', String(i + 1)), ` ${choice}`);
        b.addEventListener('click', () => pick(i));
        return b;
      });
      dialogue.replaceChildren(el('b', box.who, 'who'), el('p', box.line), ...(answers.length ? answers : [el('small', 'E  Continue')]));
    },
    /** Eyes shut: passed out. */
    setSleep(on: boolean, text = 'Lights out'): void {
      if (on) sleep.textContent = text;
      sleep.classList.toggle('on', on);
    },
    /** How drunk the player is, 0 to 1, and what that is called. */
    setDrunk(level: number, name: string): void {
      if (glass.hidden !== !name) glass.hidden = !name;
      if (!name) return;
      const label = glass.firstElementChild as HTMLElement;
      if (label.textContent !== name) label.textContent = name;
      (glass.querySelector('i') as HTMLElement).style.transform = `scaleX(${level.toFixed(2)})`;
      glass.classList.toggle('far', level > 0.75);
    },
    /** What came of a job, large, for a moment. */
    setResult(result: { ok: boolean; title: string; text: string } | null): void {
      outcome.classList.toggle('on', result !== null);
      if (!result) return;
      outcome.classList.toggle('bad', !result.ok);
      outcome.replaceChildren(Object.assign(document.createElement('b'), { textContent: result.title }), Object.assign(document.createElement('span'), { textContent: result.text }));
    },
    /** 0 to 5 stars; nothing is shown at 0. They blink while the police have lost the player. */
    setWanted(stars: number, searching: boolean): void {
      const text = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(5 - stars) : '';
      wanted.classList.toggle('lost', searching);
      if (wanted.textContent !== text) wanted.textContent = text;
      if (wanted.hidden !== !text) wanted.hidden = !text;
    },
    /** Dead: the big word, what people will remember them as, and black at the very end. */
    setWasted(on: boolean, standing = '', kills = 0, dark = false): void {
      blackout.classList.toggle('on', on && dark);
      if (wasted.classList.contains('on') === on) return;
      wasted.classList.toggle('on', on);
      if (!on) return;
      wasted.querySelector('p')!.textContent = standing;
      wasted.querySelector('span')!.textContent = kills === 0 ? 'You killed nobody' : kills === 1 ? 'You killed one person' : `You killed ${kills} people`;
      wasted.classList.toggle('worst', standing === 'Irredeemable');
    },
    /** What people think of the player. Shown under the money, and it says so when it changes. */
    setStanding(name: string, worst: boolean): void {
      if (standing.textContent === name) return;
      const first = standing.textContent === '';
      standing.textContent = name;
      standing.classList.toggle('worst', worst);
      if (!first) standing.animate([{ transform: 'scale(1.7)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1)' });
    },
    /** Money, and what is in the gun: null when unarmed. */
    setPocket(money: number, rounds: { loaded: number; spare: number } | null, reloading: boolean): void {
      const text = `$${money.toLocaleString('en-US')}`;
      if (cash.textContent !== text) {
        if (cash.textContent) cash.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 260);
        cash.textContent = text;
      }
      const left = rounds ? (reloading ? 'Reloading' : `${rounds.loaded} / ${rounds.spare}`) : '';
      if (ammo.textContent !== left) ammo.textContent = left;
    },
    /** Day, food and energy. Nothing for those without an ordinary life. */
    setLiving(now: { day: number; food: number; energy: number } | null): void {
      living.hidden = !now;
      if (!now) return;
      const key = `${now.day} ${Math.round(now.food * 40)} ${Math.round(now.energy * 40)}`;
      if (key === lived) return;
      lived = key;
      living.innerHTML = `Day ${now.day}${([['Food', now.food], ['Energy', now.energy]] as const).map(([name, share]) => `<label class="${share < 0.2 ? 'low' : ''}">${name}<i><u style="width:${Math.round(share * 100)}%"></u></i></label>`).join('')}`;
    },
    /** Off, or the gap between its lines in pixels. */
    setCrosshair(gap: number | null, onTarget: boolean): void {
      if (cross.hidden !== (gap === null)) cross.hidden = gap === null;
      if (gap === null) return;
      cross.style.setProperty('--gap', `${Math.round(gap)}px`);
      cross.classList.toggle('hot', onTarget);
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
    /** Metres per second, or null when not driving. */
    setSpeed(value: number | null): void {
      if (speed.hidden !== (value === null)) speed.hidden = value === null;
      const mph = Math.round(Math.abs(value ?? 0) * 2.237);
      if (mph !== shownSpeed) digits.textContent = String((shownSpeed = mph));
    },
  };
}
