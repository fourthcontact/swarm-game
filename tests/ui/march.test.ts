import { describe, expect, it } from 'vitest';
import { marchGate, type Timer } from '../../src/ui/campaign/march';

/** A timer the test fires by hand. */
function handTimer(): Timer & { fire(): void; pending: number } {
  const q: (() => void)[] = [];
  return {
    set: (fn) => q.push(fn),
    fire: () => q.shift()!(),
    get pending() {
      return q.length;
    },
  };
}

describe('run map march (#309)', () => {
  it('leaving mid-march is refused, and the move still happens once', () => {
    const t = handTimer();
    const gate = marchGate(t);
    const log: string[] = [];
    expect(gate.start(900, () => log.push('go'), () => log.push('failed'))).toBe(true);
    expect(gate.moving).toBe(true);
    gate.idle(() => log.push('leave'));
    expect(gate.start(900, () => log.push('go again'), () => {})).toBe(false);
    expect(t.pending).toBe(1);
    t.fire();
    expect(log).toEqual(['go']);
  });

  it('leaving before any march goes at once', () => {
    const gate = marchGate(handTimer());
    const log: string[] = [];
    gate.idle(() => log.push('leave'));
    expect(log).toEqual(['leave']);
  });

  it('a failed move frees the map: leave and march work again', () => {
    const t = handTimer();
    const gate = marchGate(t);
    const log: string[] = [];
    gate.start(
      0,
      () => {
        throw new Error('boom');
      },
      (err) => log.push(`failed: ${(err as Error).message}`),
    );
    t.fire();
    expect(gate.moving).toBe(false);
    gate.idle(() => log.push('leave'));
    expect(gate.start(0, () => log.push('go'), () => {})).toBe(true);
    t.fire();
    expect(log).toEqual(['failed: boom', 'leave', 'go']);
  });
});
