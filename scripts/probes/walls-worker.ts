// A games.ts worker for walls-probe (#534): plays the games it's sent, one at a time.
import { parentPort } from 'node:worker_threads';
import '../env';
import { playWalls, type WallsGame } from './walls-match';

parentPort!.on('message', ({ id, game }: { id: number; game: WallsGame }) => {
  try {
    parentPort!.postMessage({ id, stats: playWalls(game) });
  } catch (e) {
    parentPort!.postMessage({ id, error: e instanceof Error ? e.stack : String(e) });
  }
});
