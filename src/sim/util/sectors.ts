import type { Capsule } from '../terrain';

/** What a sector copy needs from mapgen's frame: P sectors of `sector` radians from `base`. */
export interface SectorFrame {
  P: number;
  sector: number;
  base: number;
  pos: (r: number, a: number) => [number, number];
}

/**
 * Copy a capsule given in sector 0's polar terms (radius, angle offset from
 * `base`) into every sector, pushing one px capsule per sector onto `out`,
 * sector 0 first (#325). Rotational symmetry: every start gets the same map.
 */
export function pushSectorCopies(f: SectorFrame, r1: number, a1: number, r2: number, a2: number, rad: number, out: Capsule[]): void {
  const { P, sector, base, pos } = f;
  for (let k = 0; k < P; k++) {
    const [x1, y1] = pos(r1, base + a1 + k * sector);
    const [x2, y2] = pos(r2, base + a2 + k * sector);
    out.push({ x1, y1, x2, y2, r: rad });
  }
}
