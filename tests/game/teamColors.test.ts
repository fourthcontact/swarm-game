import { describe, expect, it } from 'vitest';
import { dealColors, dealSkirmishColors, familiesFor, type ColorSeat } from '../../src/game/teamColors';

const SIX = [0, 1, 2, 3, 4, 5];
const TWELVE = Array.from({ length: 12 }, (_, i) => i);
/** Each team's colours after a deal, as sets for easy comparison. */
const byTeam = (seats: readonly ColorSeat[], out: number[]) => {
  const m = new Map<number, number[]>();
  seats.forEach((s, k) => m.set(s.team, [...(m.get(s.team) ?? []), out[k]]));
  return m;
};

describe('team colour families (#410)', () => {
  it('splits the six seats cool against warm for two teams', () => {
    // everyone starts in the wrong half
    const seats: ColorSeat[] = [0, 1, 2, 3, 4, 5].map((c) => ({ team: c % 2 === 0 ? 1 : 0, color: c }));
    const out = dealColors(seats, SIX);
    expect(new Set(out).size).toBe(6);
    const fams = familiesFor(2)!;
    const teams = byTeam(seats, out);
    // whichever family each team got, every member sits in it
    for (const cs of teams.values()) expect(fams.some((f) => cs.every((c) => f.includes(c)))).toBe(true);
    expect(new Set(teams.get(0)).size + new Set(teams.get(1)).size).toBe(6);
  });

  it('keeps a pinned colour and gives its team that family', () => {
    // Magenta is pinned on team 0: team 0 plays warm, team 1 cool
    const seats: ColorSeat[] = [
      { team: 0, color: 1, pinned: true },
      { team: 0, color: 0 },
      { team: 1, color: 3 },
    ];
    const out = dealColors(seats, SIX);
    expect(out[0]).toBe(1);
    expect(familiesFor(2)![1]).toContain(out[1]);
    expect(familiesFor(2)![0]).toContain(out[2]);
  });

  it('moves nobody who is already in their family', () => {
    const seats: ColorSeat[] = [
      { team: 0, color: 0 },
      { team: 0, color: 4 },
      { team: 1, color: 1 },
      { team: 1, color: 0 + 5 },
    ];
    expect(dealColors(seats, SIX)).toEqual([0, 4, 1, 5]);
  });

  it('puts each close pair on one team, six teams of two on Giant', () => {
    const seats: ColorSeat[] = TWELVE.map((c) => ({ team: c % 6, color: c }));
    const out = dealColors(seats, TWELVE);
    expect(new Set(out).size).toBe(12);
    const pairs = familiesFor(6)!.map((f) => [...f].sort((a, b) => a - b).join());
    for (const cs of byTeam(seats, out).values()) expect(pairs).toContain([...cs].sort((a, b) => a - b).join());
  });

  it('leaves colours alone with no families: one team, or more than six', () => {
    const one: ColorSeat[] = [{ team: 0, color: 3 }, { team: 0, color: 1 }];
    expect(dealColors(one, SIX)).toEqual([3, 1]);
    const ffa: ColorSeat[] = TWELVE.map((c) => ({ team: c, color: c }));
    expect(dealColors(ffa, TWELVE)).toEqual(TWELVE);
  });

  it('falls back to a free colour when the family is full, and never repeats one', () => {
    // four on team 0 but only three cool colours among the six seats
    const seats: ColorSeat[] = [
      { team: 0, color: 1 },
      { team: 0, color: 3 },
      { team: 0, color: 5 },
      { team: 0, color: 0 },
      { team: 1, color: 2 },
    ];
    const out = dealColors(seats, SIX);
    expect(new Set(out).size).toBe(5);
    expect(out.every((c) => SIX.includes(c))).toBe(true);
  });

  it('skirmish: you keep your colour; only the bots asked for move', () => {
    const p = {
      teams: true,
      color: 1, // Magenta: your team plays warm
      bots: [
        { team: 0, faction: 0 },
        { team: 1, faction: 5 },
        { team: 1, faction: 2 },
      ],
    };
    dealSkirmishColors(p, (i) => i !== 2);
    expect(p.color).toBe(1);
    expect(familiesFor(2)![1]).toContain(p.bots[0].faction);
    expect(familiesFor(2)![0]).toContain(p.bots[1].faction);
    // the third bot's colour was picked by hand: it stays
    expect(p.bots[2].faction).toBe(2);
    // teams off: nothing moves
    const off = { teams: false, color: 0, bots: [{ team: 0, faction: 1 }] };
    dealSkirmishColors(off, () => true);
    expect(off.bots[0].faction).toBe(1);
  });
});
