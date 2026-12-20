import { afterEach, describe, expect, it } from 'vitest';
import { applyJobs } from '../../src/app/dev/jobs';
import { JOBS } from '../../src/sim/constants';
import { RULESETS, ruleset, type Rules } from '../../src/sim/rules';

// The ?jobs playtest flag (#529).
const KNOBS = { ...JOBS };
afterEach(() => {
  Object.assign(JOBS, KNOBS);
  delete (RULESETS.tactical as Rules).jobs;
});

describe('?jobs (#529)', () => {
  it('no flag, or =off, leaves Tactical without jobs', () => {
    expect(applyJobs(null)).toBe(false);
    expect(applyJobs('off')).toBe(false);
    expect(ruleset('tactical').jobs).toBeUndefined();
  });

  it('turns jobs on in Tactical only, both jobs', () => {
    expect(applyJobs('')).toBe(true);
    expect(ruleset('tactical').jobs).toBe(true);
    expect(ruleset('rush').jobs).toBeUndefined();
    expect([JOBS.door, JOBS.march]).toEqual([true, true]);
  });

  it('=door or =march plays with one job', () => {
    applyJobs('door');
    expect([JOBS.door, JOBS.march]).toEqual([true, false]);
    Object.assign(JOBS, KNOBS);
    applyJobs('march');
    expect([JOBS.door, JOBS.march]).toEqual([false, true]);
  });
});
