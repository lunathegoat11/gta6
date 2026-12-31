/** 18+ gate, shown on every visit. */
export function showWarning(root: HTMLElement, onEnter: () => void): void {
  root.innerHTML = `
    <main class="gate">
      <div class="gate-card">
        <p class="gate-title">Crosstown</p>
        <h1><span class="gate-age">18+</span> Adults only</h1>
        <p>This game contains violence, blood and gore, crime and strong language.
           It is intended for people aged 18 or over.</p>
        <p>It has flashing lights. Turning on “Reduce motion” in your system settings makes them gentle.</p>
        <p>By choosing Enter you confirm that you are at least 18.</p>
        <div class="gate-buttons">
          <button type="button" class="enter">Enter</button>
          <button type="button" class="leave">Leave</button>
        </div>
      </div>
    </main>`;

  const enter = root.querySelector<HTMLButtonElement>('.enter')!;
  enter.addEventListener('click', () => {
    enter.disabled = true;
    enter.textContent = 'Loading…';
    onEnter();
  });
  root.querySelector('.leave')!.addEventListener('click', () => {
    showMessage(root, 'You left', 'Nothing from the game was loaded. You can close this tab.');
  });
}

export function showMessage(root: HTMLElement, title: string, body: string): void {
  root.innerHTML = `<main class="gate"><div class="gate-card"><h1></h1><p></p></div></main>`;
  root.querySelector('h1')!.textContent = title;
  root.querySelector('p')!.textContent = body;
}
