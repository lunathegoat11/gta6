/** How much of it all someone can take. Kept in the browser, apart from the saved game. */
export interface Settings {
  /** Camera shake, 0 to 1. */
  shake: number;
  volume: number;
  /** Music in cars and in the club, compared with everything else. */
  music: number;
  /** Mouse speed compared with the usual. */
  mouse: number;
  invert: boolean;
  /** No strobing lights and no slow-down on hits. */
  gentle: boolean;
  /** Markers that float over people and places. */
  markers: boolean;
  /** Short explanations for things met for the first time. */
  tips: boolean;
  /** Frame rate in the corner. */
  fps: boolean;
  /** Sky: the game decides, or always this. */
  weather: 'auto' | 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';
  /** How sharp the picture is, 0.5 to 1. Lower runs faster. */
  sharp: number;
}

const KEY = 'crosstown-settings';
const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Those who ask their system for less motion start with less of it. */
export const settings: Settings = { shake: calm ? 0.2 : 1, volume: 1, music: 0.8, mouse: 1, invert: false, gentle: calm, markers: true, tips: true, fps: false, weather: 'auto', sharp: 1 };

export function loadSettings(): void {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const [k, v] of Object.entries(settings)) {
      const was = kept[k];
      if (typeof was !== typeof v || (typeof was === 'number' && !Number.isFinite(was))) continue;
      Object.assign(settings, { [k]: typeof was === 'number' ? Math.min(2, Math.max(0, was)) : was });
    }
    settings.sharp = Math.max(0.5, Math.min(1, settings.sharp));
  } catch { /* nothing kept, or not allowed to look */ }
}

export function keepSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* private window: they last until the tab is closed */ }
}
