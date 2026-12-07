/**
 * Everything multiplayer, behind one dynamic import (#162): the app loads it
 * when someone opens a room (or plays with `?lag=`), so single player
 * downloads none of it.
 */
export { characterChoices, loadCharacter, loadName, playerCharacter, saveCharacter, saveName } from '../game/character';
export { broadcastTransport } from './transport/broadcast';
export { fetchTurn } from './transport/ice';
export { cleanName, GuestLobby, HostLobby, matchPeers, parseLobby, playerName, rosterChanges, seatOf } from './lobby';
export { NetMatch } from './match';
/** The `?lag=` match (#346): a chunk of its own, as only it needs the fake network. */
export const loadLocal = () => import('./match/local');
export { canResume, olderSave } from './match/save';
export { LOBBY_KINDS, MATCH_KINDS, Router } from './transport/transport';
export { webrtcTransport } from './transport/webrtc';
export { netLog, netNote, short } from './lockstep/netlog';
export { desyncCard, lobbyScreen, messageCard, multiplayerMenu } from '../ui/lobby';
export { buildBundle, nudgeWorld, recordTurns } from './lockstep/desync';
