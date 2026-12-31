import { isCurrentSnap } from '../../sim/snapshot';
import type { LobbyState } from '../lobby';
import { seal } from '../wire/seal';
import type { MatchResume } from '.';

/**
 * A multiplayer match saved when this player lost touch with everyone
 * (#191): the room to open again, our seat token to get our seat back by,
 * the room as we last saw it (every row's seal), and the match itself.
 * Kept in this browser only (IndexedDB, `recordStore.ts`).
 */
export interface MatchSave extends MatchResume {
  /** the room's id and secret: its link */
  room: string;
  secret: string;
  /** when it was saved (Date.now) */
  savedAt: number;
  /** our seat token in that room */
  token: string;
  lobby: LobbyState;
}

/**
 * A save we can pick up (#191): mid-match, and one of its seats was sealed
 * with our token, so the room run from it knows us. A save made where
 * storage failed (a token that never matched) can't be, nor one whose world
 * is in an older snapshot layout (#389: neutral moved from faction 6 to 12).
 */
/** A save from a build whose world layout this one can't restore (#389: neutral moved from faction 6 to 12). */
export const olderSave = (save: { snap?: Uint8Array }): boolean => !!save.snap && !isCurrentSnap(save.snap);

export function canResume(save: Pick<MatchSave, 'token' | 'lobby' | 'seat'> & { snap?: Uint8Array }, roomKey: string): boolean {
  if (olderSave(save)) return false;
  const s = seal(save.token, roomKey);
  const row = save.lobby.rows[save.seat];
  return save.lobby.phase === 'playing' && !!s && row?.k === 'human' && row.seal === s;
}
