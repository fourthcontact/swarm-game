// Where neutral events happen (#342): swarm entries, Colossus walks and supply drops.
import { NEST_RADIUS } from '../constants';
import { TAU, dcos, dsin } from '../mathx';
import type { Rng } from '../rng';
import { T_RIFT, Terrain, capsuleDist, type TerrainSpec } from '../terrain';
import type { Frame } from './frame';
import type { EventParams, EventSpec } from './params';

export function generateEvents(rng: Rng, params: EventParams, terrain: TerrainSpec, f: Frame): EventSpec {
  const spec: EventSpec = { params, swarmSpawns: [], dropSpots: [], colossusPaths: [] };
  if (!params.swarm && !params.drop && params.colossus.length === 0) return spec;
  const { w, h, P, sector, base, pos, nests } = f;
  const t = new Terrain(terrain, w, h);
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

  // A free point that can walk to the first capital: rock (#98) can wall off
  // a pocket, so step in toward the middle until the ground connects, and
  // failing that toward the capital itself (which always does).
  const cap0 = nests[0];
  const reachable = (x: number, y: number, clear: number): [number, number] => {
    for (const [tx, ty] of [[w / 2, h / 2], [cap0.x, cap0.y]]) {
      for (let k = 0; k <= 12; k++) {
        const p = t.freePoint(x + ((tx - x) * k) / 12, y + ((ty - y) * k) / 12, clear);
        if (Number.isFinite(t.pathDist(p[0], p[1], cap0.x, cap0.y, 0))) return p;
        if (tx === x && ty === y) break;
      }
    }
    return t.freePoint(cap0.x, cap0.y, clear);
  };
  // Dry ground (#212): no rift under a swarm's spread, or it burns up before it reaches the fight.
  const spread = 45;
  const dry = (x: number, y: number): boolean => {
    if (t.flagsAt(x, y) & T_RIFT) return false;
    for (const r of [spread / 2, spread]) {
      for (let k = 0; k < 8; k++) if (t.flagsAt(x + dcos((k * TAU) / 8) * r, y + dsin((k * TAU) / 8) * r) & T_RIFT) return false;
    }
    return true;
  };
  // Clear of the nests too, so a swarm never lands on a garrison (islands are mostly nests).
  const offNests = (x: number, y: number, gap: number) => nests.every((n) => (n.x - x) ** 2 + (n.y - y) ** 2 >= (NEST_RADIUS[n.type] + gap) ** 2);
  // The nearest dry, reachable point to (x, y), in rings outward; null if none.
  const dryNear = (x: number, y: number, clear: number): [number, number] | null => {
    // Near the edge first, keeping well clear of the nests; then closer to them; then anywhere.
    const m = Math.min(w, h);
    for (const [gap, ringMax] of [[110, 0.2 * m], [60, 0.2 * m], [110, m / 2], [60, m / 2]]) {
      for (let r = 0; r <= ringMax; r += 30) {
        const n = r === 0 ? 1 : Math.max(8, Math.round((TAU * r) / 40));
        for (let k = 0; k < n; k++) {
          const qx = x + dcos((k * TAU) / n) * r, qy = y + dsin((k * TAU) / n) * r;
          if (qx < 30 || qy < 30 || qx > w - 30 || qy > h - 30 || !dry(qx, qy) || !offNests(qx, qy, gap)) continue;
          const p = t.freePoint(qx, qy, clear);
          if (dry(p[0], p[1]) && offNests(p[0], p[1], gap) && Number.isFinite(t.pathDist(p[0], p[1], cap0.x, cap0.y, 0))) return p;
        }
      }
    }
    return null;
  };
  const hasRift = terrain.fields.some((c) => c.kind === 'rift');
  // Swarm entries: one per sector border, pushed to the map edge (or the nearest dry ground to it).
  for (let k = 0; k < P; k++) {
    const [x, y] = pos(1.08, base + (k + 0.5) * sector);
    const ex = clamp(x, 30, w - 30), ey = clamp(y, 30, h - 30);
    const p = reachable(ex, ey, 20);
    spec.swarmSpawns.push(hasRift && !dry(p[0], p[1]) ? (dryNear(ex, ey, 20) ?? p) : p);
  }
  // The Colossus enters at one border and leaves by the one across the map.
  const mid = reachable(w / 2, h / 2, 30);
  for (let k = 0; k < P; k++) {
    const to = spec.swarmSpawns[(k + Math.floor(P / 2)) % P];
    spec.colossusPaths.push([spec.swarmSpawns[k], mid, to]);
  }

  // Drop spots: open ground, scored by how evenly far it is from every start.
  const capitals = nests.slice(0, f.caps);
  const cand: { x: number; y: number; spread: number }[] = [];
  for (let tries = 0; tries < 80 && cand.length < 24; tries++) {
    const x = rng.range(w * 0.12, w * 0.88), y = rng.range(h * 0.12, h * 0.88);
    if (t.clearance(x, y) < 34) continue;
    if (terrain.fields.some((c) => c.kind === 'rift' && capsuleDist(c, x, y) < 40)) continue;
    if (nests.some((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < (NEST_RADIUS[n.type] + 70) ** 2)) continue;
    if (terrain.crystals.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < (c.r + 60) ** 2)) continue;
    const d = capitals.map((n) => t.pathDist(n.x, n.y, x, y, 0));
    // With a team to a sector (#409), each start against its counterparts on the other teams.
    const spread = f.m === 1 ? (Math.max(...d) - Math.min(...d)) / Math.max(1, Math.min(...d)) : slotGap(d, f.m);
    if (Number.isFinite(spread)) cand.push({ x, y, spread });
  }
  cand.sort((a, b) => a.spread - b.spread);
  for (const c of cand.slice(0, 6)) spec.dropSpots.push([c.x, c.y]);
  if (spec.dropSpots.length === 0) spec.dropSpots.push(mid);
  return spec;
}

/** As the drop spread, per slot of starts the rotation maps onto each other (#409): the worst. */
function slotGap(d: readonly number[], m: number): number {
  let worst = 0;
  for (let j = 0; j < m; j++) {
    const g = d.filter((_, i) => i % m === j);
    worst = Math.max(worst, (Math.max(...g) - Math.min(...g)) / Math.max(1, Math.min(...g)));
  }
  return worst;
}
