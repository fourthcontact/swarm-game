// Plays proxy matches (proxy-match.ts) on worker threads (#457), the way the
// balance pool does (scripts/balance/pool.ts): the worker is bundled with
// esbuild, so probes keep running under vite-node. No cache: every run plays.
//   WORKERS=8   threads (default 8)
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CACHE_DIR, sha } from '../balance/cache';
import type { Game, Stats } from './proxy-match';

/** Each game's stats, in the order of `games`. */
export async function playAll(games: Game[], workers = Number(process.env.WORKERS ?? 8)): Promise<Stats[]> {
  if (!(workers >= 1)) throw new Error(`WORKERS must be a number of threads, not ${process.env.WORKERS}`);
  const out = await build({
    entryPoints: [fileURLToPath(new URL('./game-worker.ts', import.meta.url))],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'warning',
  });
  const bundle = out.outputFiles[0].text;
  mkdirSync(CACHE_DIR, { recursive: true });
  const file = join(CACHE_DIR, `games-${sha(bundle).slice(0, 16)}.mjs`);
  writeFileSync(file, bundle);
  const results: Stats[] = new Array(games.length);
  let next = 0;
  const run = (w: Worker) =>
    new Promise<void>((resolve, reject) => {
      const give = () => {
        if (next >= games.length) return resolve();
        const id = next++;
        w.postMessage({ id, game: games[id] });
      };
      w.on('message', (m: { id: number; stats?: Stats; error?: string }) => {
        if (m.error !== undefined) return reject(new Error(`game ${m.id} failed: ${m.error}`));
        results[m.id] = m.stats!;
        give();
      });
      w.on('error', reject);
      // A worker that dies without an error (out of memory, say) would leave its game pending forever.
      w.on('exit', (code) => reject(new Error(`a game worker exited (code ${code}) with games left`)));
      give();
    });
  const pool = Array.from({ length: Math.max(1, Math.min(workers, games.length)) }, () => new Worker(file));
  try {
    await Promise.all(pool.map(run));
  } finally {
    await Promise.all(pool.map((w) => w.terminate()));
  }
  return results;
}
