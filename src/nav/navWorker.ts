import { buildSquare, ready, type Shapes, type Square } from './navmesh';

/** Makes squares of the navmesh away from the game, which never has to wait for them. */
let shapes: Shapes | null = null;
const started = ready();

const scope = self as unknown as { onmessage: (e: MessageEvent<{ shapes?: Shapes; square?: Square }>) => void; postMessage(m: unknown, move?: Transferable[]): void };
scope.onmessage = ({ data }) => {
  if (data.shapes) shapes = data.shapes;
  const { square } = data;
  if (!square) return;
  started.then(() => {
    const tile = buildSquare(shapes!, square);
    scope.postMessage({ square, tile }, tile ? [tile.buffer] : []);
  }).catch((e: unknown) => scope.postMessage({ failed: String(e instanceof Error ? e.stack : e) }));
};
