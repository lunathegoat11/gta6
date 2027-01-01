/** One line of a menu. */
export interface Offer {
  name: string;
  note: string;
  price: number;
  /** Under the price: buy, ammo, wear. */
  tag: string;
  /** Instead of the price, for things that cost nothing. */
  label?: string;
  picture?: string;
  /** A patch of color instead of a picture. */
  color?: number;
  bars?: [label: string, share: number][];
}

export interface Counter {
  title: string;
  greeting: string;
  /** What Enter does here, if not buying. */
  verb?: string;
  offers(): Offer[];
  /** Buys one. Returns what the seller says. */
  buy(index: number): string;
}

/** A shop's counter: a list to pick from, with keys or the mouse. */
export class ShopMenu {
  open = false;
  private el = document.createElement('section');
  private at = 0;
  private said = '';
  private counter: Counter | null = null;

  constructor(root: HTMLElement, private cash: () => number) {
    this.el.className = 'shop';
    this.el.hidden = true;
    root.append(this.el);
    this.el.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
      if (row) this.buy(Number(row.dataset['row']));
      else if ((e.target as HTMLElement).closest('.shop-close')) this.close();
    });
  }

  show(counter: Counter): void {
    this.open = true;
    this.counter = counter;
    this.at = 0;
    this.el.hidden = false;
    this.el.setAttribute('aria-label', counter.title);
    this.said = counter.greeting;
    this.draw();
  }

  close(): void {
    this.open = false;
    this.el.hidden = true;
  }

  move(by: number): void {
    const n = this.counter!.offers().length;
    this.at = (this.at + by + n) % n;
    this.draw();
  }

  buy(index = this.at): void {
    this.at = index;
    this.said = this.counter!.buy(index);
    this.draw();
  }

  private draw(): void {
    const cash = this.cash();
    const { title, offers } = this.counter!;
    const scrolled = this.el.scrollTop;
    this.el.innerHTML = `
      <header><div><h2>${title}</h2><p>“${this.said}”</p></div><strong>$${cash.toLocaleString('en-US')}</strong></header>
      <ol>${offers().map((o, i) => `<li data-row="${i}" class="${i === this.at ? 'lit' : ''} ${o.price > cash ? 'dear' : ''} ${o.picture ? '' : 'slim'}">
          ${o.picture ? `<img src="${o.picture}" alt="">` : `<s style="background:#${(o.color ?? 0x555555).toString(16).padStart(6, '0')}"></s>`}
          <div><b>${o.name}</b><small>${o.note}</small>
            ${o.bars ? `<div class="bars">${o.bars.map(([label, share]) => `<label>${label}<i><u style="width:${Math.round(Math.min(1, share) * 100)}%"></u></i></label>`).join('')}</div>` : ''}</div>
          <em>${o.price ? `$${o.price.toLocaleString('en-US')}` : (o.label ?? 'Free')}<small>${o.tag}</small></em></li>`).join('')}</ol>
      <footer><span><kbd>W</kbd> <kbd>S</kbd> choose</span><span><kbd>Enter</kbd> ${this.counter!.verb ?? 'buy'}</span><button type="button" class="shop-close"><kbd>E</kbd> leave</button></footer>`;
    this.el.scrollTop = scrolled;
    this.el.querySelector('.lit')?.scrollIntoView({ block: 'nearest' });
  }
}
