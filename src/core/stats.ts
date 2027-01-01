/** What the player has done so far. Everything is a plain number, so it can be saved as it is. */
export const START_STATS = {
  played: 0, driven: 0, walked: 0, fastest: 0, airtime: 0, crashes: 0, stolen: 0, nearMisses: 0, kills: 0, headshots: 0, shots: 0, hits: 0,
  wasted: 0, busted: 0, escapes: 0, worstStars: 0, earned: 0, spent: 0, fares: 0, deliveries: 0, patients: 0, criminals: 0, races: 0, packages: 0, cars: 0, robberies: 0, snatchers: 0,
};
export type Stats = typeof START_STATS;

export const stats: Stats = { ...START_STATS };

export function restoreStats(kept: Partial<Stats> | undefined): void {
  for (const k of Object.keys(START_STATS) as (keyof Stats)[]) {
    const v = Number(kept?.[k]);
    stats[k] = Number.isFinite(v) && v > 0 ? v : 0;
  }
}

/** Goals, from the story down to the last hidden package: each with how much of the whole it is worth. */
export const GOALS: { name: string; most: number; weight: number; of: (s: Stats, story: number) => number }[] = [
  { name: 'Story', most: 5, weight: 40, of: (_, story) => story },
  { name: 'Hidden packages', most: 20, weight: 12, of: (s) => s.packages },
  { name: 'Cars for the list', most: 6, weight: 10, of: (s) => s.cars },
  { name: 'Street races won', most: 3, weight: 10, of: (s) => s.races },
  { name: 'Taxi fares', most: 12, weight: 7, of: (s) => s.fares },
  { name: 'Deliveries', most: 9, weight: 5, of: (s) => s.deliveries },
  { name: 'Patients saved', most: 10, weight: 8, of: (s) => s.patients },
  { name: 'Criminals stopped', most: 8, weight: 8, of: (s) => s.criminals },
];

export const completion = (story: number): number => GOALS.reduce((sum, g) => sum + (Math.min(g.most, g.of(stats, story)) / g.most) * g.weight, 0);
