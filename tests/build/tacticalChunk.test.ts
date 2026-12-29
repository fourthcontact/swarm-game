// The built game's Tactical chunk brings everything such a match needs (#456).
// Rollup drops a bare import of a module with no side effects, which once left
// the wall and Convert buttons out: a match could start, then fail to get them.
import type { OutputChunk, RollupOutput } from 'rollup';
import { build } from 'vite';
import { expect, it } from 'vitest';

it('loading the Tactical chunk loads the sim code, the buttons and the drawing', async () => {
  const { output } = (await build({ logLevel: 'warn', build: { write: false } })) as RollupOutput;
  const chunks = new Map(output.filter((c): c is OutputChunk => c.type === 'chunk').map((c) => [c.fileName, c]));
  const tactical = [...chunks.values()].find((c) => c.facadeModuleId?.endsWith('/src/app/tactical.ts'))!;
  const files = new Set([tactical.fileName]);
  for (const f of files) for (const i of chunks.get(f)!.imports) files.add(i);
  const has = (file: string) => [...files].some((f) => Object.keys(chunks.get(f)!.modules).some((id) => id.endsWith(file)));
  for (const file of ['sim/walls.ts', 'sim/pace.ts', 'sim/convert.ts', 'sim/small.ts', 'sim/mapgen/varied.ts', 'game/scale/peek.ts', 'sim/ai/bot/walls.ts', 'sim/ai/bot/pace.ts', 'game/view/wallArt.ts', 'ui/hud/wallButton.ts', 'ui/hud/attune.ts', 'ui/hud/convert.ts', 'ui/hud/concede.ts']) expect(has(`/src/${file}`), file).toBe(true);
}, 60_000);
