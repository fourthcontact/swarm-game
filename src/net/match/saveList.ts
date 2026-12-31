// Which saved matches to keep (#191). Apart from save.ts, whose seat seals (SHA-256) only the
// multiplayer chunk needs: replay storage uses this from the main one (#197).
import type { MatchSave } from './save';

/** How many saved matches a browser keeps (#191): the oldest goes first. */
export const MAX_SAVED_MATCHES = 4;

/**
 * Adding `next` to the saves we have: the rooms to drop so at most
 * MAX_SAVED_MATCHES remain, oldest first. A room saved again replaces its
 * old save and drops nothing else for it.
 */
export function keepNewest(have: readonly Pick<MatchSave, 'room' | 'savedAt'>[], next: Pick<MatchSave, 'room' | 'savedAt'>, max = MAX_SAVED_MATCHES): { drop: string[] } {
  const others = have.filter((m) => m.room !== next.room).sort((a, b) => b.savedAt - a.savedAt);
  return { drop: others.slice(Math.max(0, max - 1)).map((m) => m.room) };
}
