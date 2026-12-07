/**
 * Team colours in a room (#410): with teams on, seat players in their team's
 * colour family (`game/teamColors.ts`). A row is a colour (row = seat =
 * faction), so dealing a colour moves a player's row. Nothing new goes on
 * the wire: guests see the rows where the host put them.
 */

import { dealColors } from '../../game/teamColors';
import { seatCount, seated, type LobbyState, type SeatRow } from './state';

/**
 * Move the seated rows the room offers into their team's family, in place.
 * `pinned(row)`: rows that stay where they are, like a colour a player
 * picked by hand. The Stronghold holder (a bot's row) moves with its bot.
 * Does nothing with teams off.
 */
export function recolorRows(s: LobbyState, pinned: (row: number) => boolean): void {
  if (!s.teams) return;
  const n = seatCount(s);
  const rows = s.rows;
  const seats = rows.flatMap((r, i) => (seated(r) && i < n ? [{ r, i }] : []));
  // a closed seat is never dealt; seats past the room's offer are left alone
  const allowed = rows.flatMap((r, i) => (i < n && r.k !== 'closed' ? [i] : []));
  const to = dealColors(
    seats.map(({ r, i }) => ({ team: r.team, color: i, pinned: pinned(i) })),
    allowed,
  );
  if (to.every((c, k) => c === seats[k].i)) return;
  const next: SeatRow[] = rows.slice();
  for (const { i } of seats) next[i] = { k: 'open', team: i };
  seats.forEach(({ r }, k) => (next[to[k]] = r));
  const held = seats.findIndex(({ i }) => i === s.holder);
  if (held >= 0) s.holder = to[held];
  s.rows = next;
}
