// Cave systems (#342): chambers round the nests and crystals, tunnels between
// them, and the fairest of several tries.
import { NEST_RADIUS } from '../constants';
import { Rng } from '../rng';
import { UnionFind, pushSectorCopies } from '../util';
import { Terrain, capsuleDist, type Capsule, type CaveSpec } from '../terrain';
import { slotSpread, type CrystalPlace, type Frame } from './frame';
import { FIELD_CELL, fieldCaps, floodOpen, type FieldGrid } from './grids/polar';
import { islandCaps } from './grids/islands';
import type { CaveParams } from './params';

/**
 * Rotating a layout around an ellipse stretches it differently in each
 * sector, so a tunnel that runs straight for one start can wind for another.
 * Try a few layouts and keep the one where every start's walk to the center
 * is the most alike (as a detour over the straight line).
 */
export function fairestCave(rng: Rng, cp: CaveParams, f: Frame, crystals: CrystalPlace[], crystalR: number, scale: number, grid: FieldGrid | null): CaveSpec {
  const { w, h, m, caps, nests } = f;
  const center = { x: w / 2, y: h / 2 };
  // Noise and warrens rock is grown once (by the caller); the attempts only re-cut the tunnels.
  const field = grid && cp.mode === 'noise' ? fieldCaps(grid, f, (k) => grid.rock[k] === 1) : null;
  let best: CaveSpec | null = null, bestT: Terrain | null = null, bestSpread = Infinity;
  for (let attempt = 0; attempt < 16 && bestSpread > 1.05; attempt++) {
    const cave = generateCaves(new Rng(rng.int(0x7fffffff)), cp, f, crystals, crystalR, scale, field, cp.mode === 'ca' ? grid : null);
    const t = new Terrain({ walls: [], fields: [], crystals: [], cave }, w, h);
    let detours = nests.slice(0, caps).map((n) => t.pathDist(n.x, n.y, center.x, center.y, 0) / Math.sqrt((n.x - center.x) ** 2 + (n.y - center.y) ** 2));
    // A middle left in rock (a ring's void): compare the walks to the next start instead.
    if (!detours.every(Number.isFinite)) {
      detours = nests.slice(0, caps).map((n, k) => {
        const o = nests[(k + 1) % caps];
        return t.pathDist(n.x, n.y, o.x, o.y, 0) / Math.sqrt((n.x - o.x) ** 2 + (n.y - o.y) ** 2);
      });
    }
    const spread = slotSpread(detours, m);
    if (!best || spread < bestSpread) {
      bestSpread = spread;
      best = cave;
      bestT = t;
    }
  }
  if (grid) {
    // The grid only roughly knows where rock pieces leave room to walk: fill
    // whatever open ground the first start can't actually reach.
    const lost = bestT!.cutOff(nests[0].x, nests[0].y, true);
    if (lost.length) best = { ...best!, fill: lost };
  }
  return best!;
}

/**
 * Carve a cave system in player 0's sector and rotate it into the others:
 * a chamber around every nest and crystal, a spanning tree of tunnels between
 * them, one tunnel across the sector border, and a few extra loops so there's
 * more than one way in. Everything is a carved capsule, so the open space is
 * connected by construction.
 */
function generateCaves(rng: Rng, cp: CaveParams, f: Frame, crystals: CrystalPlace[], crystalR: number, scale: number, field: Capsule[] | null = null, caverns: FieldGrid | null = null): CaveSpec {
  const { w, h, P, sector, base, pos, nests, polar } = f;
  // Polar units are fractions of the map ellipse; this converts px to them (roughly).
  const unit = Math.min(w * 0.44, h * 0.42);
  const carves: Capsule[] = [];
  const rotate = (r1: number, a1: number, r2: number, a2: number, rad: number) => pushSectorCopies(f, r1, a1, r2, a2, rad, carves);

  // Sector 0's chambers. The center nest (r = 0) is shared by every sector.
  type Node = { r: number; a: number; R: number };
  const nodes: Node[] = [];
  polar.forEach((p, i) => {
    if (p.sec !== 0) return;
    const n = nests[i];
    const boost = p.r === 0 ? 1.5 : n.player >= 0 ? 1.4 : 1;
    nodes.push({ r: p.r, a: p.a, R: NEST_RADIUS[n.type] + cp.chamber * boost * scale });
  });
  for (const c of crystals) nodes.push({ r: c.r, a: c.a, R: crystalR + 34 * scale });
  // Each start's copy of a crystal may sit off the turned one (#114): stretch its chamber out to it.
  for (const c of crystals) {
    for (let k = 0; k < P; k++) {
      const [x, y] = pos(c.r, base + c.a + k * sector);
      carves.push({ x1: x, y1: y, x2: c.at[k][0], y2: c.at[k][1], r: crystalR + 34 * scale });
    }
  }
  // No center nest: still carve a chamber there (around its crystal, if any), so the sectors meet.
  if (f.centerCrystal) nodes.push({ r: 0, a: 0, R: 34 * scale + 40 * scale });

  for (const n of nodes) {
    rotate(n.r, n.a, n.r, n.a, n.R);
    // A few lumpy side pockets so chambers aren't perfect circles.
    const lumps = 2 + rng.int(2);
    for (let k = 0; k < lumps; k++) {
      const off = (n.R * rng.range(0.35, 0.65)) / unit;
      const dr = rng.range(-1, 1) * off;
      const da = n.r > 0.05 ? (rng.range(-1, 1) * off) / n.r : 0;
      rotate(n.r + dr, n.a + da, n.r + dr, n.a + da, n.R * rng.range(0.5, 0.75));
    }
  }

  // Candidate tunnels: every pair inside the sector, and every pair across
  // the border into the next sector (angle + sector).
  const xy = (r: number, a: number) => pos(r, base + a);
  type Edge = { i: number; j: number; cross: boolean; len: number };
  const edges: Edge[] = [];
  const dist = (r1: number, a1: number, r2: number, a2: number) => {
    const [x1, y1] = xy(r1, a1), [x2, y2] = xy(r2, a2);
    // sqrt, not hypot: hypot isn't guaranteed identical across browsers.
    return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  };
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      edges.push({ i, j, cross: false, len: dist(nodes[i].r, nodes[i].a, nodes[j].r, nodes[j].a) });
    }
    for (let j = 0; j < nodes.length; j++) {
      if (nodes[i].r === 0 || nodes[j].r === 0) continue;
      edges.push({ i, j, cross: true, len: dist(nodes[i].r, nodes[i].a, nodes[j].r, nodes[j].a + sector) });
    }
  }
  edges.sort((a, b) => a.len - b.len || a.i - b.i || a.j - b.j);

  // Join the sector's chambers (#98): a spanning tree (Kruskal), a chain (the
  // same, but no chamber with more than two tunnels), or a hub (one chamber,
  // the one nearest all the others, tunnels to every other). Ring is a tree
  // with many loops. The center joins the sectors.
  const topology = cp.topology ?? 'tree';
  const sets = new UnionFind(nodes.length);
  const degree = nodes.map(() => 0);
  const chosen: Edge[] = [];
  const inner = edges.filter((e) => !e.cross);
  if (topology === 'hub') {
    let hub = 0, hd = Infinity;
    nodes.forEach((_, i) => {
      const d = inner.filter((e) => e.i === i || e.j === i).reduce((t, e) => t + e.len, 0);
      if (d < hd) {
        hd = d;
        hub = i;
      }
    });
    for (const e of inner) if (e.i === hub || e.j === hub) chosen.push(e);
  } else {
    for (const e of inner) {
      if ((topology === 'chain' && (degree[e.i] >= 2 || degree[e.j] >= 2)) || !sets.union(e.i, e.j)) continue;
      degree[e.i]++;
      degree[e.j]++;
      chosen.push(e);
    }
    // A chain can strand a chamber whose neighbors are full: join it anyway.
    if (topology === 'chain') {
      for (const e of inner) {
        if (!sets.union(e.i, e.j)) continue;
        chosen.push(e);
      }
    }
  }
  const longest = Math.max(...chosen.map((e) => e.len));
  // Neighbors always share a border tunnel: the shortest one.
  const border = edges.find((e) => e.cross);
  if (border) chosen.push(border);
  // Loops: a few more short tunnels, for flanks and second routes (a ring: many; a chain or hub: none).
  const maxLoops = topology === 'ring' ? 4 + nodes.length : topology === 'tree' ? 1 + Math.round(cp.loops * 3) : 0;
  for (let k = 0, e = 0; e < edges.length && k < maxLoops; e++) {
    const c = edges[e];
    if (chosen.includes(c) || c.len > longest * 1.5) continue;
    if (rng.next() < cp.loops) {
      chosen.push(c);
      k++;
    }
  }

  const tunnel = (r1: number, a1: number, r2: number, a2: number) => {
    // A tunnel into the center comes straight in from its other end.
    if (r1 === 0) a1 = a2;
    if (r2 === 0) a2 = a1;
    // Regions: each tunnel is a wide opening or a narrow choke.
    const [lo, hi] = cp.wide && rng.next() >= (cp.choke ?? 0) ? cp.wide : cp.tunnel;
    const segs = Math.max(2, Math.round(dist(r1, a1, r2, a2) / 70));
    let pr = r1, pa = a1;
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      let r = r1 + (r2 - r1) * t, a = a1 + (a2 - a1) * t;
      if (s < segs) {
        // Wander a little so tunnels bend.
        r += (rng.range(-1, 1) * 22) / unit;
        if (r > 0.05) a += (rng.range(-1, 1) * 22) / unit / r;
      }
      rotate(pr, pa, r, a, rng.range(lo, hi) * scale);
      pr = r;
      pa = a;
    }
  };
  // Islands: each island is one open blob, so its nests share the ground.
  if (f.islands) carves.push(...islandCaps(f, FIELD_CELL));
  for (const e of chosen) {
    const A = nodes[e.i], B = nodes[e.j];
    tunnel(A.r, A.a, B.r, B.a + (e.cross ? sector : 0));
  }

  let zone: Capsule[] | null = null;
  if (cp.mode === 'full' || caverns) {
    // The deep: a tunnel in from the map edge on each border, where wild swarms enter.
    const ea = 0.5 * sector;
    let best = 0, bd = Infinity;
    nodes.forEach((n, i) => {
      if (n.r === 0) return;
      for (const a of [n.a, n.a + sector]) {
        const d = dist(1.12, ea, n.r, a);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
    });
    const n = nodes[best];
    const na = Math.abs(n.a - ea) < Math.abs(n.a + sector - ea) ? n.a : n.a + sector;
    tunnel(1.12, ea, n.r, na);
  }
  if (caverns) {
    // Warrens: solid rock like the caves, with the grown caverns carved out
    // wherever they open onto a chamber or tunnel (the rest stay rock).
    const seeds: number[] = [];
    for (let i = 0; i < caverns.rows; i++) {
      for (let j = 0; j < caverns.cols; j++) {
        const [x, y] = pos(caverns.rAt(i), base + caverns.aAt(j));
        if (carves.some((c) => capsuleDist(c, x, y) < c.r)) seeds.push(i * caverns.cols + j);
      }
    }
    const open = floodOpen(caverns, seeds);
    // Just over half a cell's diagonal: open cells join up with no specks
    // left where four meet, and the rock between caverns stays.
    carves.push(...fieldCaps(caverns, f, (k) => open[k] === 1, 0.72));
  } else if (field) {
    zone = field;
  } else if (cp.mode !== 'full') {
    // Belt: a thick ring of rock around the center, built from arcs.
    zone = [];
    const r = 0.5, rad = 0.26 * unit, segs = 4;
    for (let s = 0; s < segs; s++) {
      for (let k = 0; k < P; k++) {
        const [x1, y1] = pos(r, base + (s / segs) * sector + k * sector);
        const [x2, y2] = pos(r, base + ((s + 1) / segs) * sector + k * sector);
        zone.push({ x1, y1, x2, y2, r: rad });
      }
    }
  }
  return { carves, zone };
}
