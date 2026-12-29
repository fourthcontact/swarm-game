/** The smaller scale's sim side, and finer paths (#456). */
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind } from '../../src/sim/constants';
import { moveOf } from '../../src/sim/playtest';
import { parseRules, RULES_DEFAULT, ruleset } from '../../src/sim/rules';
import { nestMouths, warmMouths } from '../../src/sim/ai/chokes';
import { createWorld, mapOf, type MatchSetup } from '../../src/sim/setup';
import { pickStart } from '../../src/sim/starts';
import { step } from '../../src/sim/step';
import type { Capsule } from '../../src/sim/terrain';
import '../../src/sim/playtestLoad';
import { bastionRange } from '../../src/sim/nests';
import { planWall } from '../../src/sim/walls';
import { ringStroke } from '../../src/game/view/wallArt';
import { barrageLaunch, novaHits, zoneAt } from '../../src/sim/commands';
import { NestType } from '../../src/sim/constants';
import { openGate, ringOf, warpEnd } from '../../src/sim/gates';
import { arena, nest } from '../helpers';
import { removeUnit, spawnUnit, World, type Nest } from '../../src/sim/world';

const L = 220, R = 20;

/** Two long rocks end to end across the way, `gap` apart, turned by `a`: did the units go between them? */
function between(gap: number, a: number, off: number, kind: number, n: number, fine: boolean): boolean {
  const ux = Math.cos(a), uy = Math.sin(a), cx = 500 + off, cy = 500 + off * 0.7, h = gap / 2 + R;
  const walls = [1, -1].map((k): Capsule => ({ x1: cx + ux * h * k, y1: cy + uy * h * k, x2: cx + ux * (h + L) * k, y2: cy + uy * (h + L) * k, r: R }));
  const w = new World(1, 1000, 1000, { walls, fields: [], crystals: [] }, fine);
  w.rules = ruleset('tactical');
  w.factions[0].active = w.factions[1].active = true;
  const at = (along: number, out: number): [number, number] => [cx + ux * along - uy * out, cy + uy * along + ux * out];
  const [x, y] = at(20, -90), [tx, ty] = at(0, 90);
  const uids = Array.from({ length: n }, (_, k) => w.uid[spawnUnit(w, 0, kind, x + (k % 4) * 6, y + (k >> 2) * 6, x, y, 6)]);
  applyCommand(w, { t: 'move', p: 0, units: uids, x: tx, y: ty, nest: -1 });
  for (let t = 0; t < 900; t++) {
    step(w, []);
    w.over = false;
    if (uids.every((u) => ((s) => (w.x[s] - cx) * -uy + (w.y[s] - cy) * ux > 40)(w.uidToSlot.get(u)!))) {
      return uids.every((u) => Math.abs((w.x[w.uidToSlot.get(u)!] - cx) * ux + (w.y[w.uidToSlot.get(u)!] - cy) * uy) < 100);
    }
  }
  return false;
}

describe('finer paths', () => {
  it('take every gap from 20 px up, however it lies', () => {
    for (const kind of [Kind.Dot, Kind.Tank]) for (let k = 0; k < 12; k++) expect(between(20, k * 0.26, k, kind, 8, true), `kind ${kind}, turn ${k}`).toBe(true);
  });

  it('take ones the usual grid walks round', () => {
    const took = (fine: boolean) => Array.from({ length: 12 }, (_, k) => between(20, k * 0.26, k, Kind.Dot, 1, fine)).filter(Boolean).length;
    expect(took(false)).toBeLessThan(8);
    expect(took(true)).toBe(12);
  });

  it('keep a Colossus out of a gap it does not fit', () => {
    for (let k = 0; k < 6; k++) {
      const w = new World(1, 1000, 1000, { walls: [{ x1: 280, y1: 500, x2: 471, y2: 500, r: R }, { x1: 511 + R, y1: 500, x2: 720, y2: 500, r: R }].map((c, i) => (i ? { ...c, x1: 505 + R - 6 + k } : c)), fields: [], crystals: [] }, true);
      w.rules = ruleset('tactical');
      w.factions[0].active = w.factions[1].active = true;
      const u = w.uid[spawnUnit(w, 0, Kind.Colossus, 498, 420, 498, 420, 6)];
      applyCommand(w, { t: 'move', p: 0, units: [u], x: 498, y: 600, nest: -1 });
      for (let t = 0; t < 30 * 90; t++) step(w, []), (w.over = false);
      expect(w.y[w.uidToSlot.get(u)!], `gap ${k}`).toBeGreaterThan(560);
    }
  });
});

describe('tighter dots', () => {
  it('stand closer together by the match’s spacing, without piling up', () => {
    const nearest = (small: boolean) => {
      const w = new World(1, 1000, 800);
      w.rules = { ...ruleset('tactical'), ...(small && { small }) };
      w.factions[0].active = w.factions[1].active = true;
      const uids = Array.from({ length: 80 }, (_, k) => w.uid[spawnUnit(w, 0, Kind.Dot, 200 + (k % 10) * 8, 360 + Math.floor(k / 10) * 8, 200, 400, 40)]);
      applyCommand(w, { t: 'move', p: 0, units: uids, x: 600, y: 400, nest: -1 });
      for (let t = 0; t < 900; t++) step(w, []), (w.over = false);
      const s = uids.map((u) => w.uidToSlot.get(u)!);
      return s.map((i) => Math.min(...s.filter((j) => j !== i).map((j) => Math.hypot(w.x[i] - w.x[j], w.y[i] - w.y[j])))).sort((a, b) => a - b)[40];
    };
    const tight = nearest(true);
    expect(tight).toBeGreaterThan(2);
    expect(tight).toBeLessThan(3.6);
    expect(nearest(false)).toBeGreaterThan(5.5);
  });

  it('and finer paths and varied maps come over the wire as keys that are on or absent', () => {
    const rules = { ...ruleset('tactical'), gaps: true, varied: true, small: true };
    expect(parseRules(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
    expect(parseRules({ ...rules, small: false })).toEqual({ ...ruleset('tactical'), gaps: true, varied: true });
    expect(parseRules({ ...rules, small: 0.6 })).toBeNull();
  });
});

describe('smaller zones and walls', () => {
  const world = (on: boolean) => {
    const w = new World(1, 1200, 800);
    w.rules = { ...ruleset('tactical'), walls: true, ...(on && { small: true }) };
    w.factions[0].active = w.factions[1].active = true;
    w.setTeam(0, 0);
    w.setTeam(1, 1);
    return w;
  };

  it('shrink a turret’s reach and a crystal’s zone', () => {
    const n = { level: 1, owner: 0 } as Nest;
    expect(bastionRange(world(true), n)).toBeCloseTo(bastionRange(world(false), n) * 0.7);
    const setup: MatchSetup = { seed: 4242, size: 'medium', terrain: 'standard', rules: ruleset('tactical'), players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: false })) };
    const a = createWorld(setup), b = createWorld({ ...setup, rules: { ...setup.rules!, small: true } });
    expect(a.crystals.length).toBeGreaterThan(0);
    b.crystals.forEach((c, k) => expect(c.r).toBeCloseTo(a.crystals[k].r * 0.6));
  });

  it('make dots come closer before they fire', () => {
    const fires = (on: boolean, d: number, kind: number) => {
      const w = world(on);
      spawnUnit(w, 0, kind, 400, 400, 400, 400, 6);
      spawnUnit(w, 1, Kind.Tank, 400 + d, 400, 400 + d, 400, 6);
      step(w, []);
      return w.engaged[0] === 1;
    };
    // a Swarmer reaches 22 px, 14 with the trial
    expect([fires(false, 18, Kind.Dot), fires(true, 18, Kind.Dot), fires(true, 12, Kind.Dot)]).toEqual([true, false, true]);
    // a Spear 52, and 44: it loses less of its reach than the rest
    expect([fires(false, 48, Kind.Lancer), fires(true, 48, Kind.Lancer), fires(true, 42, Kind.Lancer)]).toEqual([true, false, true]);
  });

  it('make wall segments shorter, and let a ring stand nearer its nest for about as many Shields', () => {
    const ring = (on: boolean) => {
      const w = world(on);
      const s = generateNest(w);
      const plan = planWall(w, 0, ringStroke(w, s, 1), 60)!;
      return { need: plan.need, r: Math.hypot(plan.posts[0].x - s.x, plan.posts[0].y - s.y), seg: Math.hypot(plan.posts[1].x - plan.posts[0].x, plan.posts[1].y - plan.posts[0].y) };
    };
    const a = ring(false), b = ring(true);
    expect(b.r).toBeLessThan(a.r - 10);
    expect(b.seg).toBeLessThan(a.seg * 0.75);
    expect(Math.abs(b.need - a.need)).toBeLessThanOrEqual(2);
  });

  const seats = (): MatchSetup => ({ seed: 4242, size: 'medium', terrain: 'standard', rules: { ...ruleset('tactical'), startPick: false, small: true }, players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: true })) });

  it('start every dot well inside its nest', () => {
    const w = createWorld(seats());
    for (let i = 0; i < w.n; i++) expect(Math.min(...w.nests.map((n) => Math.hypot(w.x[i] - n.x, w.y[i] - n.y) / n.r))).toBeLessThan(0.8);
  });

  it('gather a group sent to a crystal inside its zone, wherever in it the order lands, and new dots rallied there too', () => {
    const at = (w: World, u: number[], c: { x: number; y: number; r: number }) => u.map((id) => w.uidToSlot.get(id)!).map((i) => Math.hypot(w.x[i] - c.x, w.y[i] - c.y) / c.r);
    for (const mixed of [false, true]) {
      const w = createWorld(seats());
      const c = w.crystals[0];
      // only this group about
      for (let i = 0; i < w.n; i++) if (w.alive[i]) removeUnit(w, i);
      for (const n of w.nests) n.garrison = 0;
      const [x, y] = w.terrain.freePoint(c.x + 120, c.y, 20);
      const ids = Array.from({ length: 40 }, (_, k) => w.uid[spawnUnit(w, 0, mixed ? k % 4 : 0, x + (k % 8) * 4, y + (k >> 3) * 4, x, y, 20)]);
      step(w, [{ t: 'move', p: 0, units: ids, x: c.x + c.r * 0.9, y: c.y, nest: -1 }]);
      for (let k = 0; k < 900; k++) step(w, []);
      const d = at(w, ids.filter((id) => w.uidToSlot.has(id) && !w.outNest[w.uidToSlot.get(id)!]), c);
      expect(d.length, 'mixed ' + mixed).toBeGreaterThan(30);
      expect(Math.max(...d), 'mixed ' + mixed).toBeLessThan(1);
    }
    const w = createWorld(seats());
    const n = w.nests.find((q) => q.owner === 0)!, c = w.crystals[0];
    step(w, [{ t: 'rally', p: 0, nests: [n.id], x: c.x + c.r * 0.6, y: c.y }]);
    expect([n.rallyX, n.rallyY]).toEqual([c.x, c.y]);
  });

  it('hold a zone rather than step in and out after an enemy too far off to reach', () => {
    const w = world(true);
    // it comes past the enemy on its way in, so it sees it
    const at = (p: number, x: number, to: number) => Array.from({ length: 8 }, (_, k) => spawnUnit(w, p, Kind.Dot, x, 380 + k * 5, to, 400, 14));
    const mine = at(0, 440, 400);
    at(1, 474, 474);
    let seen = false;
    for (let k = 0; k < 150; k++) {
      step(w, []);
      seen ||= mine.some((i) => w.tgt[i] >= 0);
    }
    let far = 0, fast = 0;
    for (let k = 0; k < 150; k++) {
      step(w, []);
      for (const i of mine) {
        far = Math.max(far, Math.hypot(w.x[i] - 400, w.y[i] - 400));
        fast = Math.max(fast, Math.hypot(w.vx[i], w.vy[i]));
      }
    }
    expect(seen).toBe(true);
    expect(far).toBeLessThan(18);
    expect(fast).toBeLessThan(6);
  });

  it('leave an order near a crystal where it was given when no size is set', () => {
    const w = createWorld({ ...seats(), rules: { ...ruleset('tactical'), startPick: false } });
    expect(zoneAt(w, w.crystals[0].x + 3, w.crystals[0].y)).toBeNull();
  });
});

describe('smaller powers', () => {
  /** two players, all powers, a nest of each kind for player 0 far from the middle */
  const field = (on: boolean): World => {
    const w = arena(5, 1600, 1000);
    w.rules = { ...ruleset('tactical'), ...(on && { small: true }) };
    nest(w, 0, 150, 150, { type: NestType.Spire, spawnAcc: -1e9 });
    nest(w, 0, 300, 150, { type: NestType.Swift, spawnAcc: -1e9 });
    nest(w, 1, 1500, 900, { spawnAcc: -1e9 });
    w.factions[0].energy = 100;
    return w;
  };
  const put = (w: World, p: number, n: number, x: number, y: number, kind: number = Kind.Dot) => Array.from({ length: n }, (_, k) => spawnUnit(w, p, kind, x + (k % 5) * 3, y + Math.floor(k / 5) * 3, x, y, 20));
  const ids = (w: World, s: number[]) => s.map((i) => w.uid[i]);

  it('Nova hits only what its smaller ring holds, and says so', () => {
    const hit = (on: boolean, d: number) => {
      const w = field(on);
      const own = put(w, 0, 16, 700, 500), foe = spawnUnit(w, 1, Kind.Tank, 706 + d, 505, 706 + d, 505, 4);
      w.grid.build(w);
      const said = novaHits(w, 0, 706, 505, 16);
      applyCommand(w, { t: 'nova', p: 0, units: ids(w, own) });
      expect(said).toBe(w.dmg[foe] > 0 ? 1 : 0);
      return w.dmg[foe] > 0;
    };
    // 16 dots reach 90, and 54
    expect([hit(false, 75), hit(true, 75), hit(true, 45)]).toEqual([true, false, true]);
  });

  it('Barrage covers less ground for the same damage', () => {
    const land = (on: boolean) => {
      const w = field(on);
      // Shields, which one shell doesn't kill
      const foes = put(w, 1, 40, 400, 300, Kind.Tank);
      const health = () => foes.reduce((sum, i) => sum + w.hp[i], 0);
      w.grid.build(w);
      applyCommand(w, { t: 'barrage', p: 0, x: 406, y: 310 });
      const { r, impact } = w.barrages[0], was = health();
      while (w.tick < impact + 2) step(w, []);
      return { r, dealt: was - health() };
    };
    const a = land(false), b = land(true);
    expect(b.r).toBeCloseTo(a.r * 0.6);
    expect(a.dealt).toBeGreaterThan(100);
    expect(b.dealt / a.dealt).toBeCloseTo(1, 1);
  });

  it('dots walk slower without the slower pace too, as in Hold the line, and its boons are zones as well', () => {
    const w = field(true);
    expect([moveOf(field(false)), moveOf(w)]).toEqual([1, 0.6]);
    w.siege = { drops: [{ x: 500, y: 300 }] } as unknown as World['siege'];
    expect(zoneAt(w, 510, 300)).toMatchObject({ x: 500, y: 300 });
  });

  it('rules a setup doesn’t name shape its map as well', () => {
    const setup: MatchSetup = { seed: 5, size: 'medium', terrain: 'standard', players: [0, 1].map((i) => ({ faction: i, team: i, human: true })) };
    const plain = mapOf(setup);
    RULES_DEFAULT.varied = true;
    try {
      expect(mapOf(setup)).not.toEqual(plain);
    } finally {
      delete RULES_DEFAULT.varied;
    }
  });

  it('an order onto a gate beside a crystal is for the gate', () => {
    const w = field(true);
    w.crystals.push({ x: 400, y: 300, r: 27 } as (typeof w.crystals)[0]);
    const c = w.crystals[0];
    expect(zoneAt(w, c.x + c.r, c.y)).not.toBeNull();
    w.gates.push({ fixed: true, ax: c.x + c.r, ay: c.y, bx: 50, by: 50 } as (typeof w.gates)[0]);
    expect(zoneAt(w, c.x + c.r, c.y)).toBeNull();
  });

  it('Barrage lands nearer the nest that fires it', () => {
    const from = (on: boolean, d: number) => barrageLaunch(field(on), 0, 300 + d, 150) !== null;
    expect([from(false, 440), from(true, 260), from(true, 245)]).toEqual([true, false, true]);
  });

  it('a wall’s guards reach less far, but a Spear among them never less than its own range', () => {
    const fires = (small: boolean, kind: number, d: number) => {
      const w = field(false);
      w.rules = { ...w.rules, small };
      const g = spawnUnit(w, 0, kind, 700, 500, 700, 500, 4);
      w.wallGuard[g] = 1;
      spawnUnit(w, 1, Kind.Tank, 700 + d, 500, 700 + d, 500, 4);
      step(w, []);
      return w.engaged[g] === 1;
    };
    expect([fires(false, Kind.Dot, 70), fires(true, Kind.Dot, 45), fires(true, Kind.Dot, 36)]).toEqual([true, false, true]);
    expect([fires(true, Kind.Lancer, 42), fires(true, Kind.Lancer, 50)]).toEqual([true, false]);
  });

  it('Blink jumps four fifths as far', () => {
    const jump = (on: boolean) => {
      const w = field(on);
      const own = put(w, 0, 10, 700, 500), x = w.x[own[0]];
      applyCommand(w, { t: 'blink', p: 0, units: ids(w, own), x: 1400, y: 500 });
      return w.x[own[0]] - x;
    };
    expect(jump(true)).toBeCloseTo(jump(false) * 0.8, 0);
  });

  it('Warp: a smaller ring, nearer its nest', () => {
    const end = (on: boolean) => {
      const w = field(on), e = warpEnd(w, 0, 150, 900)!;
      return { hop: e.y - 150, ring: ringOf(w, openGate(w, 0, e, warpEnd(w, 0, 900, 150)!)) };
    };
    const a = end(false), b = end(true);
    expect(b.hop).toBeCloseTo(a.hop * 0.6);
    expect(b.ring).toBeCloseTo(a.ring * 0.5);
  });
});

/** A Hive of player 0's in the middle. */
function generateNest(w: World): Nest {
  const src = createWorld({ seed: 1, size: 'small', rules: ruleset('tactical'), players: [0, 1].map((i) => ({ faction: i, team: i, human: false })) }).nests[0];
  const n = { ...src, id: 0, x: 600, y: 400, r: 26, owner: 0 };
  w.nests.push(n);
  return n;
}

describe('chokepoints worked out during the countdown', () => {
  it('are the ones a bot would have found by itself', () => {
    const setup: MatchSetup = { seed: 7717, size: 'medium', terrain: 'heavy', rules: ruleset('tactical'), players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: false })) };
    const a = createWorld(setup), b = createWorld(setup);
    for (let left = 7; left > 0; left--) warmMouths(a, left);
    expect(nestMouths(a).flat().length).toBeGreaterThan(0);
    expect(nestMouths(a)).toEqual(nestMouths(b));
  });

  it('are the same for a peer that joins after a start was picked', () => {
    const rules = { ...ruleset('tactical'), startPick: true };
    for (let seed = 1; seed <= 12; seed++) {
      const setup: MatchSetup = { seed, size: 'medium', terrain: 'heavy', rules, players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: false })) };
      const a = createWorld(setup), b = createWorld(setup);
      nestMouths(a);
      for (const w of [a, b]) for (let p = 0; p < 4; p++) expect(pickStart(w, p, NestType.Forge)).toBeNull();
      expect(nestMouths(a)).toEqual(nestMouths(b));
    }
  });
});
