import { describe, expect, it } from 'vitest';
import { SNAP_CHUNK } from '../../src/net/wire/protocol';
import { chunkSnap, packSnap, SnapAssembler, unpackSnap, type SnapMeta } from '../../src/net/wire/snapwire';

describe('snapshots on the wire (#164)', () => {
  const meta: SnapMeta = { tick: 4321, pausedBy: -1, seqBase: 17 };
  const world = new Uint8Array(70_000).map((_, i) => (i * 7) & 255);

  it('pack, chunk, reassemble in any order, unpack: the same bytes and meta', () => {
    const packed = packSnap(meta, world, false) as Uint8Array;
    const msgs = chunkSnap(meta.tick, packed);
    expect(msgs.length).toBe(Math.ceil(packed.length / SNAP_CHUNK));
    const asm = new SnapAssembler(() => 0);
    let whole: Uint8Array | null = null;
    for (const m of [...msgs].reverse()) if (m.k === 'snap') whole = asm.add('H', m) ?? whole;
    const back = unpackSnap(whole!) as { meta: SnapMeta; world: Uint8Array };
    expect(back.meta).toEqual(meta);
    expect([...back.world]).toEqual([...world]);
  });

  it('gzips (much smaller here) and unzips', async () => {
    const packed = await packSnap(meta, world, true);
    expect(packed.length).toBeLessThan(world.length / 4);
    const back = await unpackSnap(packed);
    expect(back.meta).toEqual(meta);
    expect([...back.world]).toEqual([...world]);
  });

  it('starts over on a different snapshot under the same tick, drops a stale one, refuses garbage', () => {
    let now = 0;
    const asm = new SnapAssembler(() => now, 10_000);
    const a = chunkSnap(9, packSnap(meta, world, false) as Uint8Array);
    const b = chunkSnap(9, packSnap(meta, world.subarray(0, 20_000), false) as Uint8Array);
    expect(asm.add('H', a[0] as never)).toBeNull();
    // b has fewer parts: a's half is thrown away, b completes on its own
    let done: Uint8Array | null = null;
    for (const m of b) done = asm.add('H', m as never) ?? done;
    expect((unpackSnap(done!) as { world: Uint8Array }).world.length).toBe(20_000);
    // a half-sent snapshot is forgotten after the timeout
    expect(asm.add('H', a[0] as never)).toBeNull();
    now = 20_000;
    for (const m of a.slice(1)) expect(asm.add('H', m as never)).toBeNull();
    expect(() => unpackSnap(new Uint8Array([9, 1, 2]))).toThrow();
    expect(() => unpackSnap(new Uint8Array([0, 0, 0, 0, 99]))).toThrow();
  });
});
