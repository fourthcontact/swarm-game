/**
 * Team colour families (#410). With teams on, each team plays in one family
 * of hues (cool against warm, say), so colour shows the side as well as the
 * player, without a separate team-colour mode. The lobby and the skirmish
 * screen deal colours this way; a player can still pick any free colour.
 *
 * Faction ids: 0 Cyan, 1 Magenta, 2 Lime, 3 Amber, 4 Violet, 5 Coral,
 * 6 Blue, 7 Yellow, 8 Emerald, 9 Pink, 10 Ice, 11 Crimson. Each family lists
 * the original six first, so a six-seat map still splits well; colours past
 * those seat Giant maps (#389).
 */

import { NEUTRAL } from '../sim/constants';

/** Families for each number of teams. The close pairs (Cyan/Ice, Magenta/Pink…) land on the same team. */
const FAMILIES: Readonly<Record<number, readonly (readonly number[])[]>> = {
  // cool against warm
  2: [
    [0, 4, 2, 6, 10, 8],
    [1, 5, 3, 9, 11, 7],
  ],
  // blues, reds, greens and yellows
  3: [
    [0, 4, 6, 10],
    [1, 5, 9, 11],
    [2, 3, 8, 7],
  ],
  4: [
    [0, 6, 10],
    [1, 4, 9],
    [2, 8, 7],
    [3, 5, 11],
  ],
  // the close pairs, one per team
  6: [
    [0, 10],
    [4, 6],
    [1, 9],
    [5, 11],
    [2, 8],
    [3, 7],
  ],
};

/** The families `k` teams draw from, or null when families don't apply (one team, or more than six). */
export function familiesFor(k: number): readonly (readonly number[])[] | null {
  if (k < 2 || k > 6) return null;
  return FAMILIES[k] ?? FAMILIES[k === 5 ? 6 : 4];
}

/** One seat to colour: its team, its colour now, and whether it must keep that colour. */
export interface ColorSeat {
  team: number;
  color: number;
  /** a colour the player picked by hand, or a seat this change shouldn't touch */
  pinned?: boolean;
}

/**
 * Which family each team gets: the matching that puts the most players in
 * their family's colours, pinned seats first, then as many seats as the
 * families have room for, then the fewest moves. Ties go to the first
 * matching tried, so the result is the same on every peer.
 */
function matchFamilies(seats: readonly ColorSeat[], teams: readonly number[], fams: readonly (readonly number[])[], allowed: ReadonlySet<number>): Map<number, readonly number[]> {
  const size = teams.map((t) => seats.filter((s) => s.team === t).length);
  let best: number[] = [], bestScore = -1;
  const pick: number[] = [];
  const used = new Array<boolean>(fams.length).fill(false);
  const walk = (k: number): void => {
    if (k === teams.length) {
      let score = 0;
      teams.forEach((t, ti) => {
        const fam = fams[pick[ti]];
        const room = fam.filter((c) => allowed.has(c)).length;
        score += Math.min(size[ti], room) * 1e3;
        for (const s of seats) if (s.team === t && fam.includes(s.color)) score += s.pinned ? 1e6 : 1;
      });
      if (score > bestScore) (bestScore = score), (best = pick.slice());
      return;
    }
    for (let f = 0; f < fams.length; f++) {
      if (used[f]) continue;
      used[f] = true;
      pick[k] = f;
      walk(k + 1);
      used[f] = false;
    }
  };
  walk(0);
  return new Map(teams.map((t, ti) => [t, fams[best[ti]]]));
}

/**
 * New colours for `seats`, in order: each unpinned seat moves into a free
 * colour of its team's family, unless it's in one already. `allowed` lists
 * the colours that may be used (the seats the room offers), in the order to
 * fall back on. Colours stay unique. With no families (free-for-all, one
 * team, more than six), every seat keeps its colour.
 */
export function dealColors(seats: readonly ColorSeat[], allowed: readonly number[]): number[] {
  const out = seats.map((s) => s.color);
  const teams = [...new Set(seats.map((s) => s.team))].sort((a, b) => a - b);
  const fams = familiesFor(teams.length);
  if (!fams) return out;
  const ok = new Set(allowed);
  const famOf = matchFamilies(seats, teams, fams, ok);
  const taken = new Set<number>();
  const done = seats.map(() => false);
  // Pinned seats stay, then seats already in their family.
  seats.forEach((s, k) => s.pinned && (taken.add(s.color), (done[k] = true)));
  seats.forEach((s, k) => {
    if (done[k] || taken.has(s.color) || !ok.has(s.color) || !famOf.get(s.team)!.includes(s.color)) return;
    taken.add(s.color);
    done[k] = true;
  });
  // Everyone else: a free family colour, else where they are, else any free colour.
  seats.forEach((s, k) => {
    if (done[k]) return;
    const free = (c: number) => ok.has(c) && !taken.has(c);
    const c = famOf.get(s.team)!.find(free) ?? (free(s.color) ? s.color : allowed.find(free));
    if (c === undefined) return;
    out[k] = c;
    taken.add(c);
  });
  return out;
}

/** Every player colour, 0..11, in the order to fall back on: any colour plays on any map in skirmish (#389). */
const SKIRMISH_COLORS: readonly number[] = Array.from({ length: NEUTRAL }, (_, i) => i);

/**
 * Skirmish (#410): with teams on, the bots `moving(i)` picks take colours from
 * their teams' families. You (team A) keep your colour, and so does every
 * other bot: a colour picked by hand stays.
 */
export function dealSkirmishColors(p: { teams: boolean; color: number; bots: { team: number; faction: number }[] }, moving: (bot: number) => boolean): void {
  if (!p.teams) return;
  const to = dealColors(
    [{ team: 0, color: p.color, pinned: true }, ...p.bots.map((b, i) => ({ team: b.team, color: b.faction, pinned: !moving(i) }))],
    SKIRMISH_COLORS,
  );
  p.bots.forEach((b, i) => (b.faction = to[i + 1]));
}
