/** How much of it all someone can take. Kept in the browser, apart from the saved game. */
export interface Settings {
  /** Camera shake, 0 to 1. */
  shake: number;
  volume: number;
  /** Mouse speed compared with the usual. */
  mouse: number;
  /** No strobing lights and no slow-down on hits. */
  gentle: boolean;
}

const KEY = 'crosstown-settings';
const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Those who ask their system for less motion start with less of it. */
export const settings: Settings = { shake: calm ? 0.2 : 1, volume: 1, mouse: 1, gentle: calm };

export function loadSettings(): void {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    for (const k of ['shake', 'volume', 'mouse'] as const) if (typeof kept[k] === 'number' && Number.isFinite(kept[k])) settings[k] = Math.min(2, Math.max(0, kept[k]));
    if (typeof kept.gentle === 'boolean') settings.gentle = kept.gentle;
  } catch { /* nothing kept, or not allowed to look */ }
}

export function keepSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* private window: they last until the tab is closed */ }
}
