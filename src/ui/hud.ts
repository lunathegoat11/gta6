const HELP = {
  walk: [['Click', 'to look with the mouse, or drag'], ['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'],
    ['E', 'get in the car'], ['Scroll', 'zoom'], ['F', 'fly camera'], ['H', 'hide']],
  drive: [['W', 'gas'], ['S', 'brake, reverse'], ['A D', 'steer'], ['Space', 'handbrake'], ['E', 'get out'],
    ['R', 'reset the car'], ['Scroll', 'zoom'], ['F', 'fly camera'], ['H', 'hide']],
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
  const speed = add('speed');
  const prompt = add('prompt');
  speed.innerHTML = '<b>0</b> mph';
  speed.hidden = prompt.hidden = true;
  const digits = speed.querySelector('b')!;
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
    /** Metres per second, or null when not driving. */
    setSpeed(value: number | null): void {
      if (speed.hidden !== (value === null)) speed.hidden = value === null;
      const mph = Math.round(Math.abs(value ?? 0) * 2.237);
      if (mph !== shownSpeed) digits.textContent = String((shownSpeed = mph));
    },
  };
}
