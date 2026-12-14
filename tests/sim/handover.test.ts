import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { EVENTS, Kind, LEVEL, NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { initEvents } from '../../src/sim/events';
import { dropsOnTake } from '../../src/sim/nests';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { botMatch, runTicks } from '../helpers';
import { step } from '../../src/sim/step';
import { removeUnit, spawnUnit, World, type Nest } from '../../src/sim/world';
import { nest } from '../helpers';

/**
 * A nest drops a level when it changes hands (#460), behind LEVEL.handover.
 * `teams[f]` is faction f's team. Every faction keeps a dot in a far corner so
 * nobody is knocked out, and the match is endless so nobody wins by holding.
 */
function field(teams = [0, 1, 2]): World {
  const w = new World(9, 900, 500);
  w.endless = true;
  teams.forEach((t, f) => {
    w.factions[f].active = true;
    w.setTeam(f, t);
    spawnUnit(w, f, Kind.Dot, 880, 20 + f * 30, 880, 20 + f * 30, 4);
  });
  return w;
}

/** A nest that never spawns, so only the units we place stand on it. */
const site = (w: World, owner: number, level: number): Nest => nest(w, owner, 400, 250, { level, spawnAcc: -1e9, controller: owner });

/** Stand 20 of f's Swifts on the nest until `done`, then take them away. */
function stand(w: World, n: Nest, f: number, done: () => boolean): void {
  const us: number[] = [];
  for (let k = 0; k < 20; k++) us.push(spawnUnit(w, f, Kind.Swift, 400 + (k % 5) * 3, 250 + Math.floor(k / 5) * 3, 400, 250, 10));
  for (let t = 0; t < 60 * TICK_HZ && !done(); t++) {
    step(w, []);
    drops += w.fx.filter((e) => e.type === 'leveldown').length;
    w.fx = [];
  }
  expect(done()).toBe(true);
  for (const s of us) if (w.alive[s]) removeUnit(w, s);
}

let drops = 0;
const neutralize = (w: World, n: Nest, f: number) => stand(w, n, f, () => n.owner < 0);
const capture = (w: World, n: Nest, f: number) => stand(w, n, f, () => n.owner === f);

const DEFAULT = LEVEL.handover;
afterEach(() => {
  LEVEL.handover = DEFAULT;
  drops = 0;
});

describe("nest levels change hands (#460), 'capture'", () => {
  it('another player capturing a level-3 nest gets it at level 2', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    expect(n.level).toBe(3); // not at neutralization
    expect(n.heldBy).toBe(1);
    capture(w, n, 0);
    expect(n.level).toBe(2);
    expect(drops).toBe(1); // the client shows it
    expect('heldBy' in n).toBe(false);
  });

  it('dropsOnTake says when taking it would cost a level (bots can weigh it)', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 3);
    expect(dropsOnTake(w, n, 0)).toBe(true);
    expect(dropsOnTake(w, n, 1)).toBe(false);
    neutralize(w, n, 0);
    expect(dropsOnTake(w, n, 0)).toBe(true);
    expect(dropsOnTake(w, n, 1)).toBe(false);
    const wild = site(w, NEUTRAL, 2);
    expect(dropsOnTake(w, wild, 0)).toBe(false);
    LEVEL.handover = 'off';
    expect(dropsOnTake(w, n, 0)).toBe(false);
  });

  it('a nest that goes wild again forgets who held it', () => {
    LEVEL.handover = 'capture';
    const w = field();
    initEvents(w, { params: { swarm: null, drop: null, colossus: [], regrow: 1 }, swarmSpawns: [], dropSpots: [], colossusPaths: [] });
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    expect(n.heldBy).toBe(1);
    for (let t = 0; t < EVENTS.revertAfter + 2 * TICK_HZ && n.owner !== NEUTRAL; t++) step(w, []);
    expect(n.owner).toBe(NEUTRAL);
    expect('heldBy' in n).toBe(false);
  });

  it('a level-1 nest stays level 1', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 1);
    capture(w, n, 0);
    expect(n.level).toBe(1);
  });

  it('a levelled neutral nest no player held keeps its level', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, NEUTRAL, 2);
    capture(w, n, 0);
    expect(n.level).toBe(2);
  });

  it('the owner taking it back keeps the level', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    capture(w, n, 1);
    expect(n.level).toBe(3);
    // and it can still lose a level the next time
    capture(w, n, 0);
    expect(n.level).toBe(2);
  });

  it('the owner taking back a nest an enemy fully captured loses a level again', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 0, 3);
    capture(w, n, 1);
    expect(n.level).toBe(2);
    neutralize(w, n, 0);
    expect(n.level).toBe(2); // knocking it to unowned costs nothing
    capture(w, n, 0);
    expect(n.level).toBe(1);
    expect(drops).toBe(2);
  });

  it('is the default rule', () => {
    expect(DEFAULT).toBe('capture');
  });

  it('an ally taking it back keeps the level; an enemy does not', () => {
    LEVEL.handover = 'capture';
    const w = field([0, 1, 0]);
    const n = site(w, 0, 3);
    neutralize(w, n, 1);
    capture(w, n, 2);
    expect(n.level).toBe(3);
    neutralize(w, n, 1);
    capture(w, n, 1);
    expect(n.level).toBe(2);
  });

  it("a resigned player's nests come a level lower", () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 2);
    expect(applyCommand(w, { t: 'resign', p: 1 })).toBeNull();
    expect(n.level).toBe(2);
    capture(w, n, 0);
    expect(n.level).toBe(1);
  });

  it('a restored match carries who held each nest and plays on identically', () => {
    LEVEL.handover = 'capture';
    const setup = botMatch(11);
    const w = createWorld(setup);
    // Play until some nest is unowned with a holder on record (the bots raid each other).
    runTicks(w, 8 * 60 * TICK_HZ, { each: (w) => w.nests.some((n) => n.heldBy !== undefined) });
    const held = w.nests.find((n) => n.heldBy !== undefined);
    expect(held).toBeDefined();
    const r = restoreWorld(setup, snapshotWorld(w));
    expect(r.nests[held!.id].heldBy).toBe(held!.heldBy);
    expect(fullHash(r)).toBe(fullHash(w));
    runTicks(w, 60 * TICK_HZ);
    runTicks(r, 60 * TICK_HZ);
    expect(fullHash(r)).toBe(fullHash(w));
    expect(r.nests.map((n) => [n.level, n.heldBy ?? -1])).toEqual(w.nests.map((n) => [n.level, n.heldBy ?? -1]));
  });

  it('who held it is in the snapshot', () => {
    LEVEL.handover = 'capture';
    const w = field();
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    expect(JSON.parse(snapshotWorld(w).json).nests[0].heldBy).toBe(1);
  });
});

describe("nest levels change hands (#460), 'neutralize'", () => {
  it('drops once, as the nest is knocked to unowned, whoever retakes it', () => {
    LEVEL.handover = 'neutralize';
    const w = field();
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    expect(n.level).toBe(2);
    capture(w, n, 1);
    expect(n.level).toBe(2);
    neutralize(w, n, 0);
    capture(w, n, 0);
    expect(n.level).toBe(1);
    expect('heldBy' in n).toBe(false);
  });

  it('a levelled neutral nest no player held keeps its level', () => {
    LEVEL.handover = 'neutralize';
    const w = field();
    const n = site(w, NEUTRAL, 2);
    capture(w, n, 0);
    expect(n.level).toBe(2);
  });
});

describe("nest levels change hands (#460), 'off'", () => {
  it('keeps the level and records nothing', () => {
    LEVEL.handover = 'off';
    const w = field();
    const n = site(w, 1, 3);
    neutralize(w, n, 0);
    capture(w, n, 0);
    expect(n.level).toBe(3);
    expect('heldBy' in n).toBe(false);
    expect(snapshotWorld(w).json).not.toContain('heldBy');
  });
});
