import { execSync } from 'node:child_process';
import { configDefaults, defineConfig } from 'vitest/config';

/** Commit the build came from; recordings store it because replays need the same sim. */
function build(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

// base './' so the built dist/ works from any static host or subfolder.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  define: { __BUILD__: JSON.stringify(build()) },
  test: {
    // Only this checkout's suites (#321). Without a config, a run from the
    // main checkout also ran every worktree's copy under .claude/worktrees/.
    // The include does the filtering; the exclude keeps it so if the include
    // is ever widened.
    include: ['tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, '.claude/**'],
    // Vitest 2 starts the timer after a sync test returns, so it never times
    // out a sync test: all the sim and bot matches are sync. The limit only
    // stops hung async tests, which all finish in under 1.5 s. 30 s also
    // covers every sync test on CI (the slowest takes about 15 s there), in
    // case a later Vitest checks them; the heart matches set their own (#321).
    testTimeout: 30_000,
    // botInternals.test.ts loads the TypeScript compiler (#344). Run it from
    // node_modules as is: transformed, it warns about a missing source map.
    server: { deps: { external: ['typescript'] } },
  },
});
