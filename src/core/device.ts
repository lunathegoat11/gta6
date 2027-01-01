/** What the game runs on. Phones get thumbs to play with, and a little less of everything to draw. */
const has = typeof window !== 'undefined';
export const TOUCH = has && (/[?&]touch/.test(window.location.search) || (!!window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches));

interface Host { postMessage(message: unknown): void }
/** The app around the page, when there is one. */
export const host: Host | null = has ? ((window as unknown as { webkit?: { messageHandlers?: { crossroads?: Host } } }).webkit?.messageHandlers?.crossroads ?? null) : null;

export const QUALITY = TOUCH
  ? { pixels: 1.35, people: 18, traffic: 16, cityShadow: 2048, nearShadow: 1024, reach: 130, drops: 2600, bullets: 1 }
  : { pixels: 1.5, people: 36, traffic: 24, cityShadow: 4096, nearShadow: 2048, reach: 330, drops: 7000, bullets: 1 };
