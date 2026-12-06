import { describe, expect, it } from 'vitest';
import * as match from '../../src/net/match';
import { MatchCtx } from '../../src/net/match/context';
import type { Transport } from '../../src/net/transport/transport';

const sources = import.meta.glob<string>('../../src/net/match/*.ts', { query: '?raw', import: 'default', eager: true });
const importsOf = (src: string) => [...src.matchAll(/^import (type )?.*from '([^']+)';$/gm)].map((m) => ({ type: !!m[1], from: m[2] }));

// What the split of match.ts (#346) must keep.
describe('net/match split (#346)', () => {
  it('only local.ts pulls in the fake network, so net/mp loads without it', () => {
    const users = Object.entries(sources)
      .filter(([, src]) => importsOf(src).some((i) => !i.type && i.from.endsWith('/transport/fake')))
      .map(([path]) => path.split('/').pop());
    expect(users).toEqual(['local.ts']);
  });

  it('ranking.ts stays pure: types are all it imports', () => {
    const src = sources['../../src/net/match/ranking.ts'];
    expect(importsOf(src).every((i) => i.type)).toBe(true);
  });

  it("'net/match' still exports what it did before the split", () => {
    for (const name of ['NetMatch', 'rankOf', 'runnerScore', 'rankByLinks', 'worthMoving', 'epochFor', 'roundOf', 'EPOCH_SEATS', 'BEAT_MS', 'LONELY_MS', 'OWNER_QUIET_AFTER_END_MS', 'SILENCE_MS']) {
      expect(match, name).toHaveProperty(name);
    }
  });

  it('MatchCtx: others, seatOf and host', () => {
    const remote = { self: 'A', onMessage: null, onPeer: null, send: () => undefined, close: () => undefined } as Transport;
    const peers = [0, 1, 2].map((seat) => ({ seat, team: seat, peer: 'ABC'[seat], mobile: false }));
    const c = new MatchCtx({ session: () => null!, remote, seat: 0, peers, leader: 'B', clock: () => 0, cleanup: () => undefined });
    c.gone.add('C');
    expect(c.others()).toEqual(['B']);
    expect(c.seatOf('C')).toBe(2);
    expect(c.seatOf('Z')).toBe(-1);
    // the leader hosts unless told otherwise
    expect(c.owner).toBe(1);
    expect(c.host).toBe(false);
    expect(c.leaderSeat).toBe(1);
  });
});
