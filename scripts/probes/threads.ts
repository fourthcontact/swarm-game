// Run a probe's games on worker threads (#461), with the probe file as its own
// worker. Import this first, then hand each game's work to `mapJobs`:
//
//   import { mapJobs } from './threads';
//   ...parse args, build `jobs` (plain data: seeds, sizes, settings)...
//   const results = await mapJobs(import.meta.url, jobs, (job) => playOne(job));
//   ...tally and print...
//
// In a worker, the file runs up to `mapJobs` (args, constants, the job list),
// which then answers jobs and never returns, so nothing after it runs there.
// Workers get the same arguments and environment, and console.log is silent
// in them, so a header printed before `mapJobs` prints once. Each job must
// depend only on itself and on settings, never on an earlier job: results
// come back in `jobs` order, the same as a loop would give.
//   WORKERS=8   threads (default 8); WORKERS=1 still uses one worker
import { isMainThread, parentPort } from 'node:worker_threads';
import { playOn } from './games';

if (!isMainThread) console.log = () => {};

export async function mapJobs<J, R>(self: string, jobs: J[], fn: (job: J, i: number) => R | Promise<R>): Promise<R[]> {
  if (isMainThread) return playOn<J, R>(new URL(self), jobs);
  parentPort!.on('message', async ({ id, game }: { id: number; game: J }) => {
    try {
      parentPort!.postMessage({ id, stats: await fn(game, id) });
    } catch (e) {
      parentPort!.postMessage({ id, error: e instanceof Error ? e.stack : String(e) });
    }
  });
  return new Promise<R[]>(() => {});
}

/** True in the probe's own process, false in its workers: guard any output or file writes before `mapJobs` with it. */
export const mainThread = isMainThread;
