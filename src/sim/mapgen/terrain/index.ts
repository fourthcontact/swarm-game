// Terrain for a generated map (#342, split in #343): the forms' plans, then
// crystals, caves, walls, crystals again on open maps, then nebula and rift.
// Every part draws from the one rng, in this order.
import { Rng } from '../../rng';
import { Terrain, capsuleDist, emptyTerrain, type TerrainSpec } from '../../terrain';
import { fairestCave } from '../caves';
import type { Frame } from '../frame';
import type { CaveParams, TerrainParams } from '../params';
import { heightAt, terrainContext } from './context';
import { placeCrystals } from './crystals';
import { fieldContext } from './fields';
import { placeWalls } from './forms';
import { nebulaPlacer } from './nebula';
import { riftPlacer } from './rift';

/**
 * How high the ground is at a point of a noise or warrens map (0 low to 1
 * high; -1 in rock or off the grid), for tests and dev tools (#114). Kept
 * beside the spec, not in it, so it never goes out with a match.
 */
export const groundHeight = new WeakMap<TerrainSpec, (x: number, y: number) => number>();

export function generateTerrain(rng: Rng, tp: TerrainParams, cp: CaveParams | null, f: Frame): TerrainSpec {
  const spec = emptyTerrain();
  if (tp.walls <= 0 && tp.nebula <= 0 && tp.rifts <= 0 && tp.crystals <= 0 && !cp) return spec;
  const { w, h, polarOf } = f;
  const ctx = terrainContext(rng, tp, cp, f, spec);
  const { scale, R } = ctx;
  if (ctx.grid?.height) groundHeight.set(spec, (x, y) => heightAt(ctx, ...polarOf(x, y)));

  const early = !!cp || f.form === 'islands';
  if (tp.crystals > 0 && early) placeCrystals(ctx, (x, y, n) => Math.sqrt((x - n.x) ** 2 + (y - n.y) ** 2), () => true);

  // ---- caves ------------------------------------------------------------
  // Carved before the walls, so wall checks see the rock.
  if (cp) spec.cave = fairestCave(rng, cp, f, ctx.crystalPolar, spec.crystals[0]?.r ?? 0, scale, ctx.grid);
  ctx.caveT = spec.cave ? new Terrain(spec, w, h) : null;
  placeWalls(ctx);

  const ground = new Terrain({ walls: spec.walls, fields: [], crystals: [], cave: spec.cave }, w, h);
  if (tp.crystals > 0 && !early) {
    placeCrystals(
      ctx,
      (x, y, n) => ground.pathDist(x, y, n.x, n.y, 0),
      (x, y) => ground.clearance(x, y) > R + 16 && spec.fields.every((o) => o.kind !== 'rift' || capsuleDist(o, x, y) > o.r + R + 10),
    );
  }

  // ---- fields ---------------------------------------------------------
  const fc = fieldContext(ctx, ground);
  // The cloud count is drawn before the rift count.
  const nebula = nebulaPlacer(fc);
  const rift = riftPlacer(fc);
  // In turns, so neither crowds the other out.
  for (let k = 0; k < Math.max(nebula.count, rift.count); k++) {
    if (k < nebula.count) nebula.place(k);
    if (k < rift.count) rift.place(k);
  }

  return spec;
}
