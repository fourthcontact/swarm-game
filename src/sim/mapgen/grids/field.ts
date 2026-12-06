// The rock grid of the noise and warrens cave modes (#342).
import { dcos, dsin, fbm, ridged } from '../../mathx';
import type { Rng } from '../../rng';
import type { Frame } from '../frame';
import type { CaveParams } from '../params';
import { FIELD_CELL, floodOpen, polarGrid, type FieldGrid } from './polar';

/** A 'noise' cave's field when none is given. */
const NOISE_FIELD: NonNullable<CaveParams['field']> = { kind: 'fbm', threshold: 0.63, scale: 4, warp: 0.3 };

/**
 * The cell grid for the 'noise' and 'ca' cave modes (#98): a polar grid over
 * player 0's sector whose angle wraps round (the next sector is the same grid
 * turned), so every sector gets the same rock and the borders join up
 * without a seam. 'noise' thresholds warped fBm or ridged noise, sampled
 * round a circle so it wraps too; 'ca' grows caverns with a cellular automaton.
 */
export function fieldGrid(rng: Rng, cp: CaveParams, f: Pick<Frame, 'sector' | 'pos' | 'w' | 'h'>): FieldGrid {
  const { sector } = f;
  // Cells no wider than FIELD_CELL anywhere: the capsules have a fixed
  // radius, and stretched cells would leave seams between them on wide maps.
  const grid = polarGrid(f, 0.12, cp.mode === 'ca' ? 1.22 : 1.1, FIELD_CELL);
  const { rows, cols, rock, rAt, aAt } = grid;
  if (cp.mode === 'noise') {
    const { kind, threshold, scale, warp } = cp.field ?? NOISE_FIELD;
    const seed = rng.int(0x7fffffff);
    const height = (grid.height = new Float64Array(rows * cols));
    /** Warped noise at polar (r, a), on a true circle so features come out round. */
    const at = (r: number, a: number) => {
      let x = r * dcos(a) * scale, y = r * dsin(a) * scale;
      if (warp > 0) {
        const wx = fbm(x + 5.2, y + 1.3, seed + 7, 3), wy = fbm(x + 1.7, y + 9.2, seed + 11, 3);
        x += (wx - 0.5) * warp * 4;
        y += (wy - 0.5) * warp * 4;
      }
      return kind === 'fbm' ? fbm(x, y, seed) : ridged(x, y, seed);
    };
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        // Near a border, blend in the noise from the far side of the sector:
        // at the border both sides read the same mix, so there's no seam.
        const a = aAt(j), r = rAt(i);
        const e = Math.min(1, Math.max(0, (Math.abs(a) / sector - 0.3) / 0.2));
        const wt = 0.5 * e * e * (3 - 2 * e);
        const v = wt > 0 ? (1 - wt) * at(r, a) + wt * at(r, a - Math.sign(a) * sector) : at(r, a);
        rock[i * cols + j] = v > threshold ? 1 : 0;
        height[i * cols + j] = v;
      }
    }
    // Fill enclosed pockets: open ground walled off from both the middle and
    // the rim would be unreachable (tunnels are only cut between chambers).
    // A first pass on the grid; fairestCave checks the real ground after.
    const seeds: number[] = [];
    for (let j = 0; j < cols; j++) for (const i of [0, rows - 1]) if (!rock[i * cols + j]) seeds.push(i * cols + j);
    const seen = floodOpen(grid, seeds);
    for (let k = 0; k < rock.length; k++) if (!rock[k] && !seen[k]) rock[k] = 1;
  } else {
    // Caverns: random fill, then a few rounds of "rock if most neighbors are".
    for (let k = 0; k < rock.length; k++) rock[k] = rng.next() < 0.47 ? 1 : 0;
    const next = new Uint8Array(rock.length);
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          let n = 0;
          for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
              if (!di && !dj) continue;
              const ii = i + di;
              // Off the outside counts as rock; the middle as open.
              if (ii >= rows) n++;
              else if (ii >= 0) n += rock[ii * cols + ((j + dj + cols) % cols)];
            }
          }
          const k = i * cols + j;
          next[k] = n >= 5 || (rock[k] && n >= 4) ? 1 : 0;
        }
      }
      rock.set(next);
    }
    // Height: the share of rock within two cells.
    const height = (grid.height = new Float64Array(rows * cols));
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        let n = 0, m = 0;
        for (let di = -2; di <= 2; di++) {
          for (let dj = -2; dj <= 2; dj++) {
            const ii = i + di;
            m++;
            if (ii >= rows || (ii >= 0 && rock[ii * cols + ((j + dj + cols) % cols)])) n++;
          }
        }
        height[i * cols + j] = n / m;
      }
    }
  }
  return grid;
}
