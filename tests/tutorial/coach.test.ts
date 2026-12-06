import { describe, expect, it } from 'vitest';
import { MISSIONS, MissionRun } from '../../src/game/tutorial';
import type { TimedCommand } from '../../src/game/session';
import { createWorld } from '../../src/sim/setup';

// The coach runs every frame (#313): its context is one reused object, and
// "ordered since the step began" reads the log in place.
describe('tutorial coach context (#313)', () => {
  const mission = MISSIONS.find((m) => m.id === 'rally')!;
  const rally = (tick: number): TimedCommand => ({ tick, cmd: { t: 'rally', p: 0, nests: [0], x: 470, y: 180 } });
  const move = (tick: number): TimedCommand => ({ tick, cmd: { t: 'move', p: 0, units: [], x: 0, y: 0, nest: -1 } });

  it('ctx() refills one object with the current step start', () => {
    const run = new MissionRun(mission, 0);
    const w = createWorld(mission.setup());
    const log: TimedCommand[] = [];
    const a = run.ctx({ w, human: 0, log });
    expect(a).toMatchObject({ w, human: 0, log, since: 0 });
    run.since = 3;
    const b = run.ctx({ w, human: 1, log });
    expect(b).toBe(a);
    expect(b.since).toBe(3);
    expect(b.human).toBe(1);
  });

  it('only orders after the step began count', () => {
    const run = new MissionRun(mission, 0);
    const w = createWorld(mission.setup());
    const log: TimedCommand[] = [rally(1), move(2)];
    run.since = 1;
    expect(run.update({ w, human: 0, log })).toBe(false);
    log.push(move(3));
    expect(run.update({ w, human: 0, log })).toBe(false);
    log.push(rally(4));
    expect(run.update({ w, human: 0, log })).toBe(true);
    expect(run.step).toBe(1);
    expect(run.since).toBe(log.length);
  });
});
