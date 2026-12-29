import { describe, expect, it } from 'vitest';
import { ASK_MS, LONE_ASKS, GuestLobby } from '../../../src/net/lobby';
import { PROTOCOL_VERSION, type Msg } from '../../../src/net/wire/protocol';
import { decodeMsg, encodeMsg } from '../../../src/net/wire/codec';
import { play, room } from '../../rig';
import { occupant } from './occupant';
import '../../../src/sim/playtestLoad';

describe('the seat token reaches the host only (#202)', () => {
  /** every peer that ever got `token`, other than `host` */
  const leakedTo = (hellos: { to: string; token: string }[], token: string, host: string) => [...new Set(hellos.filter((h) => h.token === token && h.to !== host).map((h) => h.to))];

  it('joining: the others hear a hello with no token; the host alone gets ours, and seats us by it', () => {
    const rm = room();
    rm.meetLatestFirst(true);
    const h = rm.host();
    rm.guest('A');
    const b = rm.guest('B');
    const fromB = rm.hellos().filter((x) => x.from === 'B');
    expect(fromB.filter((x) => x.to === 'A').every((x) => x.token === '')).toBe(true);
    expect(fromB.filter((x) => x.token === rm.tokenOf('B')).map((x) => x.to)).toEqual(['H']);
    expect(leakedTo(rm.hellos(), rm.tokenOf('A'), 'H')).toEqual([]);
    expect(b.lobby.mySeat).toBeGreaterThanOrEqual(0);
    expect(h.lobby.state.rows[b.lobby.mySeat]).toMatchObject({ peer: 'B' });
  });

  it('a reload mid-match: the token goes to the host alone, and the seat comes back', () => {
    const p = play({ botSecs: 30 });
    p.meetLatestFirst(true);
    p.run(3000);
    const seatB = p.matches.get('B')!.session.localSeat;
    const g = p.reload('B', 'B2');
    expect(g.refused).toEqual([]);
    expect(p.h.lobby.state.rows[seatB]).toMatchObject({ peer: 'B2' });
    expect(leakedTo(p.hellos(), p.tokenOf('B'), 'H')).toEqual([]);
  });

  it('a reload after hosting moved: the token goes to the new host alone', () => {
    const p = play({ botSecs: 30, guests: ['A', 'B', 'C'] });
    p.run(8000);
    expect(p.matches.get('H')!.handOff()).toBe(true);
    p.run(150);
    p.quit('H');
    p.run(3000);
    p.takeRoom('A');
    p.meetLatestFirst(true);
    const before = p.hellos().length;
    p.quit('B');
    p.run(1000);
    const g = p.rejoin('B', 'B2');
    expect(g.refused).toEqual([]);
    expect(g.lobby.state!.host).toBe('A');
    expect(leakedTo(p.hellos().slice(before), p.tokenOf('B'), 'A')).toEqual([]);
    // the others say who hosts now (#208)
    expect(p.answers().filter((x) => x.to === 'B2').map((x) => `${x.from}:${x.peer}`).sort()).toEqual(['A:A', 'C:A']);
  });

  it('a closed room still lets a player back by the second hello; a stranger is still refused', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    const seat = a.lobby.mySeat;
    h.lobby.setLocked(true);
    const a2 = rm.guest('A2');
    expect(a2.refused).toEqual([]);
    expect(a2.lobby.mySeat).toBe(seat);
    expect(rm.guest('Z').refused[0]).toMatch(/closed/);
  });

  it('a question only asks who hosts: the answer is `host`, and no seat, room or refusal', () => {
    const rm = room();
    const h = rm.host();
    h.lobby.setLocked(true);
    const got: string[] = [];
    const t = rm.link('X');
    t.transport.onMessage = (_p, bytes) => got.push(decodeMsg(bytes)?.k ?? '?');
    t.transport.send('H', encodeMsg({ k: 'hello', proto: PROTOCOL_VERSION, build: 'test', mobile: false, char: 3, token: '', query: true }));
    expect(got).toEqual(['host']);
    expect(occupant(h.lobby.state).includes('X')).toBe(false);
  });

  it('the others only ever get a question from a newcomer, never a token', () => {
    const rm = room();
    rm.meetLatestFirst(true);
    rm.host();
    rm.guest('A');
    rm.guest('B');
    const toA = rm.hellos().filter((x) => x.from === 'B' && x.to === 'A');
    expect(toA.length).toBeGreaterThan(0);
    expect(toA.every((x) => x.query && x.token === '')).toBe(true);
  });

  it('a stranger turned away never sees the room: not when it’s closed, not mid-match', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    h.lobby.setLocked(true);
    const z = rm.guest('Z');
    let changed = 0;
    z.lobby.onChange = () => changed++;
    expect(z.refused[0]).toMatch(/closed/);
    expect(z.lobby.state).toBeNull();
    const p = play();
    p.run(2000);
    const late = p.guest('Late');
    expect(late.refused[0]).toMatch(/already started/);
    expect(late.lobby.state).toBeNull();
    expect(changed).toBe(0);
  });

  it('a page with no seat token still joins, with no seal, as before', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A', { token: '' });
    expect(a.refused).toEqual([]);
    expect(a.lobby.mySeat).toBeGreaterThanOrEqual(0);
    expect((h.lobby.state.rows[a.lobby.mySeat] as { seal?: string }).seal).toBeUndefined();
  });

  it('a reload in the same tab goes straight to a host it told before: the token, with no question first', () => {
    const p = play({ botSecs: 30 });
    p.meetLatestFirst(true);
    p.run(3000);
    const seatB = p.matches.get('B')!.session.localSeat;
    p.quit('B');
    const before = p.hellos().length;
    const g = p.guest('B2', { token: p.tokenOf('B'), told: ['H'] });
    const mine = p.hellos().slice(before).filter((x) => x.from === 'B2');
    expect(mine.filter((x) => x.to === 'H').map((x) => x.query)).toEqual([false]);
    expect(mine.filter((x) => x.to !== 'H').every((x) => x.query)).toBe(true);
    expect(g.start()?.tick).toBeGreaterThan(0);
    expect(p.h.lobby.state.rows[seatB]).toMatchObject({ peer: 'B2' });
  });

  /** `id`, modified: it answers every "who hosts?" itself, and passes everything else on (#208) */
  const liar = (rm: ReturnType<typeof room>, id: string, answer: (asker: string) => Msg) => {
    const t = rm.routerOf(id).transport;
    const inner = t.onMessage;
    t.onMessage = (peer, bytes) => {
      const m = decodeMsg(bytes);
      if (m?.k === 'hello' && m.query) t.send(peer, encodeMsg(answer(peer)));
      else inner?.(peer, bytes);
    };
  };
  /** whoever ever got `token` */
  const gotToken = (rm: ReturnType<typeof room>, token: string) => [...new Set(rm.hellos().filter((x) => x.token === token).map((x) => x.to))];

  it('a peer that answers first, pretending to host, never gets the token: most players name the real host (#208)', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'host', peer: 'L' }));
    rm.meetLatestFirst(true);
    const b = rm.guest('B', { askMs: ASK_MS });
    // L answered first; nobody gets the token before the answers are heard out
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual([]);
    rm.clock.now += ASK_MS;
    b.lobby.update();
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
    expect(h.lobby.state.rows[b.lobby.mySeat]).toMatchObject({ peer: 'B' });
    expect(rm.answers().filter((x) => x.to === 'B' && x.from !== 'L').every((x) => x.peer === 'H')).toBe(true);
  });

  it('a forged room pushed at a newcomer counts as one answer, not as the host', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'lobby', state: JSON.stringify({ ...h.lobby.state, host: 'L' }) }));
    rm.meetLatestFirst(true);
    const b = rm.guest('B', { askMs: ASK_MS });
    rm.clock.now += ASK_MS;
    b.lobby.update();
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
    expect(b.lobby.host).toBe('H');
  });

  it('one against one: nobody gets the token; the newcomer asks again, then gives up', () => {
    const rm = room();
    rm.host();
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'host', peer: 'L' }));
    const b = rm.guest('B', { askMs: ASK_MS });
    let none = 0;
    b.lobby.onNoHost = (why) => why === 'none' && none++;
    const asks = () => rm.hellos().filter((x) => x.from === 'B' && x.query).length;
    const first = asks();
    for (let t = 0; t < 16000; t += ASK_MS) {
      rm.clock.now += ASK_MS;
      b.lobby.update();
    }
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual([]);
    expect(asks()).toBeGreaterThan(first);
    expect(none).toBe(1);
    // given up: no more questions
    const after = asks();
    for (let t = 0; t < 5000; t += ASK_MS) {
      rm.clock.now += ASK_MS;
      b.lobby.update();
    }
    expect(asks()).toBe(after);
  });

  /** step the clock in `ms` steps for `total`, delivering what's due and letting `b` decide */
  const step = (rm: ReturnType<typeof room>, b: { lobby: GuestLobby }, total: number, ms = 100) => {
    for (let t = 0; t < total; t += ms) {
      rm.clock.now += ms;
      rm.flush();
      b.lobby.update();
    }
  };

  it('a forged refusal counts as a claim to host: it doesn’t turn the newcomer away', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'refuse', reason: 'Go away.' }));
    rm.meetLatestFirst(true);
    const b = rm.guest('B', { askMs: ASK_MS });
    step(rm, b, ASK_MS);
    expect(b.refused).toEqual([]);
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
    expect(h.lobby.state.rows[b.lobby.mySeat]).toMatchObject({ peer: 'B' });
  });

  it('a forged room that already seats the newcomer is only a claim: the newcomer takes the real host’s room', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    rm.guest('L');
    const forged = (asker: string): Msg => {
      const rows = structuredClone(h.lobby.state.rows);
      rows[rows.findIndex((r) => r.k === 'open')] = { k: 'human', team: 5, peer: asker, char: 1, mobile: false };
      return { k: 'lobby', state: JSON.stringify({ ...h.lobby.state, host: 'L', rows }) };
    };
    liar(rm, 'L', forged);
    rm.meetLatestFirst(true);
    const b = rm.guest('B', { askMs: ASK_MS });
    expect(b.lobby.host).toBeNull();
    step(rm, b, ASK_MS);
    expect(b.lobby.host).toBe('H');
    expect(b.lobby.state?.host).toBe('H');
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
  });

  it('a link that keeps flapping doesn’t hold the decision back', () => {
    const rm = room();
    rm.host();
    rm.guest('A');
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'host', peer: 'L' }));
    const b = rm.guest('B', { askMs: ASK_MS });
    for (let t = 0; t < 1000 && !b.lobby.host; t += 100) {
      if (t % 400 === 0) {
        rm.drop('B', 'L');
        rm.reconnect('B', 'L');
      }
      step(rm, b, 100);
    }
    expect(b.lobby.host).toBe('H');
    expect(rm.clock.now).toBeLessThanOrEqual(ASK_MS + 100);
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
  });

  it('a liar alone on the fastest link waits: the honest answers behind slower links still decide', () => {
    const rm = room();
    rm.host();
    rm.guest('A');
    rm.guest('L');
    liar(rm, 'L', () => ({ k: 'host', peer: 'L' }));
    // B's links to H and A take 1.5 s there and back; L answers at once
    rm.lag('B', 'H', 1500);
    rm.lag('B', 'A', 1500);
    const b = rm.guest('B', { askMs: ASK_MS });
    step(rm, b, 1400);
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual([]);
    step(rm, b, 1000);
    expect(b.lobby.host).toBe('H');
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
  });

  it('honest players dropping away don’t leave the liars a majority', () => {
    const rm = room();
    rm.host();
    rm.guest('A');
    rm.guest('L');
    rm.guest('M');
    liar(rm, 'L', () => ({ k: 'host', peer: 'L' }));
    liar(rm, 'M', () => ({ k: 'host', peer: 'L' }));
    const b = rm.guest('B', { askMs: ASK_MS });
    rm.drop('B', 'H');
    rm.drop('B', 'A');
    step(rm, b, 16000, ASK_MS);
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual([]);
  });

  it('a player out of touch with the host doesn’t vouch for it', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    rm.drop('A', 'H');
    const b = rm.guest('B', { askMs: ASK_MS });
    step(rm, b, ASK_MS * LONE_ASKS);
    expect(rm.answers().filter((x) => x.from === 'A' && x.to === 'B')).toEqual([]);
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
    expect(h.lobby.state.rows[b.lobby.mySeat]).toMatchObject({ peer: 'B' });
  });

  it('just the host and us: its word is enough, once heard out for a lone claim', () => {
    const rm = room();
    const h = rm.host();
    const b = rm.guest('B', { askMs: ASK_MS });
    rm.clock.now += ASK_MS * LONE_ASKS - 1;
    b.lobby.update();
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual([]);
    rm.clock.now += 1;
    b.lobby.update();
    expect(gotToken(rm, rm.tokenOf('B'))).toEqual(['H']);
    expect(h.lobby.state.rows[b.lobby.mySeat]).toMatchObject({ peer: 'B' });
  });
});
