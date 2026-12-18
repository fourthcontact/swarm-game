/**
 * Bundle report and size budget (#197).
 *
 *   npx vite-node scripts/bundle.ts                 # build, list chunks, check the budget
 *   npx vite-node scripts/bundle.ts --modules       # also list the entry chunk by module, with gzip estimates
 *   npx vite-node scripts/bundle.ts --modules 30    # only its 30 biggest modules, and the 30 biggest of every other chunk
 *   npx vite-node scripts/bundle.ts --why proxy     # the import chain that pulls each matching module into the entry chunk
 *
 * Builds with the project's vite config, in memory (dist/ is left alone), and prints each JS chunk's minified and gzipped size. Exits 1 if the entry
 * chunk's gzipped size is over BUDGET_KB: that is the code every visit parses
 * before the menu shows. It also exits 1 if a module in NOT_IN_ENTRY lands in
 * the entry chunk.
 *
 * Module sizes (#493): `src` is Rollup's rendered length, before minification.
 * `min` is that code minified on its own, and `gz~` is its share of the
 * chunk's real gzipped size, split in proportion to each module gzipped on its
 * own. Both are estimates: the real chunk is minified and compressed as one.
 */
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, transformWithEsbuild, type Plugin } from 'vite';
import type { OutputChunk } from 'rollup';

/** Gzipped size limit of the entry chunk, in kB (1000 bytes, as Vite prints it). Raise it on purpose, not to make CI pass. */
export const BUDGET_KB = 173; // playtest (#456): attune and the start picker together; main stays at 171

/**
 * Tools and dev-only code that must load on first use, never with the menu
 * (#493). Paths are relative to the repo root; a trailing / means a folder.
 */
export const NOT_IN_ENTRY = ['src/proxy/', 'src/net/transport/harness.ts', 'src/net/transport/fake.ts', 'src/app/dev/overlay.ts', 'src/app/dev/scenes.ts', 'src/campaign/briefings.ts', 'src/game/tutorial/run.ts', 'src/ui/menu/controls.ts'];

const args = process.argv.slice(2);
const flag = (name: string) => args.indexOf(name);
const modulesAt = flag('--modules');
const listModules = modulesAt >= 0;
const limit = listModules && /^\d+$/.test(args[modulesAt + 1] ?? '') ? Number(args[modulesAt + 1]) : Infinity;
const whyAt = flag('--why');
const why = whyAt >= 0 ? args[whyAt + 1] : undefined;
if (whyAt >= 0 && (!why || why.startsWith('--'))) throw new Error('--why needs part of a module path, e.g. --why proxy');

const root = fileURLToPath(new URL('..', import.meta.url));
const rel = (id: string) => id.replace(root, '');

const chunks: OutputChunk[] = [];
/** Static imports of each module, for --why. */
const imports = new Map<string, readonly string[]>();
const report: Plugin = {
  name: 'bundle-report',
  generateBundle(_opts, bundle) {
    for (const f of Object.values(bundle)) if (f.type === 'chunk') chunks.push(f);
    for (const id of this.getModuleIds()) imports.set(id, this.getModuleInfo(id)?.importedIds ?? []);
  },
};

await build({ logLevel: 'warn', plugins: [report], build: { write: false } });

const kb = (n: number) => (n / 1000).toFixed(1).padStart(7);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const rows = chunks
  .map((c) => ({ c, min: bytes(c.code), gz: gzipSync(c.code).length }))
  .sort((a, b) => Number(b.c.isEntry) - Number(a.c.isEntry) || b.min - a.min || a.c.fileName.localeCompare(b.c.fileName));
const entry = rows.find((r) => r.c.isEntry);
if (!entry) throw new Error('no entry chunk');

/** The entry chunk by module: rendered, minified alone, and an estimate of its gzipped share. */
async function entryModules(): Promise<{ id: string; src: number; min: number; gz: number }[]> {
  const mods = await Promise.all(
    Object.entries(entry!.c.modules).map(async ([id, m]) => {
      const code = m.code ?? '';
      const min = code ? (await transformWithEsbuild(code, 'm.js', { minify: true, loader: 'js' })).code : '';
      return { id: rel(id), src: m.renderedLength, min: bytes(min), alone: min ? gzipSync(min).length : 0 };
    }),
  );
  const total = mods.reduce((s, m) => s + m.alone, 0) || 1;
  return mods
    .map(({ id, src, min, alone }) => ({ id, src, min, gz: (alone / total) * entry!.gz }))
    .sort((a, b) => b.gz - a.gz || a.id.localeCompare(b.id));
}

console.log('chunk                                        min kB   gzip kB');
for (const { c, min, gz } of rows) {
  console.log(`${(c.isEntry ? '* ' : '  ') + c.fileName.padEnd(42)}${kb(min)}  ${kb(gz)}`);
  if (!listModules) continue;
  if (c.isEntry) {
    console.log('       src kB   min kB   gz~ kB');
    for (const m of (await entryModules()).slice(0, limit)) console.log(`      ${kb(m.src)}  ${kb(m.min)}  ${kb(m.gz)}  ${m.id}`);
  } else {
    const mods = Object.entries(c.modules)
      .map(([id, m]) => [rel(id), m.renderedLength] as const)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit);
    for (const [id, n] of mods) console.log(`      ${kb(n)}  ${id}`);
  }
}

/** The shortest chain of static imports from the entry to `target`. */
function chainTo(target: string): string[] | null {
  const start = entry!.c.facadeModuleId;
  if (!start) return null;
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === target) {
      const path: string[] = [];
      for (let at: string | null = id; at !== null; at = prev.get(at) ?? null) path.unshift(rel(at));
      return path;
    }
    for (const next of imports.get(id) ?? []) {
      if (prev.has(next)) continue;
      prev.set(next, id);
      queue.push(next);
    }
  }
  return null;
}

const inEntry = Object.keys(entry.c.modules);
if (why) {
  const hits = inEntry.filter((id) => rel(id).includes(why));
  console.log(`\nwhy "${why}" is in the entry chunk:${hits.length ? '' : ' no module in it matches'}`);
  for (const id of hits) console.log(`  ${(chainTo(id) ?? [rel(id)]).join('\n    -> ')}`);
}

const banned = inEntry.map(rel).filter((id) => NOT_IN_ENTRY.some((p) => (p.endsWith('/') ? id.startsWith(p) : id === p)));
for (const id of banned) console.log(`\n${id} is in the entry chunk but is listed in NOT_IN_ENTRY:\n  ${(chainTo(root + id) ?? [id]).join('\n    -> ')}`);

const over = entry.gz > BUDGET_KB * 1000;
console.log(`\nentry chunk: ${kb(entry.gz).trim()} kB gzipped, budget ${BUDGET_KB} kB${over ? ': OVER BUDGET' : ''}`);
if (over || banned.length) process.exit(1);
