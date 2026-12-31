import { WHITE, mixRgb, type RGB } from '../content/factions';
import { MATCH_RGB } from './palette';
import { bastionRange, keyRates, keyScores, DAMAGE_VS, EVENTS, KEYS, Kind, NEUTRAL, NestType, POWER, TERRAIN, UNIT_FEEDING, UNIT_RETREAT, UNIT_STATS, UPGRADE_COST, VARIANTS } from '../sim/index';
import { sizeOf } from '../sim/rules';
import { HEART, heartSlot, standingNests } from '../sim/modes/heart';
import { SIEGE } from '../sim/modes/siege';
import { WILD_HEART, type Drop, type Nest, type World } from '../sim/world';
import type { Renderer } from './renderer';
import { domThrob } from './throb';
import { upX, upY, uprightFor } from './upright';
import type { TraitId } from '../campaign/warlords';
import { BLOOM_GLOW, BLOOM_RGB, bloomBreath, drawBloomNests, drawHeartBody, type BloomView } from './bloom';
import { drawCover } from './cover';
import { DRAW, dotScale, unitShape } from './drawSize';
import { drawSpearSiege } from './spearSiege';
import { CounterHits, drawHitMarks, flinch, STRONG, WEAK, type Flinch } from './counterHits';

export interface SceneOpts {
  alpha: number;
  time: number;
  frame: number;
  /** slot mask of selected units, or null */
  selected: Uint8Array | null;
  selectedNests: ReadonlySet<number>;
  /** an order now would leave the selected nests' rally points alone (#456): their lines stay dim */
  dotsLead?: boolean;
  hoverNest: number;
  human: number;
  /** a campaign warlord in this battle (#66, #100): its units wear its trait's look */
  warlord?: { faction: number; trait: TraitId } | null;
  /** the Bloom's nests, client-side (#94): how overgrown each is, and when a wave last swelled out */
  bloom?: BloomView | null;
  /** factions on your team (1), in a team match; null otherwise (#74) */
  allies?: Uint8Array | null;
  /** the camera's quarter turn (#98), so symbols on the map stay upright (#404) */
  turn: number;
}

/** Nest outline echoes its unit: Hive hex, Forge block, Spire needle, Den arrowhead, Bastion octagon. */
const NEST_SHAPE = [1, 2, 4, 3, 5];
const NEST_SPIN = [0.22, 0.1, -0.28, 0.7, 0.12];
const UNOWNED: RGB = [70, 76, 96];
/** wild event units: the Bloom's colour (#94), wherever they come from */
export const FERAL: RGB = BLOOM_RGB;
/** Key nests (#87): gold, until someone holds one */
export const KEY_RGB: RGB = [242, 196, 92];
export const DROP_RGB: RGB = [255, 226, 140];
/**
 * Echoes' drop-spot sockets (#443): a pale violet of their own, so they never
 * read as drops (gold). Only Hold the line's boons use violet, and that mode has no Echoes.
 */
export const SOCKET_RGB: RGB = [200, 184, 255];

/**
 * Drawing that loads with a lazy part (#197): Echoes (#443) come only in room
 * matches, so the room chunk sets their drawer and the main chunk stays small.
 */
export const sceneHooks: {
  echoes: ((r: Renderer, w: World, o: SceneOpts) => void) | null;
  /** Echoes' feedback (game/view/echoFeedback.ts) */
  echoFeedback: typeof import('../game/view/echoFeedback').echoFeedback | null;
  /** the smaller scale (game/scale, #456): called each frame before the nests are drawn */
  small: ((r: Renderer, w: World, o: SceneOpts) => void) | null;
} = { echoes: null, echoFeedback: null, small: null };
const SELECT_MIX = 0.5;
/** A key nest's diamond, top, right, bottom, left, in units of its half-width (#232). */
const DIA_X = [0, 1, 0, -1], DIA_Y = [-1.3, 0, 1.3, 0];
/** its corners in world units, reused every frame */
const DIAMOND: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];

/** The screen's axes in world space for this frame's turn (#404): "above" a nest means up the screen. */
const up = uprightFor(0);

export function drawWorld(r: Renderer, w: World, o: SceneOpts): void {
  uprightFor(o.turn, up);
  r.useTerrain(w.terrain);
  drawCrystals(r, w, o);
  sceneHooks.small?.(r, w, o);
  drawNests(r, w, o);
  if (o.bloom) drawBloomNests(r, w, o.bloom, o.time);
  drawBeams(r, w, o);
  drawCover(r, w, o.time);
  drawSpearSiege(r, w, o.alpha, o.frame);
  r.setGooColors(BLOOM_RGB, BLOOM_GLOW);
  drawUnits(r, w, o);
  drawBurns(r, w, o);
  drawBarrages(r, w, o);
  drawEvents(r, w, o);
  if (w.echoes) sceneHooks.echoes?.(r, w, o);
}

const CRYSTAL_RGB: RGB = [170, 225, 255];

/** Energy crystals: a spinning shard cluster that takes the holder's color. */
function drawCrystals(r: Renderer, w: World, o: SceneOpts): void {
  for (let k = 0; k < w.crystals.length; k++) {
    const c = w.crystals[k];
    const held = c.holder >= 0;
    const col = held ? mixRgb(MATCH_RGB[c.holder], WHITE, 0.25) : CRYSTAL_RGB;
    const pulse = 0.5 + 0.5 * Math.sin(o.time * 3 + k);
    // beside small nests a zone at full strength would look like the bigger prize
    const dim = DRAW.nest < 1 ? 0.5 : 1;
    // Zone ring: dim when free, the holder's color while charging.
    r.shape(false, c.x, c.y, c.r, 0, 1, 0, 0.025, col, Math.round(dim * (held ? 110 + 70 * pulse : 55)));
    r.shape(false, c.x, c.y, c.r, 7, 1, 0, 0, col, held ? 22 : 10);
    // Core: a slow hex with shards orbiting it, more of them the more it pays (#114).
    r.shape(false, c.x, c.y, 9 * DRAW.crystal, 1, 0, o.time * 0.6 + k, 0.6, col, 230);
    const shards = c.value > 1 ? 4 : c.value < 1 ? 2 : 3;
    for (let s = 0; s < shards; s++) {
      const a = o.time * (held ? 1.6 : 0.5) + (s * Math.PI * 2) / shards + k;
      const d = (14 + 2 * Math.sin(o.time * 2 + s)) * DRAW.crystal;
      r.unit(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, 4.2 * DRAW.crystal, col[0], col[1], col[2], 235, 2, a + Math.PI / 2);
    }
  }
}

function nestColor(owner: number): RGB {
  return owner < 0 ? UNOWNED : MATCH_RGB[owner];
}

/** this frame's keyRates, for drawNests */
let rates = new Int32Array(0);

function drawNests(r: Renderer, w: World, o: SceneOpts): void {
  const pulseT = Math.sin(o.time * 5) * 0.5 + 0.5;
  // Who scores on key nests can't change within a frame: work it out once (#260).
  // Copied, as keyRates hands back a shared scratch array.
  const src = keyRates(w);
  if (rates.length !== src.length) rates = new Int32Array(src.length);
  rates.set(src);
  for (const n of w.nests) {
    const c = nestColor(n.owner);
    const own = n.owner === o.human;
    const selected = o.selectedNests.has(n.id);
    const hover = o.hoverNest === n.id;

    let progress: number;
    let ringC: RGB;
    if (n.owner >= 0) {
      progress = n.control;
      ringC = c;
    } else {
      progress = n.control;
      ringC = n.controller >= 0 ? MATCH_RGB[n.controller] : UNOWNED;
    }
    let ringA = n.contested ? Math.round(120 + 135 * pulseT) : 235;
    if (n.owner === NEUTRAL && !n.contested) ringA = 110;

    // Levels read at any zoom: a bigger, brighter body, harder spawn pulses,
    // and one extra orbit ring per level.
    const lv = n.level - 1;
    const R = n.r * (1 + 0.1 * lv) * DRAW.nest;
    const spawnPulse = Math.max(0, 1 - (w.tick - n.lastSpawn) / 8) * (0.6 + 0.3 * lv);
    const bodyA = n.owner < 0 ? 170 : n.owner === NEUTRAL ? 200 : 255;
    r.shape(false, n.x, n.y, R, NEST_SHAPE[n.type], progress, o.time * NEST_SPIN[n.type], spawnPulse + 0.12 * lv, c, bodyA, ringC, ringA);
    for (let l = 1; l <= lv; l++) {
      const tierA = n.owner < 0 ? 90 : 170;
      r.shape(false, n.x, n.y, R * (1.12 + 0.13 * l), 0, 1, 0, 0.035 + 0.01 * l, c, tierA);
      // A bead orbiting each tier ring, so upgraded nests visibly turn.
      const a = o.time * (0.8 + 0.4 * l) * (l % 2 ? 1 : -1) + n.id;
      const rr = R * (1.12 + 0.13 * l);
      r.unit(n.x + Math.cos(a) * rr, n.y + Math.sin(a) * rr, 4, c[0], c[1], c[2], 255);
    }

    // Nests of a dominating team throb, faster as the clock runs down; in Domination only its scoring key nests (#260).
    const key = w.keys.includes(n.id);
    const k = domThrob(w, n.id, key, rates);
    if (k >= 0) {
      const beat = 0.5 + 0.5 * Math.sin(o.time * (4 + 10 * k));
      r.shape(true, n.x, n.y, R * (1.6 + 0.25 * beat), 0, 1, 0, 0.05, c, Math.round(90 + 140 * beat));
      r.shape(false, n.x, n.y, R * 1.9, 7, 1, 0, 0, c, Math.round(18 + 30 * beat));
    }

    // A key nest (#232): a gold diamond above it, so it reads as the goal by shape, not just its ring.
    if (key) {
      // Above the outermost ring (key nests reach R×2 with their seal arc).
      // Offsets are up the screen, not the map, so it sits above the nest on a turned view (#404).
      const s = R * 0.6, oy = -R * 2.2 - s * 1.3;
      const dia = DIAMOND;
      for (let k = 0; k < 4; k++) {
        dia[k][0] = upX(up, n.x, DIA_X[k] * s, oy + DIA_Y[k] * s);
        dia[k][1] = upY(up, n.y, DIA_X[k] * s, oy + DIA_Y[k] * s);
      }
      // #254: once held, its edge takes the holder's color, so the battlefield shows who holds what;
      // it beats while that side scores on it, and holds still while it doesn't (still taking, contested,
      // or another side holds more, #260).
      const held = n.owner >= 0 && n.owner !== NEUTRAL;
      const scoring = held && keyScores(w, n.id, rates);
      const edge = held ? c : KEY_RGB;
      const pulse = scoring ? 0.5 + 0.5 * Math.sin(o.time * 5) : held ? 0.3 : 0.5 + 0.5 * Math.sin(o.time * 2.4);
      const width = scoring ? 2.6 + 1.6 * pulse : 2.6;
      for (let k = 0; k < 4; k++) {
        const [x0, y0] = dia[k], [x1, y1] = dia[(k + 1) % 4];
        r.beam(x0, y0, x1, y1, 20, 16, 8, 200, width + 2.4);
        r.beam(x0, y0, x1, y1, edge[0], edge[1], edge[2], Math.round((scoring ? 150 : 200) + (scoring ? 105 : 55) * pulse), width);
      }
      // its holder's color at the heart of it, once it's held
      if (held) r.unit(upX(up, n.x, 0, oy), upY(up, n.y, 0, oy), s * 0.9, c[0], c[1], c[2], 255);
    }

    // An ally's nest (#74): a chevron above it, so it reads as friendly by shape, not just colour.
    if (o.allies && n.owner >= 0 && o.allies[n.owner]) allyChevron(r, w, n, c);

    // Capitals wear a second, slowly counter-rotating ring.
    if (n.capital && n.owner >= 0 && n.owner !== NEUTRAL) {
      r.shape(false, n.x, n.y, n.r * 1.2 * DRAW.nest, 0, 0.92, 0, 0.035, c, 120);
    }
    // Key nests (#87): a pulsing gold ring (the holder's color once taken), faint while still sealed.
    if (key) {
      const sealed = w.keySealUntil > w.tick;
      const kc = n.owner >= 0 && n.owner !== NEUTRAL ? c : KEY_RGB;
      const pulse = 0.5 + 0.5 * Math.sin(o.time * 2.4);
      r.shape(false, n.x, n.y, R * 1.7, 0, 1, 0, 0.07, kc, Math.round((sealed ? 70 : 140) + 80 * pulse));
      // While sealed, an outer arc runs down to the moment it opens.
      if (sealed) r.shape(false, n.x, n.y, R * 2, 0, (w.keySealUntil - w.tick) / KEYS.seal, 0, 0.03, KEY_RGB, 110);
    }
    // A warlord's capital wears a crown (#66); a stronghold's citadel a bigger one,
    // and a slow ring of battlements while it stands (#100).
    const citadel = n.id === w.citadel;
    const lordCap = !!o.warlord && n.capital && n.owner === o.warlord.faction;
    if (citadel || lordCap) {
      const lc = MATCH_RGB[o.warlord?.faction ?? n.owner] ?? c;
      if (lordCap && o.warlord!.trait === 'broodmother') {
        const beat = Math.pow(0.5 + 0.5 * Math.sin(o.time * 2.2), 2);
        r.shape(true, n.x, n.y, R * (1.35 + 0.12 * beat), 0, 1, 0, 0.06, lc, Math.round(60 + 100 * beat));
      }
      if (citadel && n.owner !== o.human) r.shape(false, n.x, n.y, R * 1.55, 0, 0.9, o.time * 0.15, 0.05, lc, 150);
      const ch = -R * (citadel ? 1.9 : 1.6);
      crownAt(r, upX(up, n.x, 0, ch), upY(up, n.y, 0, ch), citadel ? 1.6 : 1.1, lc);
    }

    // Level pips under the nest: a row across the screen, below it (#404).
    const pipY = R * (1.25 + 0.13 * lv) + 6 * DRAW.nest;
    for (let l = 0; l < n.level; l++) {
      const px = (l - (n.level - 1) / 2) * 8 * DRAW.dot;
      r.unit(upX(up, n.x, px, pipY), upY(up, n.y, px, pipY), 4 * DRAW.dot, c[0], c[1], c[2], n.owner < 0 ? 140 : 255);
    }

    // Feeding meter: solid for dots delivered, faint for dots on the way.
    if (n.feedProgress > 0 || n.feedIncoming > 0) {
      const cost = UPGRADE_COST[n.level] || 1;
      const mr = R * (1.12 + 0.13 * (lv + 1));
      r.shape(true, n.x, n.y, mr, 0, 1, 0, 0.04, WHITE, 45);
      r.shape(true, n.x, n.y, mr, 0, Math.min(1, (n.feedProgress + n.feedIncoming) / cost), 0, 0.08, WHITE, 70);
      r.shape(true, n.x, n.y, mr, 0, n.feedProgress / cost, 0, 0.08, WHITE, 235);
    }

    if (n.type === NestType.Bastion && n.owner >= 0) {
      const range = bastionRange(w, n);
      const a = selected || hover ? 90 : n.owner === NEUTRAL ? 28 : 18;
      r.shape(false, n.x, n.y, range, 0, 1, 0, 1.2 / range, c, a);
    }

    if (own && (n.rallyX !== n.x || n.rallyY !== n.y)) {
      const lit = selected && !o.dotsLead;
      const a = lit ? 150 : 45;
      r.beam(n.x, n.y, n.rallyX, n.rallyY, c[0], c[1], c[2], a);
      r.shape(true, n.rallyX, n.rallyY, 6 * DRAW.nest, 0, 1, o.time, 0.25, c, lit ? 200 : 70);
    }

    // Lockdown: a white ring that drains as the lock runs out.
    if (n.lockedUntil > w.tick) {
      const left = Math.min(1, (n.lockedUntil - w.tick) / POWER.lockdownTicks);
      r.shape(true, n.x, n.y, n.r * 1.3, 0, left, -o.time * 2, 0.07, WHITE, 230);
      r.shape(true, n.x, n.y, n.r * 0.9, 4, 0, o.time * 3, 0.5, WHITE, 120);
    }

    // (a small building's own circle is the capture edge: the ring sits just outside it)
    const mark = n.r * (DRAW.nest < 1 ? 1.15 : 1.5);
    if (selected) {
      r.shape(true, n.x, n.y, mark, 0, 1, 0, 0.04, WHITE, Math.round(140 + 80 * pulseT));
    } else if (hover) {
      r.shape(true, n.x, n.y, mark, 0, 1, 0, 0.03, WHITE, 70);
    }
  }
}

function hash01(k: number, frame: number): number {
  let h = Math.imul(k ^ (frame * 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Beam width (px) by attacker kind: Lancers fire heavy beams. */
const BEAM_WIDTH = [1.6, 2.2, 2.8, 1.2];

function drawBeams(r: Renderer, w: World, o: SceneOpts): void {
  const a = o.alpha;
  const flick = o.frame >> 1;
  for (let k = 0; k < w.beamCount; k++) {
    const s = w.beams[k * 2];
    const t = w.beams[k * 2 + 1];
    let x1: number, y1: number, owner: number, width: number;
    if (s < 0) {
      const n = w.nests[-s - 1];
      x1 = n.x;
      y1 = n.y;
      owner = n.owner;
      width = 2.4;
    } else {
      x1 = w.px[s] + (w.x[s] - w.px[s]) * a;
      y1 = w.py[s] + (w.y[s] - w.py[s]) * a;
      owner = w.owner[s];
      width = BEAM_WIDTH[w.kind[s]];
    }
    const x2 = w.px[t] + (w.x[t] - w.px[t]) * a;
    const y2 = w.py[t] + (w.y[t] - w.py[t]) * a;
    let c = MATCH_RGB[owner] ?? UNOWNED;
    const lancer = s >= 0 && w.kind[s] === Kind.Lancer;
    let alpha = s < 0 || lancer ? 200 + Math.round(55 * hash01(k, flick)) : Math.round(50 + 170 * hash01(k, flick));
    // Counters read in the fight: strong hits are thick and hot, weak ones thin and dim.
    if (s >= 0) {
      const eff = DAMAGE_VS[w.kind[s]][w.kind[t]];
      if (eff >= STRONG) {
        width *= 1.6;
        c = mixRgb(c, WHITE, 0.35);
        alpha = Math.max(alpha, 190);
      } else if (eff <= WEAK) {
        width *= 0.6;
        alpha = Math.round(alpha * 0.4);
      }
    }
    r.beam(x1, y1, x2, y2, c[0], c[1], c[2], alpha, width);
  }
}

/** who counters whom this frame (#470), and a countered unit's flinch */
const hits = new CounterHits();
const fl: Flinch = { dx: 0, dy: 0, c: WHITE };

function drawUnits(r: Renderer, w: World, o: SceneOpts): void {
  const a = o.alpha;
  hits.scan(w, o.time);
  const sel = o.selected;
  const surgeGlow = 0.5 + 0.5 * Math.sin(o.time * 18);
  const lit: RGB[] = MATCH_RGB.map((c) => mixRgb(c, WHITE, SELECT_MIX));
  // The warlord's units (#100): a pale halo on all of them, and their trait's look.
  const lord = o.warlord?.faction ?? -1;
  const trait = o.warlord?.trait;
  const halo = lord >= 0 ? mixRgb(MATCH_RGB[lord], WHITE, 0.55) : WHITE;
  const swarmBeat = 1 + 0.18 * Math.sin(o.time * 6);
  // The Bloom's wild units breathe together, with the heart while it lives (#94).
  const breath = bloomBreath(w, o.time);
  const wildC = mixRgb(BLOOM_RGB, BLOOM_GLOW, 0.3 * breath);
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    let x = w.px[i] + (w.x[i] - w.px[i]) * a;
    let y = w.py[i] + (w.y[i] - w.py[i]) * a;
    const owner = w.owner[i];
    const kind = w.kind[i];
    const wild = w.wild[i];
    // The Bloom's heart: its own body (#94), not a recoloured Colossus.
    if (wild === WILD_HEART) {
      drawHeartBody(r, w, x, y, HEART.size, o.time);
      continue;
    }
    let c = sel && sel[i] ? lit[owner] : wild ? wildC : MATCH_RGB[owner];
    let size = UNIT_STATS[kind].size * dotScale(kind);
    if (wild && kind !== Kind.Colossus) size *= 1 + 0.06 * breath;
    let alpha = owner === NEUTRAL ? 200 : 255;
    const surged = w.surge[i] > w.tick;
    // Mend's Surge heals instead of speeding up (#54): a green glow, and no speed trail.
    const mend = surged && !!w.factions[owner]?.mods.mend;
    /** the trail's color: the unit's own, without the glow's flicker */
    const trailC = c;
    if (surged) {
      c = mixRgb(c, mend ? MEND_RGB : WHITE, 0.25 * surgeGlow);
      size *= 1.15;
    }
    // Rift heat (#58): an ember glow that builds the longer they stand in it.
    if (w.heat[i]) {
      const f = w.heat[i] / TERRAIN.rift.heatTicks;
      c = mixRgb(c, EMBER_RGB, 0.6 * f);
      size *= 1 + 0.08 * f;
    }
    if (w.state[i] === UNIT_FEEDING) alpha = 190;
    // Skirmish: falling back, faded.
    else if (w.state[i] === UNIT_RETREAT) alpha = 150;
    // Echo's ghosts: see-through.
    if (w.ghost[i]) alpha = 90;
    // The trail is as faint as the unit it follows: a ghost's stays a ghost's.
    if (surged && !mend) surgeStreak(r, w, i, x, y, size, trailC, alpha);
    // Veterans from level-3 nests: a touch bigger and brighter.
    if (w.vet[i]) {
      size *= 1.15;
      c = mixRgb(c, WHITE, 0.18);
    }

    // Heading: face the target while fighting, else the direction of travel.
    let angle = 0;
    if (kind === Kind.Colossus) angle = o.time * 0.4 + i;
    else if (kind === Kind.Lancer || kind === Kind.Swift) {
      const t = w.tgt[i];
      if (w.dirX[i] || w.dirY[i]) angle = Math.atan2(w.dirY[i], w.dirX[i]); // it turns slowly (#456)
      else if (w.engaged[i] && t >= 0) angle = Math.atan2(w.y[t] - w.y[i], w.x[t] - w.x[i]);
      else angle = Math.atan2(w.vy[i], w.vx[i]);
    }
    // Swifts leave a faint streak behind them (a Raider-king's, long and bright).
    const lords = owner === lord;
    if (kind === Kind.Swift) {
      const sp2 = w.vx[i] * w.vx[i] + w.vy[i] * w.vy[i];
      const king = lords && trait === 'raider-king';
      if (sp2 > 400) r.beam(x - w.vx[i] * (king ? 0.4 : 0.16), y - w.vy[i] * (king ? 0.4 : 0.16), x, y, c[0], c[1], c[2], king ? 150 : 70, king ? 2.2 : 1.4);
    }
    // Bloom dots are lumpy blobs that churn, and leave a faint smear of spores as they move.
    const blob = wild !== 0 && kind === Kind.Dot;
    if (blob) {
      angle = o.time * 0.9 + i * 1.7;
      const sp2 = w.vx[i] * w.vx[i] + w.vy[i] * w.vy[i];
      if (sp2 > 100) r.beam(x - w.vx[i] * 0.14, y - w.vy[i] * 0.14, x, y, BLOOM_GLOW[0], BLOOM_GLOW[1], BLOOM_GLOW[2], 45, 1.3);
    }
    // Every Bloom unit but the Colossus adds its share of the swarm's liquid body (#94),
    // sized by how far apart its kind keeps, so Shields, Spears and Raiders merge too.
    if (wild !== 0 && kind !== Kind.Colossus) r.gooBlob(x, y, UNIT_STATS[kind].sep * 2.05);
    const shape = (blob ? 5 : unitShape(kind)) + (w.dirX[i] || w.dirY[i] ? 0.25 : 0) + (w.fortify[i] > w.tick ? 10 : 0);
    // Counter hits (#470): a countered unit flinches, flashes and sheds chips; a resisted hit glances off.
    if (flinch(hits, w, i, x, y, size, c, o.time, fl)) {
      x += fl.dx;
      y += fl.dy;
      c = fl.c;
    }
    if (lords) {
      if (trait === 'swarmlord' && kind === Kind.Dot) size *= swarmBeat;
      r.unit(x, y, size * 1.7, halo[0], halo[1], halo[2], 70, shape, angle);
      if (trait === 'ironhide' && kind === Kind.Tank) r.shape(false, x, y, size * 1.15, 5, 1, angle, 0.2, mixRgb(c, WHITE, 0.35), 170);
      if (trait === 'longspine' && kind === Kind.Lancer) {
        const sx = Math.cos(angle), sy = Math.sin(angle);
        r.beam(x, y, x + sx * size * 2.6, y + sy * size * 2.6, c[0], c[1], c[2], 200, 1.3);
      }
      if (trait === 'stormcaller' && (i * 7 + o.frame) % 41 === 0) {
        const k = (i * 13 + o.frame) % 8;
        r.unit(x + Math.cos(k) * size * 1.6, y + Math.sin(k) * size * 1.6, 2.2, 220, 235, 255, 240);
      }
    }
    r.unit(x, y, size, c[0], c[1], c[2], alpha, shape, angle);
    drawHitMarks(r, hits, w, i, x, y, size, c, alpha, shape, angle, o.time);
  }
}

/**
 * Surge's speed trail (#54): a glowing streak behind a surging unit, stretched
 * back along its velocity, longer and brighter the faster it goes. A unit
 * standing still to fight shows none. One instance in its own pass, so it costs
 * next to nothing even with hundreds surging.
 */
function surgeStreak(r: Renderer, w: World, i: number, x: number, y: number, size: number, c: RGB, alpha: number): void {
  const vx = w.vx[i], vy = w.vy[i];
  const sp2 = vx * vx + vy * vy;
  if (sp2 < STREAK_MIN_SP2) return;
  const sp = Math.sqrt(sp2);
  // Streak fades in with speed; its length is how far it goes in STREAK_SECS, capped.
  const f = Math.min(1, (sp - STREAK_MIN_SP) / (STREAK_FULL_SP - STREAK_MIN_SP));
  const len = Math.min(sp * STREAK_SECS, STREAK_MAX_LEN) + size * 0.5;
  const k = -len / sp;
  r.streak(x, y, vx * k, vy * k, size * 0.62, c[0], c[1], c[2], Math.round(alpha * f));
}
const STREAK_MIN_SP = 10;
const STREAK_MIN_SP2 = STREAK_MIN_SP * STREAK_MIN_SP;
/** speed (px/s) at which the trail is at full strength */
const STREAK_FULL_SP = 50;
const STREAK_SECS = 0.28;
const STREAK_MAX_LEN = 40;

/**
 * An ally's nest (#74): a chevron above it, so it reads as friendly by shape,
 * not just colour. Above the outermost ring (domination reaches R×1.85), and
 * above a key nest's diamond; up the screen on a turned map (#404). `grow`
 * scales it about its tip's row and `a` fades it: an order onto an ally's nest
 * flashes a bigger one that settles onto this (#410).
 */
export function allyChevron(r: Renderer, w: World, n: Nest, c: RGB, grow = 1, a = 1): void {
  const R = n.r * (1 + 0.1 * (n.level - 1));
  const h = w.keys.includes(n.id) ? R * 4.9 : R * 2.35, s = R * 0.48 * grow;
  const tx = upX(up, n.x, 0, -h), ty = upY(up, n.y, 0, -h);
  const lx = upX(up, n.x, -s, s * 0.6 - h), ly = upY(up, n.y, -s, s * 0.6 - h);
  const rx = upX(up, n.x, s, s * 0.6 - h), ry = upY(up, n.y, s, s * 0.6 - h);
  r.beam(lx, ly, tx, ty, 255, 255, 255, Math.round(230 * a), 3.4 * grow);
  r.beam(tx, ty, rx, ry, 255, 255, 255, Math.round(230 * a), 3.4 * grow);
  r.beam(lx, ly, tx, ty, c[0], c[1], c[2], Math.round(255 * a), 1.6 * grow);
  r.beam(tx, ty, rx, ry, c[0], c[1], c[2], Math.round(255 * a), 1.6 * grow);
}

/** A crown above a warlord's capital: three points over a band, laid out on the screen's axes (#404). */
function crownAt(r: Renderer, x: number, y: number, s: number, c: RGB): void {
  r.beam(upX(up, x, -8 * s, 3 * s), upY(up, y, -8 * s, 3 * s), upX(up, x, 8 * s, 3 * s), upY(up, y, 8 * s, 3 * s), c[0], c[1], c[2], 240, 3 * s);
  r.shape(true, upX(up, x, -6 * s, 0), upY(up, y, -6 * s, 0), 4.5 * s, 3, 0, 0, 0.6, c, 240);
  r.shape(true, upX(up, x, 0, -1.5 * s), upY(up, y, 0, -1.5 * s), 6 * s, 3, 0, 0, 0.6, c, 240);
  r.shape(true, upX(up, x, 6 * s, 0), upY(up, y, 6 * s, 0), 4.5 * s, 3, 0, 0, 0.6, c, 240);
}

/** Supply drops (falling beacon, then a capture ring) and Colossus health rings. */
function drawEvents(r: Renderer, w: World, o: SceneOpts): void {
  const ev = w.events;
  if (!ev) return;
  for (const d of ev.drops) drawDrop(r, w, o, d, EVENTS.dropTelegraph, DROP_RGB);
  // Co-op Hold the line (#228): boons dropped outside the walls, in violet.
  if (w.siege) for (const d of w.siege.drops) drawDrop(r, w, o, d, SIEGE.dropTelegraph, BOON_RGB);
  drawHeart(r, w, o);
  // Holding the line (#67): the Bloom's nests in the field, each feeding the waves
  // (overgrown instead, when the view tracks their growth: #94).
  if (w.siege && !o.bloom) {
    const beat = 0.5 + 0.5 * Math.sin(o.time * 2.4);
    for (const id of w.siege.bloomNests) {
      const n = w.nests[id];
      if (n.owner !== NEUTRAL) continue;
      r.shape(false, n.x, n.y, n.r * 1.7, 0, 1, o.time * 0.3, 0.05, HEART_RGB, Math.round(110 + 80 * beat));
    }
  }
  for (const c of ev.colossi) {
    const s = w.uidToSlot.get(c.uid);
    if (s === undefined) continue;
    const x = w.px[s] + (w.x[s] - w.px[s]) * o.alpha, y = w.py[s] + (w.y[s] - w.py[s]) * o.alpha;
    r.shape(true, x, y, 30, 0, w.hp[s] / c.maxHp, 0, 0.06, FERAL, 220);
    r.shape(true, x, y, 30, 0, 1, 0, 0.03, FERAL, 50);
  }
}

/** co-op boon drops (#228) */
export const BOON_RGB: RGB = [196, 150, 255];

/** A drop: a falling beacon while `telegraph` runs, then its capture ring. */
function drawDrop(r: Renderer, w: World, o: SceneOpts, d: Drop, telegraph: number, c: RGB): void {
  const k = sizeOf(w, 'drop'), R = EVENTS.dropRadius * k;
  const left = (d.lands - w.tick - o.alpha) / telegraph;
  if (left > 0) {
    // Incoming: a ring closing in, and a column of light.
    r.shape(true, d.x, d.y, R * (1 + left * 2.5), 0, 1, o.time, 0.03, c, Math.round(90 + 120 * (1 - left)));
    r.shape(false, d.x, d.y, R, 7, 1, 0, 0, c, Math.round(30 * (1 - left)));
    // The column falls from the top of the screen, whatever the turn (#404).
    const top = -260 * left - 20;
    r.beam(upX(up, d.x, 0, top), upY(up, d.y, 0, top), d.x, d.y, c[0], c[1], c[2], Math.round(160 * (1 - left)), 3);
    return;
  }
  const pulse = 0.5 + 0.5 * Math.sin(o.time * 4);
  const hc = d.holder >= 0 ? MATCH_RGB[d.holder] : c;
  r.shape(false, d.x, d.y, 11 * k, 2, 0, o.time * 1.5, 0.5, c, 240);
  r.shape(false, d.x, d.y, R, 7, 1, 0, 0, c, Math.round(14 + 14 * pulse));
  r.shape(true, d.x, d.y, R, 0, 1, 0, 0.02, c, Math.round(70 + 60 * pulse));
  if (d.progress > 0) r.shape(true, d.x, d.y, R + 6 * k, 0, d.progress, 0, 0.07, hc, 235);
}

/** The Bloom's heart rings and lobs: its body colour (#94). */
const HEART_RGB: RGB = BLOOM_RGB;

/**
 * The heart's rings: health, a ward band (one notch per standing Bloom nest,
 * each of which also wears a ring), and the pulse: a glow that swells through
 * the wind-up toward the ring it will hit.
 */
function drawHeart(r: Renderer, w: World, o: SceneOpts): void {
  const h = w.heart;
  if (!h || h.slain) return;
  const s = heartSlot(w);
  if (s < 0) return;
  const R = HEART.size + 16;
  r.shape(true, h.x, h.y, R, 0, w.hp[s] / h.maxHp, 0, 0.07, HEART_RGB, 230);
  r.shape(true, h.x, h.y, R, 0, 1, 0, 0.035, HEART_RGB, 50);
  const ward = standingNests(w);
  for (let k = 0; k < ward; k++) {
    r.shape(true, h.x, h.y, R + 9 + k * 6, 0, 1, o.time * 0.3 + k, 0.02, FERAL, 120);
  }
  if (!o.bloom) for (const id of h.nests) {
    const n = w.nests[id];
    if (n.owner !== NEUTRAL) continue;
    const pulse = 0.5 + 0.5 * Math.sin(o.time * 2 + id);
    r.shape(true, n.x, n.y, n.r + 10, 0, 1, o.time * 0.4, 0.04, FERAL, Math.round(90 + 80 * pulse));
  }
  if (h.pulseAt >= 0) {
    const k = 1 - Math.max(0, (h.pulseAt - w.tick - o.alpha) / HEART.pulseWindup);
    const pr = HEART.pulseR + HEART.pulseRPerPhase * h.phase;
    r.shape(true, h.x, h.y, pr, 7, 1, 0, 0, HEART_RGB, Math.round(70 * k));
    r.shape(true, h.x, h.y, pr, 0, 1, 0, 0.02, HEART_RGB, Math.round(120 + 120 * k));
    r.shape(true, h.x, h.y, pr * k, 0, 1, 0, 0.05, WHITE, Math.round(160 * k));
  }
}

const SHADOW: RGB = [0, 0, 0];
const MEND_RGB: RGB = [120, 255, 150];
const EMBER_RGB: RGB = [255, 110, 40];
const EMBER: RGB = [255, 120, 40];

/** Scorch (#60): smouldering ground left by a Barrage, flickering and fading as it burns out. */
function drawBurns(r: Renderer, w: World, o: SceneOpts): void {
  for (const b of w.burns) {
    const left = Math.max(0, (b.until - w.tick - o.alpha) / VARIANTS.scorch.ticks);
    const flick = 0.85 + 0.15 * Math.sin(o.time * 9 + b.x);
    const c = mixRgb(EMBER, MATCH_RGB[b.owner] ?? WHITE, 0.3);
    r.shape(true, b.x, b.y, b.r, 0, 1, 0, 0, c, Math.round(55 * left * flick));
    r.shape(true, b.x, b.y, b.r, 0, 1, 0, 0.05, EMBER, Math.round(170 * left * flick));
  }
}

/**
 * Pending Barrage strikes: a shell arcs from the nest that launched it, its
 * shadow sliding along the ground, while a ring closes in on the impact zone.
 */
function drawBarrages(r: Renderer, w: World, o: SceneOpts): void {
  for (const b of w.barrages) {
    const c = b.owner === NEUTRAL ? HEART_RGB : MATCH_RGB[b.owner] ?? WHITE;
    const left = Math.max(0, (b.impact - w.tick - o.alpha) / Math.max(1, b.impact - b.t0));
    const R = b.r;
    const k = 1 - left;
    const dx = b.x - b.x0, dy = b.y - b.y0;
    // Apex height grows with range; "up" is up the screen (top-down view), on any turn (#404).
    const H = Math.min(240, 50 + Math.sqrt(dx * dx + dy * dy) * 0.45);
    const at = (t: number): [number, number] => {
      const lift = -4 * t * (1 - t) * H;
      return [upX(up, b.x0 + dx * t, 0, lift), upY(up, b.y0 + dy * t, 0, lift)];
    };
    if (k < 0.15) r.shape(true, b.x0, b.y0, 14 + k * 160, 0, 1, 0, 0.12, c, Math.round(200 * (1 - k / 0.15)));
    r.shape(true, b.x0 + dx * k, b.y0 + dy * k, 6 + 5 * k, 7, 1, 0, 0, SHADOW, 130);
    for (let s = 8; s >= 1; s--) {
      const [tx, ty] = at(Math.max(0, k - s * 0.022));
      r.shape(true, tx, ty, 6.5 - s * 0.6, 7, 1, 0, 0, c, 220 - s * 24);
    }
    const [hx, hy] = at(k);
    r.shape(true, hx, hy, 16, 7, 1, 0, 0, c, 80);
    r.shape(true, hx, hy, 7, 7, 1, 0, 0, WHITE, 255);
    r.shape(true, b.x, b.y, R, 0, 1, 0, 0.025, c, 150);
    r.shape(true, b.x, b.y, R * (1 + left * 1.2), 0, 1, 0, 0.04, c, Math.round(220 * (1 - left * 0.5)));
    r.shape(true, b.x, b.y, R, 7, 1, 0, 0, c, Math.round(40 + 60 * (1 - left)));
  }
}
