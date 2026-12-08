// Layouts that change a map's shape, not just where its nests go (#409):
// sides and strip start each team together in one sector of its own; hubs
// and rim crowd the nests into pockets or out to the edge. layout.ts holds
// the rest and places them all.
import { PI, TAU, datan2, dcos, dsin } from '../mathx';
import type { LayoutSpec } from './layout';
import type { MapLayout } from './params';

/** A long map's shapes (strip), width over height: only with two sides, so both halves stay alike. */
export const LONG_ASPECTS: readonly number[] = [2.4, 2.7, 3];

/**
 * Who starts where with a layout that puts teams together (#409): one sector
 * per team, the team's players side by side in it, in seat order. Null
 * without teams, with fewer than two, with one player a team, or with uneven
 * teams: rotation can't make a 3v2 fair, so those get a sector per player.
 */
export function teamSectors(teams: readonly number[] | undefined, players: number): number[][] | null {
  if (!teams || teams.length !== players) return null;
  const groups: number[][] = [];
  const at = new Map<number, number[]>();
  teams.forEach((t, i) => {
    let g = at.get(t);
    if (!g) at.set(t, (g = [])), groups.push(g);
    g.push(i);
  });
  if (groups.length < 2 || groups[0].length < 2 || groups.some((g) => g.length !== groups[0].length)) return null;
  return groups;
}

/** The shape layouts. `lanes`: the lanes layout's sampler, which a strip with more than two sides falls back to. */
export function shapeLayouts(laneSampler: LayoutSpec['sampler']): Record<Extract<MapLayout, 'sides' | 'strip' | 'hubs' | 'rim'>, LayoutSpec> {
  return {
    sides: {
      center: 'hive2',
      naturals: 'one',
      spacing: 1,
      sides: true,
      // a spiral's arm would string a team's nests out along one line
      forms: ['classic', 'ring', 'river', 'islands'],
      sampler: (rng, c) => () => [rng.range(0.28, 1.0), rng.range(-0.46, 0.46) * c.sector],
    },
    strip: {
      center: 'hive2',
      naturals: 'one',
      spacing: 0.9,
      extra: 1,
      sides: true,
      long: LONG_ASPECTS,
      forms: ['classic', 'river', 'islands'],
      sampler: (rng, c) => {
        // With two sides each sector is half the map: lanes run along it, from
        // the far end to the middle. Fewer sides fall back to the lanes layout's routes.
        if (c.sector < PI - 1e-9) return laneSampler(rng, c);
        const lanes = rng.next() < 0.5 ? [-0.55, 0, 0.55] : [-0.4, 0.4];
        return () => {
          // In the ellipse's own units: u along the map (−1 is player 0's end), v across it.
          const u = -rng.range(0.14, 0.98), v = lanes[rng.int(lanes.length)] + rng.range(-0.06, 0.06);
          let a = datan2(v, u) - c.base;
          a -= TAU * Math.floor((a + PI) / TAU);
          return [Math.sqrt(u * u + v * v), a];
        };
      },
    },
    hubs: {
      center: 'crystal',
      naturals: 'one',
      spacing: 0.66,
      extra: 1,
      rocky: true,
      forms: ['classic', 'islands'],
      minGap: 64,
      sampler: (rng, c) => {
        // Two or three pockets through the sector, well apart; nests crowd into them.
        const hubs: [number, number][] = [];
        const want = 2 + rng.int(2);
        for (let t = 0; t < 40 && hubs.length < want; t++) {
          const r = rng.range(0.34, 0.92), a = rng.range(-0.4, 0.4) * c.sector;
          const far = (o: [number, number]) => (o[0] - r) ** 2 + ((o[1] - a) * Math.max(r, o[0])) ** 2 > 0.3 ** 2;
          if (hubs.every(far) && far([c.capR, 0])) hubs.push([r, a]);
        }
        if (!hubs.length) hubs.push([0.55, 0.3 * c.sector]);
        return () => {
          const [r, a] = hubs[rng.int(hubs.length)];
          const off = rng.range(0.3, 1) * 115, t = rng.range(0, TAU);
          return [r + (off * dcos(t)) / c.unit, a + (off * dsin(t)) / c.unit / r];
        };
      },
    },
    rim: {
      center: 'crystal',
      naturals: 'one',
      spacing: 0.78,
      extra: 1,
      forms: ['classic', 'ring', 'river', 'islands'],
      sampler: (rng, c) => () => {
        const u = rng.next();
        return [1.02 - 0.4 * u * u, rng.range(-0.48, 0.48) * c.sector];
      },
    },
  };
}
