/**
 * Multiplayer screens (#162, split in #340). Loaded with `net/mp`, so it stays
 * out of the main chunk: import it from there, or `import type` it.
 * `roomExit.ts` is the exception: the main chunk imports it by its own path.
 */

export { desyncCard, messageCard, multiplayerMenu, type SavedMatchItem } from './cards';
export { lobbyScreen, type LobbyHandlers, type LobbyView } from './screen';
