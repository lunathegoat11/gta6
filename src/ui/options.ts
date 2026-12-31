import { keepSettings, settings } from '../core/settings';

/** Comfort and sound, on the O key. */
export class Options {
  open = false;
  private el = document.createElement('section');

  constructor(root: HTMLElement, private changed: () => void, startOver: () => void) {
    this.el.className = 'options';
    this.el.hidden = true;
    this.el.setAttribute('aria-label', 'Options');
    const slider = (key: 'shake' | 'volume' | 'mouse', label: string, most: number) => `<label>${label}<input type="range" min="0" max="${most}" step="0.05" value="${settings[key]}" data-key="${key}"></label>`;
    this.el.innerHTML = `<h2>Options</h2>${slider('shake', 'Camera shake', 1)}${slider('volume', 'Volume', 1)}${slider('mouse', 'Mouse speed', 2)}
      <label class="tick"><input type="checkbox" ${settings.gentle ? 'checked' : ''}> No flashing lights, no freeze on hits</label>
      <button type="button" class="again">Start the story over</button><button type="button" class="close">Close</button>`;
    root.append(this.el);
    this.el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.type === 'checkbox') settings.gentle = t.checked;
      else settings[t.dataset['key'] as 'shake'] = Number(t.value);
      keepSettings();
      this.changed();
    });
    const again = this.el.querySelector<HTMLButtonElement>('.again')!;
    again.addEventListener('click', () => {
      // Once to ask, once to do it.
      if (again.dataset['sure']) return startOver();
      again.dataset['sure'] = '1';
      again.textContent = 'Money, guns and story will be gone. Click again';
    });
    this.el.querySelector('.close')!.addEventListener('click', () => this.toggle(false));
  }

  toggle(on = !this.open): void {
    this.open = on;
    this.el.hidden = !on;
    const again = this.el.querySelector<HTMLButtonElement>('.again')!;
    delete again.dataset['sure'];
    again.textContent = 'Start the story over';
  }
}
