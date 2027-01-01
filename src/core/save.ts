import type { Memory } from '../mission/dialogue';
import type { Gigs } from '../life/gigs';
import type { Stats } from './stats';
import type { Life } from '../life/home';
import type { Gun } from '../weapons/arsenal';

const KEY = 'crosstown-game';
const VERSION = 1;

export interface Saved {
  version: number;
  cash: number;
  guns: Partial<Record<Gun, [loaded: number, spare: number]>>;
  armor: number;
  /** Clothes: what is owned and what is on, by name. */
  owned: string[];
  worn: string[];
  guilt: number;
  kills: number;
  memory: Memory;
  /** Missing in games saved before there was an ordinary life to lead. */
  life?: Partial<Life>;
  /** What the player has done, missing in older games. */
  stats?: Partial<Stats>;
  gigs?: Partial<ReturnType<Gigs['pack']>>;
  sky?: { hour: number; weather: string };
}

export function readSave(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return s && s.version === VERSION && typeof s.cash === 'number' && typeof s.memory === 'object' ? s : null;
  } catch {
    return null;
  }
}

export function writeSave(s: Omit<Saved, 'version'>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...s }));
  } catch { /* private window */ }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch { /* nothing to clear */ }
}
