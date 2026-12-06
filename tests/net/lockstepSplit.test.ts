import { describe, expect, it } from 'vitest';
import * as sequencer from '../../src/net/lockstep/sequencer';
import { Jitter, jitterTicks, type JitterOptions } from '../../src/net/lockstep/session/jitter';
import { PendingOrders } from '../../src/net/lockstep/session/pending';
import { Bad, Reader, Writer } from '../../src/net/wire/bytes';
import type { Command } from '../../src/sim/commands';
import { DT } from '../../src/sim/constants';

const DT_MS = DT * 1000;

// What the wire and lockstep splits (#348) expose, and must keep.
describe('wire/bytes (#348)', () => {
  it('round-trips varints, zigzag, floats and strings', () => {
    const w = new Writer();
    const uvs = [0, 1, 127, 128, 300, 2 ** 32, Number.MAX_SAFE_INTEGER];
    const svs = [0, -1, 1, -64, 64, -(2 ** 40)];
    for (const v of uvs) w.uv(v);
    for (const v of svs) w.sv(v);
    w.f64(-0.1);
    w.str('héllo', 16);
    const r = new Reader(w.done());
    expect(uvs.map(() => r.uv())).toEqual(uvs);
    expect(svs.map(() => r.sv())).toEqual(svs);
    expect(r.f64()).toBe(-0.1);
    expect(r.str(16)).toBe('héllo');
    r.end();
  });

  it('a varint is LEB128: 300 is two bytes', () => {
    const w = new Writer();
    w.uv(300);
    expect([...w.done()]).toEqual([0xac, 0x02]);
  });

  it('rejects overlong varints, truncation and trailing bytes', () => {
    expect(() => new Reader(new Uint8Array([0x81, 0x00])).uv()).toThrow(Bad);
    expect(() => new Reader(new Uint8Array([0x80])).uv()).toThrow(Bad);
    expect(() => new Reader(new Uint8Array([5])).upTo(4)).toThrow(Bad);
    const r = new Reader(new Uint8Array([1, 2]));
    r.u8();
    expect(() => r.end()).toThrow(Bad);
  });

  it('the writer throws on what it cannot encode', () => {
    expect(() => new Writer().uv(-1)).toThrow();
    expect(() => new Writer().uv(0.5)).toThrow();
    expect(() => new Writer().str('abc', 2)).toThrow();
  });
});

describe('lockstep/session/jitter (#348)', () => {
  const opts = (): JitterOptions => ({ minBuffer: 1, maxBuffer: 8, marginMs: 12, jitterWindow: 300, lowerMs: 3000 });

  it('jitterTicks: the p95 spread plus the margin, in whole ticks', () => {
    expect(jitterTicks([5, 5, 5, 5], 12)).toBe(1);
    expect(jitterTicks([0, 0, 0, 0], DT_MS)).toBe(1); // exactly a tick is one, not two
    // 20 samples: the p95 is the largest
    expect(jitterTicks([...new Array(19).fill(0), 3 * DT_MS], 0)).toBe(3);
  });

  it('retargets up at once and down a tick per lowerMs', () => {
    const j = new Jitter(opts());
    expect(j.target).toBe(1);
    for (let t = 1; t <= 20; t++) j.arrived(t, t * DT_MS + (t % 2) * 3 * DT_MS, false);
    j.retarget(1000);
    expect(j.target).toBe(4);
    // calm again: a resume restarts the clock and the old spread is forgotten
    j.arrived(21, 5000 + 21 * DT_MS, true);
    for (let t = 22; t <= 40; t++) j.arrived(t, 5000 + t * DT_MS, false);
    j.retarget(2000);
    expect(j.target).toBe(4); // too soon to lower
    j.retarget(4000);
    expect(j.target).toBe(3);
  });

  it('a fixed buffer holds the target; null measures again', () => {
    const o = opts();
    const j = new Jitter({ ...o, fixedBuffer: 2 });
    expect(j.target).toBe(2);
    j.setFixed(5);
    expect(j.target).toBe(5);
    j.setFixed(null);
    expect(j.target).toBe(5);
  });

  it('records buffered counts, with a last bucket for "more"', () => {
    const j = new Jitter(opts());
    j.record(0);
    j.record(3);
    j.record(1000);
    expect(j.hist.length).toBe(33);
    expect([j.hist[0], j.hist[3], j.hist[32]]).toEqual([1, 1, 1]);
  });
});

describe('lockstep/session/pending (#348)', () => {
  const cmd = (p: number): Command => ({ t: 'resign', p });

  it('lands an order once, then takes it when it runs', () => {
    const q = new PendingOrders();
    q.add(1, cmd(0), 100);
    expect(q.land(1, 7)?.tick).toBe(7);
    expect(q.land(1, 8)).toBeUndefined();
    expect(q.size).toBe(1);
    expect(q.take(1)?.issuedAt).toBe(100);
    expect(q.take(1)).toBeUndefined();
    expect(q.size).toBe(0);
  });

  it('resends late orders in order, and gives up after maxResends', () => {
    const q = new PendingOrders();
    q.add(1, cmd(0), 0);
    q.add(2, cmd(0), 0);
    q.add(3, cmd(0), 900);
    q.land(2, 5);
    const sent: number[] = [], lost: number[] = [];
    const go = (now: number) => q.resend(now, 1000, 1, (s) => sent.push(s), (s) => lost.push(s));
    go(1000);
    expect(sent).toEqual([1]);
    go(1500);
    expect(sent).toEqual([1]); // 1 was just resent, 3 isn't late yet
    go(2000);
    expect(sent).toEqual([1, 3]);
    expect(lost).toEqual([1]);
    expect(q.has(1)).toBe(false);
  });

  it('unland: orders on turns from `next` on, and unlanded ones, go again at once', () => {
    const q = new PendingOrders();
    q.add(1, cmd(0), 0);
    q.add(2, cmd(0), 0);
    q.land(1, 4);
    q.land(2, 9);
    q.unland(5);
    const sent: number[] = [];
    q.resend(1, 1000, 8, (s) => sent.push(s), () => undefined);
    expect(sent).toEqual([2]);
    q.requeue(3, cmd(0), 0);
    q.resend(2, 1000, 8, (s) => sent.push(s), () => undefined);
    expect(sent).toEqual([2, 3]);
  });
});

describe('lockstep/sequencer (#348)', () => {
  it("'net/lockstep/sequencer' exports what net/sequencer did", () => {
    for (const name of ['Sequencer', 'SEQUENCER_DEFAULTS', 'KEEP_TURNS', 'rebuildState', 'oddOnes']) expect(sequencer, name).toHaveProperty(name);
  });

  it('oddOnes: the seats outside the majority', () => {
    expect(sequencer.oddOnes(new Map([[0, 1], [1, 1], [2, 2]]))).toEqual([2]);
    expect(sequencer.oddOnes(new Map([[0, 1], [1, 2]]))).toEqual([0, 1]);
    expect(sequencer.oddOnes(new Map([[0, 1], [1, 1]]))).toEqual([]);
  });
});
