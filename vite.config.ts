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
    // Only this checkout's suites. Without this, a run from the main checkout
    // also ran every copy under .claude/worktrees/ (#321).
    include: ['tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, '.claude/**'],
    // The slowest test without its own timeout takes about 7 s locally and
    // about twice that on CI (#321). Vitest 2 checks the timeout only for
    // async tests, and none of those takes over 1.5 s, so 30 s catches a hang
    // without failing a slow runner.
    testTimeout: 30_000,
  },
});
