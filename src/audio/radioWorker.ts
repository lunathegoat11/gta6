import { play, type StationId } from './radio';

/** Makes the music away from the game: a song takes longer to write than a frame lasts. */
const scope = self as unknown as { onmessage: (e: MessageEvent<{ id: StationId; rate: number }>) => void; postMessage(m: unknown, move: Transferable[]): void };
scope.onmessage = ({ data: { id, rate } }) => {
  const [left, right] = play[id](rate);
  scope.postMessage({ id, left, right }, [left.buffer, right.buffer]);
};
