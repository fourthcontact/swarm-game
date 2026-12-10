/**
 * Bundle report and size budget (#197).
 *
 *   npx vite-node scripts/bundle.ts            # build, list chunks, check the budget
 *   npx vite-node scripts/bundle.ts top 30     # also list the 30 biggest modules per chunk
 *
 * Builds with the project's vite config, in memory (dist/ is left alone), and prints each JS chunk's minified and gzipped size. Exits 1 if the entry
 * chunk's gzipped size is over BUDGET_KB: that is the code every visit parses
 * before the menu shows. Rollup's per-module sizes are before minification, so
 * use them to compare modules, not as bytes on the wire.
 */
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, type Plugin } from 'vite';
import type { OutputChunk } from 'rollup';

/** Gzipped size limit of the entry chunk, in kB (1000 bytes, as Vite prints it). Raise it on purpose, not to make CI pass. */
export const BUDGET_KB = 168;

const args = process.argv.slice(2);
const top = args[0] === 'top' ? Number(args[1] ?? 20) : 0;

const chunks: OutputChunk[] = [];
const report: Plugin = {
  name: 'bundle-report',
  generateBundle(_opts, bundle) {
    for (const f of Object.values(bundle)) if (f.type === 'chunk') chunks.push(f);
  },
};

await build({ logLevel: 'warn', plugins: [report], build: { write: false } });
const root = fileURLToPath(new URL('..', import.meta.url));

const kb = (n: number) => (n / 1000).toFixed(1).padStart(7);
const rows = chunks
  .map((c) => ({ c, min: new TextEncoder().encode(c.code).length, gz: gzipSync(c.code).length }))
  .sort((a, b) => Number(b.c.isEntry) - Number(a.c.isEntry) || b.min - a.min || a.c.fileName.localeCompare(b.c.fileName));
console.log('chunk                                        min kB   gzip kB');
for (const { c, min, gz } of rows) {
  console.log(`${(c.isEntry ? '* ' : '  ') + c.fileName.padEnd(42)}${kb(min)}  ${kb(gz)}`);
  if (top) {
    const mods = Object.entries(c.modules)
      .map(([id, m]) => [id.replace(root, ''), m.renderedLength] as const)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, top);
    for (const [id, n] of mods) console.log(`      ${kb(n)}  ${id}`);
  }
}
const entry = rows.find((r) => r.c.isEntry);
if (!entry) throw new Error('no entry chunk');
const over = entry.gz > BUDGET_KB * 1000;
console.log(`\nentry chunk: ${kb(entry.gz).trim()} kB gzipped, budget ${BUDGET_KB} kB${over ? ': OVER BUDGET' : ''}`);
if (over) process.exit(1);
