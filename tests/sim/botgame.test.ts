import { it, expect } from 'vitest';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { FACTION_UNIT_CAP, TICK_HZ } from '../../src/sim/constants';
import { botMatch } from '../helpers';

// Smoke test: a 4-bot FFA should make progress and stay cheap to step. A
// tick's cost follows the unit count, so the cap is what keeps it fast (#353:
// no wall-clock here).
it('bot FFA plays out', () => {
  const w = createWorld(botMatch(42));
  const minutes = 8;
  const start = w.nests.filter((n) => n.owner >= 0 && n.owner < 4).length;
  let most = 0;
  for (let t = 0; t < minutes * 60 * TICK_HZ && !w.over; t++) {
    step(w, []);
    for (let f = 0; f < 4; f++) most = Math.max(most, w.unitCount[f]);
  }
  // It ran to a winner or the full time.
  expect(w.over || w.tick === minutes * 60 * TICK_HZ).toBe(true);
  // Every bot spawned, fought and took nests.
  for (const f of w.factions.slice(0, 4)) {
    expect(f.stats.spawned).toBeGreaterThan(0);
    expect(f.stats.kills).toBeGreaterThan(0);
  }
  expect(w.factions.slice(0, 4).some((f) => f.stats.captured > 0)).toBe(true);
  expect(w.factions.slice(0, 4).reduce((s, f) => s + f.stats.captured, 0)).toBeGreaterThan(start);
  // No army outgrew the cap.
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThanOrEqual(FACTION_UNIT_CAP);
});

// #28: Hard bots open like the recorded human, taking a 2nd nest within ~30 s
// on small 1v1 maps instead of splitting dots off to hold crystals. The human
// proxy's opening is held to the same recordings in proxy.test.ts.
it('Hard bots expand early in a 1v1', () => {
  const second: number[] = [];
  for (const seed of [11, 12, 13, 14]) {
    const w = createWorld({
      seed,
      size: 'small',
      terrain: 'standard',
      events: 'normal',
      players: [0, 1].map((f) => ({ faction: f, team: f, human: false, bot: { difficulty: 2, personality: 'turtler' as const } })),
    });
    const at = [-1, -1];
    while (w.tick < 60 * TICK_HZ && at.some((t) => t < 0)) {
      step(w, []);
      w.fx = [];
      w.deaths = [];
      for (const f of [0, 1]) if (at[f] < 0 && w.nests.filter((n) => n.owner === f).length >= 2) at[f] = w.tick / TICK_HZ;
    }
    second.push(...at);
  }
  console.log('2nd nest at', second.join(', '));
  expect(second.every((t) => t > 0)).toBe(true);
  expect(second.reduce((a, b) => a + b, 0) / second.length).toBeLessThan(32);
});
