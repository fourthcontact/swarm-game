import { afterEach, describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { ATTUNE, DOCTRINE, DT, Kind, NestType } from '../../src/sim/constants';
import { ATTUNE_BOT } from '../../src/sim/ai/bot/config';
import { applyCommand } from '../../src/sim/commands';
import { arsonOf, doctrineOf, phalanxOf, pierceLineOf, updateDoctrine } from '../../src/sim/doctrine';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { step } from '../../src/sim/step';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Attune and doctrine (#461). Each test sets what it needs, so it holds
// whatever constants.ts says.

const attuneWas = { ...ATTUNE }, doctrineWas = { ...DOCTRINE }, botWas = { ...ATTUNE_BOT };
afterEach(() => {
  Object.assign(ATTUNE, attuneWas);
  Object.assign(DOCTRINE, doctrineWas);
  Object.assign(ATTUNE_BOT, botWas);
});

/** A 2-faction arena where faction 0 holds a level-2 Hive at (400, 200), with energy to spare. */
function field(o: Partial<Nest> = {}): { w: World; n: Nest } {
  const w = arena(3, 800, 400);
  const n = nest(w, 0, 400, 200, { level: 2, ...o });
  nest(w, 1, 700, 200, { spawnAcc: -1e9, capital: true });
  w.factions[0].energy = 60;
  return { w, n };
}

const attune = (n: Nest, type: number, p = 0) => ({ t: 'attune' as const, p, nest: n.id, type });

describe('attune (#461)', () => {
  it('is refused while off, and changes nothing', () => {
    ATTUNE.on = false;
    const { w, n } = field();
    expect(applyCommand(w, attune(n, NestType.Forge))).toBe('locked');
    expect(n.type).toBe(NestType.Hive);
    expect(n.level).toBe(2);
    expect(w.factions[0].energy).toBe(60);
  });

  it('keeps spawning by default: no pause after an attune', () => {
    ATTUNE.on = true;
    const { w, n } = field();
    expect(applyCommand(w, attune(n, NestType.Spire))).toBeNull();
    expect(n.control).toBe(1);
    for (let t = 0; t < 100; t++) step(w, []);
    let spears = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] === Kind.Lancer) spears++;
    expect(spears).toBeGreaterThan(0);
  });

  it('retypes the nest for its cost: a level down, and with ATTUNE.control below 1 no spawns until it recovers', () => {
    ATTUNE.on = true;
    ATTUNE.control = 0.25;
    const { w, n } = field();
    expect(applyCommand(w, attune(n, NestType.Spire))).toBeNull();
    expect(n.type).toBe(NestType.Spire);
    expect(n.level).toBe(1);
    expect(n.control).toBe(ATTUNE.control);
    expect(w.factions[0].energy).toBe(60 - ATTUNE.cost);
    expect(w.fx.some((e) => e.type === 'attune' && e.nest === n.id && e.prev === NestType.Hive)).toBe(true);
    // Unattended recovery at 0.08/s, then Spears.
    const recover = Math.ceil((1 - ATTUNE.control) / (0.08 * DT));
    for (let t = 0; t < recover - 2; t++) step(w, []);
    expect(n.control).toBeLessThan(1);
    expect(w.count).toBe(0);
    for (let t = 0; t < 200; t++) step(w, []);
    expect(n.control).toBe(1);
    let spears = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.kind[i] === Kind.Lancer) spears++;
    expect(spears).toBeGreaterThan(0);
  });

  it('loses ATTUNE.levels levels, none at 0', () => {
    ATTUNE.on = true;
    ATTUNE.levels = 0;
    const { w, n } = field({ level: 3 });
    expect(applyCommand(w, attune(n, NestType.Forge))).toBeNull();
    expect(n.level).toBe(3);
    expect(w.fx.some((e) => e.type === 'leveldown')).toBe(false);
  });

  it('keeps a level-1 nest at level 1', () => {
    ATTUNE.on = true;
    const { w, n } = field({ level: 1 });
    expect(applyCommand(w, attune(n, NestType.Forge))).toBeNull();
    expect(n.level).toBe(1);
  });

  it('refuses a capital, a Bastion, a Bastion target, a nest not yours, a nest still recovering, and the same type', () => {
    ATTUNE.on = true;
    const { w, n } = field();
    const cap = nest(w, 0, 200, 200, { capital: true });
    const bastion = nest(w, 0, 300, 100, { type: NestType.Bastion });
    const theirs = w.nests[1];
    const low = nest(w, 0, 300, 300, { control: 0.9 });
    expect(applyCommand(w, attune(cap, NestType.Forge))).toBe('target');
    expect(applyCommand(w, attune(bastion, NestType.Forge))).toBe('target');
    expect(applyCommand(w, attune(n, NestType.Bastion))).toBe('target');
    expect(applyCommand(w, attune(theirs, NestType.Forge))).toBe('target');
    expect(applyCommand(w, attune(low, NestType.Forge))).toBe('target');
    expect(applyCommand(w, attune(n, NestType.Hive))).toBe('needless');
    expect(w.factions[0].energy).toBe(60);
  });

  it("refuses a type the faction hasn't unlocked, and short energy", () => {
    ATTUNE.on = true;
    const { w, n } = field();
    w.factions[0].nestTypes = (1 << NestType.Hive) | (1 << NestType.Forge);
    expect(applyCommand(w, attune(n, NestType.Spire))).toBe('locked');
    w.factions[0].energy = ATTUNE.cost - 1;
    expect(applyCommand(w, attune(n, NestType.Forge))).toBe('cost');
    expect(n.type).toBe(NestType.Hive);
  });

  it('sanitizes to a nest in range and a known type', () => {
    const { w, n } = field();
    expect(sanitizeCommand(w, attune(n, NestType.Forge))).toEqual(attune(n, NestType.Forge));
    expect(sanitizeCommand(w, { ...attune(n, NestType.Forge), nest: 99 })).toBeNull();
    expect(sanitizeCommand(w, { ...attune(n, NestType.Forge), type: 5 })).toBeNull();
    expect(sanitizeCommand(w, { ...attune(n, NestType.Forge), type: 1.5 })).toBeNull();
  });
});

describe('doctrine (#461)', () => {
  /** Faction 0 holds Hive + `types`, fully controlled unless `control` says otherwise. */
  function holding(types: number[], control = 1): World {
    const w = arena(3, 800, 400);
    nest(w, 0, 100, 100, { capital: true });
    types.forEach((type, k) => nest(w, 0, 200 + 60 * k, 300, { type, control, spawnAcc: -1e9 }));
    return w;
  }

  it('is never set while off', () => {
    DOCTRINE.need = 0;
    const w = holding([NestType.Forge, NestType.Forge]);
    updateDoctrine(w);
    expect(w.factions[0].doctrine).toBeUndefined();
    expect(phalanxOf(w, 0, Kind.Tank, 0)).toBe(0);
  });

  it('is the type held most, at the need, at full control', () => {
    DOCTRINE.need = 2;
    const one = holding([NestType.Forge]);
    updateDoctrine(one);
    expect(doctrineOf(one, 0)).toBe(-1);
    const w = holding([NestType.Spire, NestType.Forge, NestType.Spire]);
    updateDoctrine(w);
    expect(doctrineOf(w, 0)).toBe(NestType.Spire);
    const half = holding([NestType.Forge, NestType.Forge], 0.9);
    updateDoctrine(half);
    expect(doctrineOf(half, 0)).toBe(-1);
  });

  it('keeps the doctrine held on a tie, and drops it when a nest of the set is lost', () => {
    DOCTRINE.need = 2;
    const w = holding([NestType.Swift, NestType.Swift, NestType.Forge]);
    updateDoctrine(w);
    expect(doctrineOf(w, 0)).toBe(NestType.Swift);
    nest(w, 0, 600, 300, { type: NestType.Forge, spawnAcc: -1e9 }); // two Forges, two Dens: a tie
    updateDoctrine(w);
    expect(doctrineOf(w, 0)).toBe(NestType.Swift);
    for (const n of w.nests) if (n.type === NestType.Swift) n.owner = -1;
    updateDoctrine(w);
    expect(doctrineOf(w, 0)).toBe(NestType.Forge);
  });

  it("doesn't count a type the faction hasn't unlocked", () => {
    DOCTRINE.need = 2;
    const w = holding([NestType.Forge, NestType.Forge]);
    w.factions[0].nestTypes = 1 << NestType.Hive;
    updateDoctrine(w);
    expect(doctrineOf(w, 0)).toBe(-1);
  });

  it('gives each kind its strain, merging with a campaign strain by the larger value', () => {
    DOCTRINE.need = 2;
    const forge = holding([NestType.Forge, NestType.Forge]);
    updateDoctrine(forge);
    expect(phalanxOf(forge, 0, Kind.Tank, 0)).toBe(DOCTRINE.phalanx);
    expect(phalanxOf(forge, 0, Kind.Tank, 0.2)).toBe(0.2);
    expect(phalanxOf(forge, 0, Kind.Dot, 0)).toBe(0);
    expect(pierceLineOf(forge, 0, false)).toBe(false);
    const spire = holding([NestType.Spire, NestType.Spire]);
    updateDoctrine(spire);
    expect(pierceLineOf(spire, 0, false)).toBe(true);
    const den = holding([NestType.Swift, NestType.Swift]);
    updateDoctrine(den);
    expect(arsonOf(den, 0, 1)).toBe(DOCTRINE.arson);
    expect(arsonOf(den, 1, 1)).toBe(1);
  });

  it('a Den doctrine burns an enemy nest down faster under Raiders', () => {
    const drained = (need: number) => {
      DOCTRINE.need = need;
      const w = holding([NestType.Swift, NestType.Swift]);
      const target = nest(w, 1, 600, 100, { spawnAcc: -1e9 });
      w.factions[1].active = true;
      for (let k = 0; k < 4; k++) spawnUnit(w, 0, Kind.Swift, 600 + k, 100, 600 + k, 100, 0);
      for (let t = 0; t < 20; t++) step(w, []);
      return 1 - target.control;
    };
    expect(drained(2) / drained(0)).toBeCloseTo(DOCTRINE.arson, 1);
  });
});

describe('bots attune (#461)', () => {
  /** Bot 1 holds a safe Hive while its rival fields only Swarmers. */
  function scene(): { w: World; n: Nest } {
    const w = arena(3, 2400, 1200);
    nest(w, 1, 400, 600, { spawnAcc: -1e9, capital: true });
    const n = nest(w, 1, 600, 600, { spawnAcc: -1e9 });
    nest(w, 0, 2200, 600, { spawnAcc: -1e9, capital: true });
    for (let k = 0; k < 40; k++) spawnUnit(w, 0, Kind.Dot, 2100 + (k % 8) * 6, 500 + Math.floor(k / 8) * 6, 2100, 500, 0);
    w.factions[1].energy = 100;
    w.tick = 20000; // past the opening
    w.bots.push(new Bot(1, { difficulty: 3, personality: 'expander' }, 4));
    return { w, n };
  }

  it("doesn't attune at the default chance, 0", () => {
    ATTUNE.on = true;
    ATTUNE_BOT.chance = 0; // the playtest default is 0.08 (#456)
    const { w, n } = scene();
    for (let t = 0; t < 3000; t++) step(w, []);
    expect(n.type).toBe(NestType.Hive);
  });

  it("doesn't attune while ATTUNE is off", () => {
    ATTUNE.on = false;
    ATTUNE_BOT.chance = 0.08;
    const { w, n } = scene();
    for (let t = 0; t < 3000; t++) step(w, []);
    expect(n.type).toBe(NestType.Hive);
  });

  it('with ATTUNE_BOT.nearest, counters the nearest rival, not every rival together', () => {
    ATTUNE.on = true;
    ATTUNE_BOT.chance = 0.08;
    ATTUNE_BOT.nearest = 1;
    const { w, n } = scene();
    // A far rival fields more Shields than the near one's Swarmers: together they'd call for Spears.
    w.factions[2].active = true;
    w.setTeam(2, 2);
    nest(w, 2, 2300, 1100, { spawnAcc: -1e9, capital: true });
    for (let k = 0; k < 60; k++) spawnUnit(w, 2, Kind.Tank, 2250 + (k % 8) * 6, 1050 + Math.floor(k / 8) * 6, 2250, 1050, 0);
    nest(w, 0, 900, 600, { spawnAcc: -1e9 });
    for (let t = 0; t < 3000 && n.type === NestType.Hive; t++) step(w, []);
    expect(n.type).toBe(NestType.Forge);
  });

  it('with ATTUNE_BOT.keepHive, leaves a Hive alone', () => {
    ATTUNE.on = true;
    ATTUNE_BOT.chance = 0.08;
    ATTUNE_BOT.keepHive = 1;
    const { w, n } = scene();
    for (let t = 0; t < 3000; t++) step(w, []);
    expect(n.type).toBe(NestType.Hive);
  });

  it('retypes a safe nest toward the counter of what rivals field: Forge against Swarmers', () => {
    ATTUNE.on = true;
    ATTUNE_BOT.chance = 0.08;
    const { w, n } = scene();
    for (let t = 0; t < 3000 && n.type === NestType.Hive; t++) step(w, []);
    expect(n.type).toBe(NestType.Forge);
  });
});
