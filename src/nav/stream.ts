import { shapesOf, type CityMesh, type Ground, type Square } from './navmesh';

/** Keeps making the city walkable, nearest places first, in a thread of its own. Call the result now and then. */
export function streamCity(city: CityMesh, ground: Ground): (x: number, z: number) => void {
  const worker = new Worker(new URL('./navWorker.ts', import.meta.url), { type: 'module' });
  worker.postMessage({ shapes: shapesOf(ground) });
  let waiting: Square | null = null;
  let finished = false;
  worker.onmessage = ({ data }: MessageEvent<{ square: Square; tile: Uint8Array | null; failed?: string }>) => {
    if (data.failed) {
      console.error('Navmesh worker:', data.failed);
      finished = true;
      return;
    }
    city.add(data.square, data.tile);
    waiting = null;
  };
  worker.onerror = (e) => {
    // The blocks that are there stay walkable; the rest of the city stays empty.
    console.error('Navmesh worker:', e.message);
    finished = true;
  };
  return (x, z) => {
    if (waiting || finished) return;
    waiting = city.missing(x, z);
    if (waiting) return worker.postMessage({ square: waiting });
    finished = true;
    worker.terminate();
  };
}
