// Rifts (split out in #343): damaging ground across the routes, in varied
// shapes: you wade through or go round. A ring gets a broken arc round its
// void, a rock river a pool on one of its fords. Never on a nest, never the
// only way.
import { NEST_RADIUS } from '../../constants';
import { PI, dcos, dsin } from '../../mathx';
import { capsuleDist, type Capsule } from '../../terrain';
import type { PolarCapsule } from '../frame';
import { arc, clearOfCrystals, inOpen, polarCap } from './context';
import { addField, apart, onRoute, type FieldCtx } from './fields';

/** A rift across a route at (x, y) running (dx, dy): a curve, a broken line, a fork, or a pool. */
function riftAcross(fc: FieldCtx, x: number, y: number, dx: number, dy: number): Capsule[] {
  const tc = fc.t;
  const { rng, spec, scale } = tc;
  const nx = -dy, ny = dx;
  // Caves clip a long line to stubs, so they lean to pools.
  const shape = rng.pick(spec.cave ? (['pool', 'pool', 'curve', 'fork'] as const) : (['curve', 'curve', 'broken', 'fork', 'pool'] as const));
  const out: Capsule[] = [];
  if (shape === 'pool') {
    // A few wide, overlapping blobs.
    const n = 2 + rng.int(3);
    for (let k = 0; k < n; k++) {
      const ox = x + rng.range(-26, 26) * scale, oy = y + rng.range(-26, 26) * scale;
      const t = rng.range(-PI, PI), l = rng.range(0, 24) * scale;
      out.push({ x1: ox, y1: oy, x2: ox + dcos(t) * l, y2: oy + dsin(t) * l, r: rng.range(17, 25) * scale });
    }
    return out;
  }
  // A bowed line across the route, off-center so one way round is shorter.
  const rad = rng.range(11, 16) * scale;
  const L = rng.range(100, 170) * scale, bow = rng.range(-0.35, 0.35) * L, shift = rng.range(-0.3, 0.3) * L;
  const segs = 5;
  const at = (s: number): [number, number] => {
    const u = (s / segs) * 2 - 1;
    const along = shift + (u * L) / 2, off = bow * (1 - u * u);
    return [x + nx * along + dx * off, y + ny * along + dy * off];
  };
  const gap = shape === 'broken' ? 1 + rng.int(segs - 2) : -1;
  for (let s = 0; s < segs; s++) {
    if (s === gap) continue;
    const [x1, y1] = at(s), [x2, y2] = at(s + 1);
    out.push({ x1, y1, x2, y2, r: rad });
  }
  if (shape === 'fork') {
    // A branch off one joint, back along the route a way.
    const [bx, by] = at(1 + rng.int(segs - 1));
    const side = rng.next() < 0.5 ? -1 : 1, spin = rng.next() < 0.5 ? -1 : 1;
    const l = L * rng.range(0.3, 0.45);
    const ex = side * dx + spin * 0.7 * nx, ey = side * dy + spin * 0.7 * ny, el = Math.sqrt(ex * ex + ey * ey);
    const [mx, my] = [bx + (ex / el) * l * 0.5, by + (ey / el) * l * 0.5];
    out.push({ x1: bx, y1: by, x2: mx, y2: my, r: rad * 0.9 });
    out.push({ x1: mx, y1: my, x2: mx + (dx * side * l) / 2, y2: my + (dy * side * l) / 2, r: rad * 0.8 });
  }
  // In caves, only the stretch in open ground.
  return out.filter((c) => inOpen(tc, c.x1, c.y1, 0) && inOpen(tc, c.x2, c.y2, 0));
}

/**
 * How many rifts go down (drawn here, so call this after `nebulaPlacer`), and
 * how to place the k-th. generateTerrain alternates them with the clouds.
 */
export function riftPlacer(fc: FieldCtx): { count: number; place: (k: number) => void } {
  const { room, t: tc } = fc;
  const { rng, tp, cp, f, spec, scale, ring, river } = tc;
  const { w, h, sector, base, pos, nests } = f;
  const riftOk = (c: Capsule) => nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + 40) && clearOfCrystals(spec, c, 10);
  /** A hot zone (#58) may lap a crystal's hold ring, but never its core. */
  const hotOk = (c: Capsule) => nests.every((n) => capsuleDist(c, n.x, n.y) > NEST_RADIUS[n.type] + 40) && spec.crystals.every((o) => capsuleDist(c, o.x, o.y) > c.r + o.r * 0.5);
  const polar = (c: Capsule) => polarCap(f, c);
  const gen: Record<string, () => PolarCapsule[] | null> = {
    route: () => {
      const at = onRoute(fc);
      if (!at || !apart(fc, at[0], at[1], 70)) return null;
      const caps = riftAcross(fc, at[0], at[1], at[2], at[3]);
      return caps.length >= 2 || (caps.length === 1 && caps[0].r > 15) ? caps.map(polar) : null;
    },
    // A hot zone (#58): an arc or pool lapping a crystal's edge, so holding it means standing by the burn.
    crystal: () => {
      const own = spec.crystals.filter((o) => o.x !== w / 2 || o.y !== h / 2);
      if (!own.length) return null;
      const cr = own[rng.int(own.length)];
      const rad = rng.range(11, 15) * scale, R = cr.r + rad * 0.5 + 4, t0 = rng.range(-PI, PI);
      const caps: Capsule[] = [];
      if (rng.next() < 0.6) {
        const span = rng.range(1.05, 1.9), segs = 3;
        for (let s = 0; s < segs; s++) {
          const a = t0 + (span * s) / segs, b = t0 + (span * (s + 1)) / segs;
          caps.push({ x1: cr.x + dcos(a) * R, y1: cr.y + dsin(a) * R, x2: cr.x + dcos(b) * R, y2: cr.y + dsin(b) * R, r: rad });
        }
      } else {
        for (let k = 0; k < 2; k++) {
          const a = t0 + (k - 0.5) * 0.5, d = R + rad * 0.4;
          const px = cr.x + dcos(a) * d, py = cr.y + dsin(a) * d;
          caps.push({ x1: px, y1: py, x2: px, y2: py, r: rad * 1.3 });
        }
      }
      return caps.every((c) => inOpen(tc, c.x1, c.y1, 0) && inOpen(tc, c.x2, c.y2, 0)) ? caps.map(polar) : null;
    },
    // In caves, a stretch of tunnel runs hot: the short way burns, the long way round is dry.
    seam: () => {
      const at = onRoute(fc);
      if (!spec.cave || !at || !apart(fc, at[0], at[1], 70)) return null;
      const [, , , , p, k] = at, n = p.length / 2;
      const half = rng.range(80, 150) * scale, rad = rng.range(11, 15) * scale;
      const walk = (dir: number): [number, number][] => {
        const out: [number, number][] = [];
        let d = 0, last = 0;
        for (let j = k + dir; j >= 0 && j < n && d < half; j += dir) {
          d += Math.sqrt((p[j * 2] - p[(j - dir) * 2]) ** 2 + (p[j * 2 + 1] - p[(j - dir) * 2 + 1]) ** 2);
          if (d - last >= 28 || d >= half) {
            out.push([p[j * 2], p[j * 2 + 1]]);
            last = d;
          }
        }
        return out;
      };
      const pts = [...walk(-1).reverse(), [p[k * 2], p[k * 2 + 1]] as [number, number], ...walk(1)];
      if (pts.length < 3) return null;
      const caps = pts.slice(1).map(([x2, y2], i) => ({ x1: pts[i][0], y1: pts[i][1], x2, y2, r: rad }));
      return caps.every((c) => inOpen(tc, c.x1, c.y1, 0) && inOpen(tc, c.x2, c.y2, 0)) ? caps.map(polar) : null;
    },
    arc: () => {
      if (!ring || ring.kind === 'rift') return null;
      const r = ring.rim + rng.range(0.04, 0.1), a0 = rng.range(-0.5, 0.2) * sector, span = rng.range(0.25, 0.4) * sector;
      const parts = arc(r, a0, a0 + span, rng.range(9, 12) * scale, 4);
      parts.splice(1 + rng.int(2), 1);
      // Clear of the halo's puffs.
      return parts.every((p) => apart(fc, ...pos(p.r1, base + p.a1), 24) && apart(fc, ...pos(p.r2, base + p.a2), 24)) ? parts : null;
    },
    ford: () => {
      const o = river?.kind === 'wall' ? river.ford[1] : undefined;
      if (!o) return null;
      const [x, y] = pos(o.r, base + o.a);
      return Array.from({ length: 2 + rng.int(2) }, () => {
        const px = x + rng.range(-20, 20) * scale, py = y + rng.range(-20, 20) * scale;
        return polarCap(f, { x1: px, y1: py, x2: px, y2: py, r: rng.range(16, 22) * scale });
      });
    },
  };
  const first = ring ? 'arc' : river?.kind === 'wall' ? 'ford' : 'route';
  // A rift sea or a rift river is the map's rift already.
  const count = (f.form === 'islands' && !cp) || river?.kind === 'rift' || tp.rifts <= 0 ? 0 : Math.min(6, Math.max(1, Math.round(tp.rifts * rng.range(0.8, 1.3) * room)));
  const place = (k: number) => {
    let ok = false;
    const more = spec.cave && k % 2 === 0 ? ['seam', 'route'] : ['route'];
    // About one rift in four laps a crystal; on maps with few, maybe the last.
    const hot = k > 0 && (k % 4 === 3 || (count < 4 && k === count - 1 && rng.next() < 0.5));
    for (const g of k === 0 ? [first, ...more] : hot ? ['crystal', ...more] : more) {
      for (let tries = 0; tries < 24 && !ok; tries++) {
        const parts = gen[g]();
        ok = !!parts && addField(fc, parts, 'rift', g === 'crystal' ? hotOk : riftOk);
      }
      if (ok) break;
    }
    // Last resort, for the first: a bowed strip anywhere off the nests. The rest go across routes or not at all.
    for (let tries = 0; tries < 20 && !ok && k === 0; tries++) {
      const [x, y] = pos(rng.range(0.32, 0.75), base + rng.range(-0.45, 0.45) * sector), t = rng.range(-PI, PI);
      if (!apart(fc, x, y, 50)) continue;
      const caps = riftAcross(fc, x, y, dcos(t), dsin(t));
      ok = caps.length > 0 && addField(fc, caps.map(polar), 'rift', riftOk);
    }
  };
  return { count, place };
}
