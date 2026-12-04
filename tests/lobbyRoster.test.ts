import { describe, expect, it } from 'vitest';
import type { LobbyState } from '../src/net/lobby';
import type { LinkInfo } from '../src/net/transport';
import { netHtml, seatHtml, teamSelect, type SeatCtx } from '../src/ui/lobby/roster';
import { prefs, room } from './rig';

// The roster rows pulled out of lobbyScreen (#340): plain strings, no DOM needed.
const lobby = (): LobbyState => {
  const { host, guest } = room();
  const h = host({ prefs: prefs({ color: 0 }) });
  guest('A');
  return structuredClone(h.lobby.state);
};
const ctx = (s: LobbyState, o: Partial<SeatCtx> = {}): SeatCtx => ({ state: s, me: 'H', isHost: true, links: new Map(), seated: true, ...o });

describe('lobby roster (#340)', () => {
  it('shows a link’s round trip and the relay, and nothing before either is known', () => {
    const links = new Map<string, LinkInfo>([['A', { rtt: 80 } as LinkInfo], ['B', { rtt: 300, relay: true } as LinkInfo], ['C', {} as LinkInfo]]);
    expect(netHtml(links, 'A')).toContain('class="good"');
    expect(netHtml(links, 'A')).toContain('80 ms');
    expect(netHtml(links, 'B')).toContain('class="bad"');
    expect(netHtml(links, 'B')).toContain('relay</i>');
    expect(netHtml(links, 'C')).toBe('');
    expect(netHtml(links, 'D')).toBe('');
  });

  it('offers a team picker only in a team game, locked unless editable', () => {
    const s = lobby();
    expect(teamSelect(s, s.rows[0], true)).toBe('');
    s.teams = true;
    expect(teamSelect(s, s.rows[0], true)).toContain('<select data-a="team">');
    expect(teamSelect(s, s.rows[0], false)).toContain(' disabled');
  });

  it('gives the host Remove on a guest, and a guest no host controls', () => {
    const s = lobby();
    const a = s.rows.findIndex((r) => r.k === 'human' && r.peer === 'A');
    const h = s.rows.findIndex((r) => r.k === 'human' && r.peer === 'H');
    expect(seatHtml(ctx(s), s.rows[a], a)).toContain('data-a="kick"');
    expect(seatHtml(ctx(s), s.rows[h], h)).toContain('(you, host)');
    const asGuest = ctx(s, { me: 'A', isHost: false });
    expect(seatHtml(asGuest, s.rows[a], a)).not.toContain('data-a="kick"');
    expect(seatHtml(asGuest, s.rows[h], h)).toContain('<small>(host)</small>');
  });

  it('lets a seated player take an open colour, and the host add a bot there', () => {
    const s = lobby();
    const o = s.rows.findIndex((r) => r.k === 'open');
    expect(seatHtml(ctx(s), s.rows[o], o)).toContain('data-a="sit"');
    expect(seatHtml(ctx(s), s.rows[o], o)).toContain('data-a="bot"');
    expect(seatHtml(ctx(s, { seated: false }), s.rows[o], o)).not.toContain('data-a="sit"');
    s.phase = 'starting';
    expect(seatHtml(ctx(s), s.rows[o], o)).not.toContain('data-a=');
  });
});
