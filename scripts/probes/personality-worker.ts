// A games.ts worker for personality-probe (#461): plays the games it's sent, one at a time.
import { parentPort } from 'node:worker_threads';
import '../env';
import { playPers, type PersGame } from './personality-match';

parentPort!.on('message', ({ id, game }: { id: number; game: PersGame }) => {
  try {
    parentPort!.postMessage({ id, stats: playPers(game) });
  } catch (e) {
    parentPort!.postMessage({ id, error: e instanceof Error ? e.stack : String(e) });
  }
});
