import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
import { WARP_BOT, WARP_WHY } from '../../src/sim/ai/bot/config';
import { guardGates } from '../../src/sim/ai/bot/warp';
import { applyCommand } from '../../src/sim/commands';
import { Kind, WARP } from '../../src/sim/constants';
import { gateOf } from '../../src/sim/gates';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

/** `count` idle dots of f in a grid at (x, y). */
function dots(w: World, f: number, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const ux = x + (i % 6) * 10, uy = y + Math.floor(i / 6) * 10;
    spawnUnit(w, f, Kind.Dot, ux, uy, ux, uy, 10);
  }
}

/** Bot 0 and its ally 1 on team 0, faction 2 on team 1, on an open 2600 x 800 field with Warp on. */
function field(difficulty = 2): { w: World; bot: Bot } {
  const w = arena(5, 2600, 800);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  w.warpOn = true;
  w.endless = true;
  for (const f of [0, 1, 2]) w.factions[f].energy = 100;
  const bot = new Bot(0, { difficulty, personality: 'expander' }, 9);
  w.bots.push(bot);
  return { w, bot };
}

/** A Hard bot thinks every 24 ticks and a Normal one every 45, so 50 ticks hold one think. */
const THINK = 50;
const why = (k: (typeof WARP_WHY)[number]) => WARP_WHY.indexOf(k);

/** Bot 0's group at home (x 200) and its far nest (x 2300) under attack. */
function farDefense(difficulty = 2) {
  const { w, bot } = field(difficulty);
  const home = nest(w, 0, 200, 400, { spawnAcc: -1e9, capital: true });
  const far = nest(w, 0, 2300, 400, { spawnAcc: -1e9 });
  nest(w, 2, 2500, 100, { spawnAcc: -1e9 });
  dots(w, 0, 160, 360, 40);
  dots(w, 2, far.x - 20, far.y - 20, 12);
  return { w, bot, home, far };
}

describe('bots and Warp (#407)', () => {
  it('a far nest under attack gets a gate from the group at home, and the group goes through', () => {
    const { w, bot, home, far } = farDefense();
    runTicks(w, THINK);
    const g = gateOf(w, 0)!;
    expect(g).toMatchObject({ na: home.id, nb: far.id });
    // each end stands off its nest's body, toward the other, so a click on the nest still reaches it
    expect(g.bx).toBeLessThan(far.x - far.r - WARP.ring);
    expect(g.ax).toBeGreaterThan(home.x + home.r + WARP.ring);
    expect(bot.warps[why('defend')]).toBe(1);
    let through = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.via[i] === g.id) through++;
    expect(through).toBeGreaterThanOrEqual(WARP_BOT.group);
    // one gate is enough: the cooldown waits for it to close
    runTicks(w, THINK * 2);
    expect(bot.warps.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('Normal bots defend this way too; Easy and Beginner never open a gate', () => {
    expect(farDefense(1).bot.warps).toEqual([0, 0, 0]);
    const normal = farDefense(1);
    runTicks(normal.w, THINK);
    expect(normal.bot.warps[why('defend')]).toBe(1);
    for (const d of [0, 4]) {
      const { w, bot } = farDefense(d);
      runTicks(w, 120);
      expect(gateOf(w, 0)).toBeNull();
      expect(bot.warps).toEqual([0, 0, 0]);
    }
  });

  it('no gate where Warp is off, or for a walk the dots near the nest can cover', () => {
    const off = farDefense();
    off.w.warpOn = false;
    runTicks(off.w, THINK);
    expect(gateOf(off.w, 0)).toBeNull();
    const covered = farDefense();
    dots(covered.w, 0, covered.far.x - 300, covered.far.y, 40);
    runTicks(covered.w, THINK);
    expect(covered.bot.warps[why('defend')]).toBe(0);
  });

  it('a Hard bot attacking far, beside a nest its team holds, opens a gate there; Normal walks', () => {
    for (const [d, casts] of [[2, 1], [1, 0]]) {
      const { w, bot } = field(d);
      nest(w, 0, 200, 400, { spawnAcc: -1e9, capital: true });
      const ally = nest(w, 1, 2150, 400, { spawnAcc: -1e9 });
      const target = nest(w, 2, 2450, 400, { spawnAcc: -1e9 });
      dots(w, 0, 160, 360, 60);
      // past the opening, so rivals' nests are fair game
      w.tick = 4 * 60 * 30;
      runTicks(w, THINK);
      expect(bot.focus).toBe(target.id);
      expect(bot.warps[why('attack')]).toBe(casts);
      if (casts) expect(gateOf(w, 0)).toMatchObject({ nb: ally.id });
    }
  });

  it('guard: an enemy gate exit near its nest counts its riders as a threat there', () => {
    const { w, bot } = field();
    const home = nest(w, 0, 300, 400, { spawnAcc: -1e9 });
    nest(w, 2, 1200, 400, { spawnAcc: -1e9 });
    nest(w, 2, 2400, 400, { spawnAcc: -1e9 });
    // faction 2's gate from its far nest to the one 900 px from ours: no threat yet
    expect(applyCommand(w, { t: 'warp', p: 2, x: 2350, y: 400, tx: 1150, ty: 400, units: [] })).toBeNull();
    let t = assess(bot, w);
    guardGates(bot, w, t);
    expect(t.hostile[home.id]).toBe(0);
    // within guardNear, with nobody using it: still no threat
    w.gates[0].bx = home.x + WARP_BOT.guardNear - 10;
    t = assess(bot, w);
    guardGates(bot, w, t);
    expect(t.hostile[home.id]).toBe(0);
    // 20 of faction 2's dots headed into it: half of them
    for (let i = 0; i < 20; i++) spawnUnit(w, 2, Kind.Dot, 2300 + i, 450, 2350, 400, 10);
    for (let i = 0; i < w.n; i++) if (w.owner[i] === 2) w.via[i] = w.gates[0].id;
    t = assess(bot, w);
    guardGates(bot, w, t);
    expect(t.hostile[home.id]).toBe(20 * WARP_BOT.guardShare);
  });
});
