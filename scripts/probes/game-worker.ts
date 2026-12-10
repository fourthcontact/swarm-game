// A games.ts worker: plays the proxy matches it's sent, one at a time.
import { parentPort } from 'node:worker_threads';
import '../env';
import { play, type Game } from './proxy-match';

parentPort!.on('message', ({ id, game }: { id: number; game: Game }) => {
  try {
    parentPort!.postMessage({ id, stats: play(game, id) });
  } catch (e) {
    parentPort!.postMessage({ id, error: e instanceof Error ? e.stack : String(e) });
  }
});
