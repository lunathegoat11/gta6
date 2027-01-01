import { host } from '../core/device';

const TIPS = [
  'Stars turn red once the police have lost you. Keep out of sight until they are gone.',
  'A new jacket from Threadbare, and nobody knows your face.',
  'Press C to slow time down. It works at the wheel, too.',
  'The garage on 13th Street repairs and repaints. The police look for the old color.',
  'Yellow cabs at the curb are free to take. Press J to work.',
  'Twenty packages are hidden in the city. Dana pays for all of them.',
];

/** The title, with the 18+ notice. Shown on every visit. */
export function showWarning(root: HTMLElement, onEnter: () => void): void {
  const towers = Array.from({ length: 46 }, (_, i) => {
    const h = 24 + ((i * 53) % 37) + (i % 9 === 4 ? 34 : 0);
    return `<rect x="${i * 22 - 4}" y="${100 - h}" width="${17 + ((i * 7) % 8)}" height="${h + 4}"/>`;
  }).join('');
  root.innerHTML = `
    <main class="gate"><div class="gate-sky"><svg viewBox="0 0 1000 100" preserveAspectRatio="none"><g fill="#7a2468" transform="translate(0 -6)">${towers}</g><g fill="#2c1038" transform="translate(-260 22) scale(1.5 .8)">${towers}</g></svg></div>
      <div class="gate-card">
        <p class="gate-title"><span>Grand Theft Auto</span> New York City</p>
        <h1>For adults only, 18+</h1>
        <p>Violence, blood and gore, crime and strong language. There are flashing lights: turning on “Reduce motion” in your system settings makes them gentle.</p>
        <p>By playing you confirm that you are at least 18.</p>
        <div class="gate-buttons">
          <button type="button" class="enter">Play</button>
          <button type="button" class="leave">Leave</button>
        </div>
        <div class="gate-load"><i></i></div><p class="gate-tip"></p>
      </div>
    </main>`;

  const enter = root.querySelector<HTMLButtonElement>('.enter')!;
  enter.addEventListener('click', () => {
    enter.disabled = true;
    root.querySelector<HTMLElement>('.gate-buttons')!.hidden = true;
    root.querySelector('.gate-load')!.classList.add('on');
    root.querySelector('.gate-tip')!.textContent = TIPS[Math.floor(Math.random() * TIPS.length)]!;
    onEnter();
  });
  root.querySelector('.leave')!.addEventListener('click', () => {
    if (host) return host.postMessage('home');
    showMessage(root, 'You left', 'Nothing from the game was loaded. You can close this tab.');
  });
}

/** How far along the start is, 0 to 1. */
export function showProgress(share: number): void {
  const bar = document.querySelector<HTMLElement>('.gate-load i');
  if (bar) bar.style.transform = `scaleX(${share})`;
}

export function showMessage(root: HTMLElement, title: string, body: string): void {
  root.innerHTML = `<main class="gate"><div class="gate-card"><h1></h1><p></p></div></main>`;
  root.querySelector('h1')!.textContent = title;
  root.querySelector('p')!.textContent = body;
}
