// The code only a match with Tactical's rules needs (#456): the sim's walls,
// slower pace and Convert (sim/playtestLoad.ts), and their buttons and
// drawing. All of it in one load, so a match never starts with part of it
// missing: the HUD and the view still import their own piece on first use,
// and get it at once. Its own chunk, to keep the main one in budget (#197);
// tacticalPart.ts loads it. These are re-exports, not bare imports: Rollup
// drops a bare import of a module with no side effects from the build
// (tests/build/tacticalChunk.test.ts).
import '../sim/playtestLoad';

export { applySpears } from './dev/spears';
export { fitScale } from '../game/scale';
export { WallButton } from '../ui/hud/wallButton';
export { AttuneStrip } from '../ui/hud/attune';
export { ConvertUi } from '../ui/hud/convert';
export { ConcedeCard } from '../ui/hud/concede';
export * as wallArt from '../game/view/wallArt';
