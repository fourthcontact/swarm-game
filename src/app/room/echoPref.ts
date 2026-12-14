/**
 * Echoes (#443): on in a new room unless this host turned them off; remembered
 * across rooms. Its own module, so it loads with the room chunk, not the main one.
 */
const ECHOES_KEY = 'swarm-room-echoes';
export function loadEchoes(): boolean {
  try {
    return localStorage.getItem(ECHOES_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function saveEchoes(on: boolean): void {
  try {
    if (on) localStorage.removeItem(ECHOES_KEY);
    else localStorage.setItem(ECHOES_KEY, 'off');
  } catch {
    /* no storage: the next room starts with them on */
  }
}
