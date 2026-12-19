import { describe, expect, it } from 'vitest';
import type { LobbyState } from '../../src/net/lobby';
import type { LinkInfo } from '../../src/net/transport/transport';
import { editable, netHtml, panelHtml, rosterHtml, seatHtml, slotsHtml, type SeatCtx } from '../../src/ui/lobby/roster';
import { settingsHtml, summaryLine } from '../../src/ui/lobby/summary';
import { prefs, room } from '../rig';

// The roster rows (#340, laid out again in #392): plain strings, no DOM needed.
const lobby = (): LobbyState => {
  const { host, guest } = room();
  const h = host({ prefs: prefs({ color: 0 }) });
  guest('A');
  h.lobby.setRow(3, { k: 'bot', team: 0, difficulty: 1, personality: 'rusher' });
  return structuredClone(h.lobby.state);
};
const ctx = (s: LobbyState, o: Partial<SeatCtx> = {}): SeatCtx => ({ state: s, me: 'H', isHost: true, links: new Map(), seated: true, ...o });
const seatOf = (s: LobbyState, peer: string) => s.rows.findIndex((r) => r.k === 'human' && r.peer === peer);

describe('lobby roster (#340, #392)', () => {
  it('shows a link’s round trip and the relay, and nothing before either is known', () => {
    const links = new Map<string, LinkInfo>([['A', { rtt: 80 } as LinkInfo], ['B', { rtt: 300, relay: true } as LinkInfo], ['C', {} as LinkInfo]]);
    expect(netHtml(links, 'A')).toContain('class="good"');
    expect(netHtml(links, 'A')).toContain('80 ms');
    expect(netHtml(links, 'B')).toContain('class="bad"');
    expect(netHtml(links, 'B')).toContain('relay</i>');
    expect(netHtml(links, 'C')).toBe('');
    expect(netHtml(links, 'D')).toBe('');
  });

  it('rows hold no selects: a bot reads as one label, and only its editor gets the button', () => {
    const s = lobby();
    const html = rosterHtml(ctx(s));
    expect(html).not.toContain('<select');
    expect(seatHtml(ctx(s), s.rows[3], 3)).toContain('data-a="bot"');
    expect(seatHtml(ctx(s), s.rows[3], 3)).toContain('Normal · Rusher');
    expect(seatHtml(ctx(s, { me: 'A', isHost: false }), s.rows[3], 3)).not.toContain('data-a="bot"');
  });

  it('lists seats in join order, and by team in a team game', () => {
    const s = lobby();
    const order = [...rosterHtml(ctx(s)).matchAll(/data-seat="(\d+)"/g)].map((x) => Number(x[1]));
    expect(order).toEqual([seatOf(s, 'H'), seatOf(s, 'A'), 3]);
    s.teams = true;
    s.teamCount = 2;
    s.rows[seatOf(s, 'A')].team = 1;
    s.rows[3].team = 0;
    const html = rosterHtml(ctx(s));
    expect(html.match(/class="team-head"/g)).toHaveLength(2);
    expect(html.indexOf('Team A')).toBeLessThan(html.indexOf(`data-seat="3"`));
    expect(html.indexOf(`data-seat="3"`)).toBeLessThan(html.indexOf('Team B'));
    // a guest on team B gets Join on team A; the host gets + Bot on each
    const asGuest = rosterHtml(ctx(s, { me: 'A', isHost: false }));
    expect(asGuest).toContain('data-a="join" data-team="0"');
    expect(asGuest).not.toContain('data-a="join" data-team="1"');
    expect(asGuest).not.toContain('data-a="addbot"');
    expect(html).toContain('data-a="addbot" data-team="1"');
  });

  it('edits only what is ours: our colour, character and team; the host’s bots and guests', () => {
    const s = lobby();
    const a = seatOf(s, 'A');
    expect(editable(ctx(s), seatOf(s, 'H'))).toEqual(['colour', 'char']);
    expect(editable(ctx(s), 3)).toEqual(['colour', 'bot', 'acts']);
    expect(editable(ctx(s), a)).toEqual(['acts']);
    expect(editable(ctx(s, { me: 'A', isHost: false }), seatOf(s, 'H'))).toEqual([]);
    s.teams = true;
    expect(editable(ctx(s), a)).toEqual(['team', 'acts']);
    s.phase = 'starting';
    expect(editable(ctx(s), 3)).toEqual([]);
  });

  it('the panel offers free colours only, and Remove for the host', () => {
    const s = lobby();
    const html = panelHtml(ctx(s), 3, ['colour', 'acts'], []);
    // our own colour and A's are taken; an open one is free
    expect(html).toMatch(new RegExp(`data-v="${seatOf(s, 'A')}"[^>]*disabled`));
    expect(html).not.toMatch(/data-v="5"[^>]*disabled/);
    expect(html).toContain('data-a="unbot"');
    expect(panelHtml(ctx(s), seatOf(s, 'A'), ['acts'], [])).toContain('data-a="kick"');
  });

  it('shows the empty seats in one line, with steps for the host only', () => {
    const s = lobby();
    expect(slotsHtml(ctx(s))).toContain('3 open');
    expect(slotsHtml(ctx(s))).toContain('data-a="slot-"');
    expect(slotsHtml(ctx(s, { isHost: false }))).not.toContain('data-a=');
  });

  it('sums up the match for the header and for a guest', () => {
    const s = lobby();
    expect(summaryLine(s)).toBe(`Conquest · Rush · ${s.map.size[0].toUpperCase()}${s.map.size.slice(1)} · Free for all`);
    s.teams = true;
    s.teamCount = 3;
    expect(summaryLine(s)).toContain('3 teams');
    expect(settingsHtml(s)).toContain('<dt>Seed</dt>');
    s.randomMap = true;
    expect(settingsHtml(s)).not.toContain('<dt>Seed</dt>');
  });

  it('the summary shows Echoes on in a Quick match room, whose events roll at start (#443)', () => {
    const s = lobby();
    s.echoes = true;
    s.randomMap = true;
    s.map.events = 'off';
    expect(settingsHtml(s)).toMatch(/Echoes<\/[a-z]+>\s*<[a-z]+[^>]*>On/);
    s.randomMap = false;
    expect(settingsHtml(s)).toMatch(/Echoes<\/[a-z]+>\s*<[a-z]+[^>]*>Off/);
  });
});
