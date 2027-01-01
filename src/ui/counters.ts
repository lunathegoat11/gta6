import { ENOUGH } from '../player/drink';
import { RENT, type Living } from '../life/home';
import type { Player } from '../player/player';
import { GARMENTS, type Wardrobe } from '../player/wardrobe';
import { GUNS, SPECS, type Arsenal, type Gun } from '../weapons/arsenal';
import type { ShopPlan } from '../world/block';
import type { Counter } from './shopMenu';

const ARMOR = 350;

/** What there is to eat and drink: how much health it gives back, and how much it goes to the head. */
const FOOD = [
  { name: 'Coca-Cola', note: 'Ice cold', price: 3, health: 0.1, color: 0xc0151b },
  { name: 'Hot dog', note: 'With everything', price: 5, health: 0.22, color: 0xc7792a },
  { name: 'Bacon, egg and cheese', note: 'On a roll, salt pepper ketchup', price: 8, health: 0.45, color: 0xe2b13c },
  { name: 'First aid kit', note: 'Patches up everything', price: 45, health: 1, color: 0xe9e6df },
];
const DRINKS = [
  { name: 'Water', note: 'Clears the head', price: 4, health: 0.05, booze: -0.5, color: 0x9ec7dd },
  { name: 'Heineken', note: 'Cold, in the bottle', price: 9, health: 0.03, booze: 0.14, color: 0x1f7a35 },
  { name: 'Modelo with lime', note: 'Goes down easy', price: 9, health: 0.03, booze: 0.14, color: 0xd6a832 },
  { name: 'Patrón shot', note: 'Salt, lime, regret', price: 12, health: 0, booze: 0.24, color: 0xe6dfc4 },
  { name: "Jack Daniel's", note: 'Straight', price: 14, health: 0, booze: 0.26, color: 0x9a5a1c },
  { name: 'Vodka Red Bull', note: 'For dancing', price: 16, health: 0.05, booze: 0.24, color: 0xd9b84a },
  { name: 'Hennessy', note: 'For those who had a good day', price: 22, health: 0, booze: 0.3, color: 0x7a3010 },
  { name: 'Long Island Iced Tea', note: 'Five kinds of trouble in one glass', price: 24, health: 0, booze: 0.48, color: 0x6a2c14 },
];

export interface Customer {
  arsenal: Arsenal;
  player: Player;
  wardrobe: Wardrobe;
  pictures: Record<Gun, string>;
  /** Clothes were changed. */
  dressed(): void;
  /** Something with alcohol, or water. */
  drank(booze: number): void;
  /** How much of it is in them already. */
  had(): number;
  /** Something to eat: how filling it is. */
  ate(amount: number): void;
  /** Starts a delivery shift. Returns what the boss says. */
  hire(): string;
  /** What the store says about working there. */
  work(): string;
  /** Money changed hands, or didn't. */
  paid(did: boolean): void;
}

/** What each shop sells. */
export function counterOf(kind: ShopPlan['kind'] | 'cart', c: Customer, name = ''): Counter {
  const { arsenal, player } = c;
  const pay = (price: number): boolean => {
    const can = arsenal.cash >= price;
    if (can) arsenal.cash -= price;
    c.paid(can);
    return can;
  };
  const POOR = 'Come back when you have the money.';
  if (kind === 'guns') return {
    title: 'Hollow Point Guns',
    greeting: arsenal.owned.length ? 'Back again. What do you need?' : 'Have a look around. Everything works.',
    offers: () => [
      ...GUNS.map((gun) => {
        const s = SPECS[gun];
        const has = arsenal.has(gun);
        return {
          name: s.name, price: has ? s.box.price : s.price, tag: has ? 'ammo' : 'buy', picture: c.pictures[gun],
          note: has ? `Yours. ${arsenal.ammo(gun)} rounds. A box holds ${s.box.rounds}` : `${s.magazine} rounds${s.auto ? ', fires while you hold' : ''}`,
          bars: [['Power', (s.harm * s.pellets) / 1.6], ['Speed', 0.09 / s.haste + (s.auto ? 0.1 : 0)], ['Reach', s.range / 120]] as [string, number][],
        };
      }),
      { name: 'Body armor', note: player.armor > 0 ? `You have ${Math.round(player.armor * 100)}% left` : 'Takes most of a bullet', price: ARMOR, tag: 'buy', color: 0x2b3a55 },
    ],
    buy: (i) => {
      const gun = GUNS[i];
      if (!gun) {
        if (player.armor >= 1) return 'You are wearing one already.';
        if (!pay(ARMOR)) return POOR;
        player.armor = 1;
        return 'Keep it zipped up.';
      }
      const result = arsenal.buy(gun);
      c.paid(result === 'gun' || result === 'ammo');
      return { gun: 'Good choice. Two magazines are on the house.', ammo: `There you go. ${SPECS[gun].box.rounds} rounds.`, poor: POOR, full: 'You could not carry any more of those.' }[result];
    },
  };
  if (kind === 'clothes') return {
    title: 'Threadbare',
    greeting: 'New look? Nobody will know it is you.',
    offers: () => GARMENTS.map((g) => ({
      name: g.name, note: c.wardrobe.wearing(g) ? 'You have it on' : c.wardrobe.has(g) ? 'Yours' : { top: 'Jacket', pants: 'Pants', shoes: 'Shoes', head: 'Hat' }[g.kind],
      price: c.wardrobe.has(g) ? 0 : g.price, tag: c.wardrobe.has(g) ? 'wear' : 'buy', color: g.color,
    })),
    buy: (i) => {
      const g = GARMENTS[i]!;
      if (c.wardrobe.wearing(g)) return 'You are wearing it.';
      const cost = c.wardrobe.wear(g, arsenal.cash);
      if (cost === null) {
        c.paid(false);
        return POOR;
      }
      pay(cost);
      c.dressed();
      return 'Looks good on you.';
    },
  };
  const bar = kind === 'club';
  const cart = kind === 'cart';
  const goods = bar ? DRINKS : FOOD;
  return {
    title: bar ? 'Afterimage' : cart ? name : 'Corner Store',
    greeting: bar ? 'What are you having?' : cart ? 'Next! What do you want on it?' : 'Hey boss. What can I get you?',
    offers: () => [...goods.slice(0, cart ? 3 : 9).map((g) => ({ ...g, tag: 'buy' })), ...(bar || cart ? [] : [{ name: 'Work: deliver food', note: c.work(), price: 0, label: 'Shift', tag: 'start', color: 0x2f6f4a }])],
    buy: (i) => {
      const g = goods[i];
      if (!g) return c.hire();
      if ('booze' in g && (g.booze as number) > 0 && c.had() >= ENOUGH) return 'You have had enough, friend. Have a water.';
      if (!pay(g.price)) return POOR;
      player.health = Math.min(1, player.health + g.health);
      if ('booze' in g) c.drank(g.booze as number);
      if (!bar) c.ate([0.12, 0.35, 0.6, 0][i]!);
      if (!bar) return 'Have a good one.';
      const had = c.had();
      return had > 0.75 ? 'Last one. I mean it.' : had > 0.45 ? 'Slow down a little.' : 'Cheers.';
    },
  };
}

export interface Tenant {
  living: Living;
  arsenal: Arsenal;
  paid(did: boolean): void;
  /** Off to bed. */
  sleep(): void;
}

/** The door of the Houston Arms. */
export function homeCounter({ living, arsenal, paid, sleep }: Tenant): Counter {
  const pay = (price: number): boolean => {
    const can = arsenal.cash >= price;
    if (can) arsenal.cash -= price;
    paid(can);
    return can;
  };
  return {
    title: living.home ? 'Home' : 'Houston Arms',
    verb: 'confirm',
    greeting: living.home ? `Day ${living.day}. ${living.owed ? `You owe $${living.owed}.` : 'The rent is paid.'}` : 'Studio on the third floor. No pets, no questions.',
    offers: () => living.home ? [
      { name: 'Sleep until morning', note: `Rested, healed and saved. Rent is $${RENT.day} a day`, price: 0, label: 'Bed', tag: 'sleep', color: 0x35507a },
      { name: 'Cook dinner', note: 'Rice and beans, the good kind', price: 9, tag: 'eat', color: 0xc7792a },
      { name: 'Pay what you owe', note: living.owed ? 'Before the landlord asks again' : 'Nothing at the moment', price: living.owed, label: 'Even', tag: 'rent', color: 0x6b6558 },
    ] : [{ name: 'Rent the studio', note: `Then $${RENT.day} a day, paid when you wake up`, price: RENT.move, tag: 'sign', color: 0x2f6f4a }],
    buy: (i) => {
      if (!living.home) {
        if (!pay(RENT.move)) return 'Come back with the first month.';
        living.move();
        return 'Welcome home. Here are the keys.';
      }
      if (i === 0) {
        sleep();
        return 'Good night.';
      }
      if (i === 1) {
        if (!pay(9)) return 'The fridge is empty, and so are your pockets.';
        living.eat(0.7);
        return 'Smells like home.';
      }
      if (!living.owed) return 'You are all paid up.';
      if (!pay(living.owed)) return 'Not enough yet.';
      living.owed = 0;
      return 'That is settled.';
    },
  };
}
