import type { World } from './world';
import { wallsSim } from './playtest';

/**
 * Checksum of the main simulation state, for tests and recordings (which
 * store it, so it must not change). For desync detection use `fullHash` in
 * snapshot.ts, which covers everything a snapshot holds (RNGs, bots, timers).
 */
export function worldHash(w: World): number {
  let h = 2166136261;
  const mix = (v: number) => {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
  };
  mix(w.tick);
  mix(w.count);
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    mix(i);
    mix(w.uid[i]);
    mix(Math.round(w.x[i] * 64));
    mix(Math.round(w.y[i] * 64));
    mix(Math.round(w.hp[i] * 64));
    mix(w.owner[i]);
    mix(w.state[i]);
    mix(w.ghost[i]);
  }
  for (const n of w.nests) {
    mix(n.owner);
    mix(n.level);
    mix(Math.round(n.control * 1e4));
    mix(n.feedProgress);
  }
  for (const f of w.factions) mix(Math.round(f.energy * 100));
  for (const c of w.crystals) mix(c.holder);
  if (w.events) {
    for (const d of w.events.drops) {
      mix(Math.round(d.progress * 1e4));
      mix(d.holder);
    }
    for (const s of w.events.swarms) mix(Math.round(s.tx * 64) ^ Math.round(s.ty * 64));
    for (const c of w.events.colossi) mix(c.leg);
  }
  // Echoes (#443): only once one is out, so other matches hash as before.
  if (w.echoes?.echoes.length) {
    for (const e of w.echoes.echoes) (mix(e.p), mix(Math.round(e.x * 64)), mix(Math.round(e.y * 64)), mix(e.steered ? 1 : 0));
    mix(w.echoes.pool);
    mix(w.echoes.spent);
  }
  mix(w.citadel);
  if (w.siege) {
    mix(w.siege.next);
    for (const d of w.siege.defenders) mix(d.lostAt);
    for (const d of w.siege.drops) {
      mix(Math.round(d.progress * 1000));
      mix(d.holder);
    }
    mix(w.siege.boons.length);
    mix(w.siege.offer ? w.siege.offer.until : -1);
  }
  if (w.heart) {
    mix(w.heart.phase);
    mix(w.heart.pulseAt);
    mix(w.heart.nextCall);
    mix(w.heart.recall);
  }
  for (const b of w.burns) mix(b.until ^ Math.round(b.x * 64));
  for (const b of w.barrages) {
    mix(Math.round(b.x * 64));
    mix(Math.round(b.y * 64));
    mix(b.impact);
    mix(Math.round(b.x0 * 64) ^ Math.round(b.y0 * 64));
  }
  // Warp (#407): only while a gate is up, so a match with no gates hashes as before.
  if (w.gates.length) {
    for (const g of w.gates) {
      mix(g.id);
      mix(g.p);
      mix(Math.round(g.ax * 64) ^ Math.round(g.ay * 64));
      mix(Math.round(g.bx * 64) ^ Math.round(g.by * 64));
      mix(g.closes);
      mix(g.left);
      mix(g.acc);
      // a map gate's ends (#408)
      if (g.hold) for (let e = 0; e < 2; e++) (mix(g.hold[e]), mix(g.taker![e]), mix(Math.round(g.ctl![e] * 65536)));
    }
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || !w.via[i]) continue;
      mix(i);
      mix(w.via[i]);
    }
  }
  // Convert: only once a batch has gone in, so other matches hash as before.
  // (`coming` is left out: every nest update counts it anew before anything reads it)
  if (w.converts) for (const c of w.converts) {
    for (const v of [c.nest, c.p, c.kind, c.out, Math.round(c.x * 64), Math.round(c.y * 64)]) mix(v);
    for (const v of [c.inside, c.bank, c.work]) mix(Math.round(v * 1e4));
    mix(c.back.length);
    for (const u of c.back) mix(u);
  }
  // Drawn walls (#534): only once one is drawn, so other matches hash as before.
  if (w.walls) wallsSim().mix(w, mix);
  return h >>> 0;
}
