import { GUNS, SPECS, type Arsenal, type Gun } from '../weapons/arsenal';

/** The counter at the gun shop: a list to pick from, with keys or the mouse. */
export class ShopMenu {
  open = false;
  private el = document.createElement('section');
  private at = 0;
  private said = '';

  constructor(root: HTMLElement, private arsenal: Arsenal, private pictures: Record<Gun, string>, private onBuy: (result: ReturnType<Arsenal['buy']>) => void) {
    this.el.className = 'shop';
    this.el.setAttribute('aria-label', 'Gun shop');
    this.el.hidden = true;
    root.append(this.el);
    this.el.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-gun]');
      if (row) this.buy(GUNS.indexOf(row.dataset['gun'] as Gun));
      else if ((e.target as HTMLElement).closest('.shop-close')) this.close();
    });
  }

  show(greeting: string): void {
    this.open = true;
    this.el.hidden = false;
    this.said = greeting;
    this.draw();
  }

  close(): void {
    this.open = false;
    this.el.hidden = true;
  }

  move(by: number): void {
    this.at = (this.at + by + GUNS.length) % GUNS.length;
    this.draw();
  }

  buy(index = this.at): void {
    this.at = index;
    const gun = GUNS[index]!;
    const result = this.arsenal.buy(gun);
    this.said = {
      gun: `Good choice. Two magazines are on the house.`,
      ammo: `There you go. ${SPECS[gun].box.rounds} rounds.`,
      poor: 'Come back when you have the money.',
      full: 'You could not carry any more of those.',
    }[result];
    this.onBuy(result);
    this.draw();
  }

  private draw(): void {
    const { arsenal } = this;
    const bar = (label: string, share: number) => `<label>${label}<i><u style="width:${Math.round(Math.min(1, share) * 100)}%"></u></i></label>`;
    this.el.innerHTML = `
      <header><div><h2>Hollow Point Guns</h2><p>“${this.said}”</p></div><strong>$${arsenal.cash.toLocaleString('en-US')}</strong></header>
      <ol>${GUNS.map((gun, i) => {
        const s = SPECS[gun];
        const has = arsenal.has(gun);
        const price = has ? s.box.price : s.price;
        return `<li data-gun="${gun}" class="${i === this.at ? 'lit' : ''} ${price > arsenal.cash ? 'dear' : ''}">
          <img src="${this.pictures[gun]}" alt="">
          <div><b>${s.name}</b><small>${has ? `Yours. ${arsenal.ammo(gun)} rounds. A box holds ${s.box.rounds}` : `${s.magazine} rounds${s.auto ? ', fires while you hold' : ''}`}</small>
            <div class="bars">${bar('Power', (s.harm * s.pellets) / 1.6)}${bar('Speed', 0.09 / s.haste + (s.auto ? 0.1 : 0))}${bar('Reach', s.range / 120)}</div></div>
          <em>$${price.toLocaleString('en-US')}<small>${has ? 'ammo' : 'buy'}</small></em></li>`;
      }).join('')}</ol>
      <footer><span><kbd>W</kbd> <kbd>S</kbd> choose</span><span><kbd>Enter</kbd> buy</span><button type="button" class="shop-close"><kbd>E</kbd> leave</button></footer>`;
  }
}
