// What a map's terrain is made of (#345): the spec mapgen writes and the sim reads.
import { TERRAIN } from '../constants';
import type { Capsule } from './geom';

export type FieldKind = 'nebula' | 'rift';
export interface FieldSpec extends Capsule {
  kind: FieldKind;
}

export interface CrystalSpec {
  x: number;
  y: number;
  r: number;
  /** energy rate as a multiple of TERRAIN.crystalEnergy (default 1): sparse maps have fewer, richer crystals (#114) */
  value?: number;
}

/**
 * Cave rock: solid wherever the zone is (everywhere when zone is null) and no
 * carve is. Carves are the chambers and tunnels.
 */
export interface CaveSpec {
  carves: Capsule[];
  zone: Capsule[] | null;
  /**
   * Open ground mapgen found nobody could reach (#98), as rows of path tiles
   * [x1, x2, y] (tile centres, px): it turns to rock on the rock grid itself,
   * out to the old rock edge.
   */
  fill?: [number, number, number][];
}

export interface TerrainSpec {
  walls: Capsule[];
  fields: FieldSpec[];
  crystals: CrystalSpec[];
  cave?: CaveSpec | null;
}

export const emptyTerrain = (): TerrainSpec => ({ walls: [], fields: [], crystals: [] });

/** Rift damage per second at `heat` ticks of heat (#58): a ramp on heat squared. */
export function riftDps(heat: number): number {
  const { minDps, maxDps, heatTicks } = TERRAIN.rift;
  const f = Math.min(1, heat / heatTicks);
  return minDps + (maxDps - minDps) * f * f;
}
