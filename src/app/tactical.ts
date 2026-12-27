// The code only a match with Tactical's rules needs (#456): the sim's walls,
// slower pace and Convert (sim/playtestLoad.ts), and their buttons and
// drawing, which the HUD and the view import on first use. All of it in one
// load, so a match never starts with part of it missing. Its own chunk, to
// keep the main one in budget (#197); tacticalPart.ts loads it.
import '../sim/playtestLoad';
import '../game/view/wallArt';
import '../ui/hud/attune';
import '../ui/hud/concede';
import '../ui/hud/convert';
import '../ui/hud/wallButton';
