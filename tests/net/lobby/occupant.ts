import { seatCount, type LobbyState } from '../../../src/net/lobby';

/** who sits in each seat the room offers (#389: six off a Giant map) */
export const occupant = (s: LobbyState) => s.rows.slice(0, seatCount(s)).map((r) => (r.k === 'human' ? r.peer : r.k));
