import { EVENT_PRESETS, type EventSpec, type MapSpec, type NestSpec } from '../../sim/mapgen';
import type { MatchSetup } from '../../sim/setup';
import type { CrystalSpec, FieldSpec, Capsule } from '../../sim/terrain';
import { defaultMods } from '../../sim/mods';
import { ruleset, type Rules } from '../../sim/rules';
import type { Mission } from './types';

/** Map and setup builders for the missions' hand-authored maps. */

const W = 1100, H = 680;
const none: EventSpec = { params: EVENT_PRESETS.off, swarmSpawns: [], dropSpots: [], colossusPaths: [] };

export const nest = (x: number, y: number, type: number, player: number, garrison: number, extra: Partial<NestSpec> = {}): NestSpec => ({
  x, y, type, level: 1, player, garrison, ...extra,
});
export const wall = (x1: number, y1: number, x2: number, y2: number, r = 16): Capsule => ({ x1, y1, x2, y2, r });

export function map(nests: NestSpec[], o: { walls?: Capsule[]; fields?: FieldSpec[]; crystals?: CrystalSpec[]; events?: EventSpec } = {}): MapSpec {
  return { width: W, height: H, nests, terrain: { walls: o.walls ?? [], fields: o.fields ?? [], crystals: o.crystals ?? [] }, events: o.events ?? none };
}

export const solo = (m: MapSpec, energy = 0): MatchSetup => ({
  seed: 1701,
  size: 'small',
  map: m,
  endless: true,
  players: [{ faction: 0, team: 0, human: true, energy }],
});

export const versus = (m: MapSpec, personality: 'turtler' | 'expander', energy = 0, passive = false, unitCap = 0, prod?: number): MatchSetup => ({
  seed: 1702,
  size: 'small',
  map: m,
  players: [
    { faction: 0, team: 0, human: true, energy },
    { faction: 1, team: 1, human: false, bot: { difficulty: 0, personality, passive }, unitCap, prod },
  ],
});

/**
 * The first missions only teach moving, capturing and a first fight, so at
 * match pace they drag (#207). There the player's dots move, capture and spawn
 * faster; bots keep match pace. With nobody on a nest, control still drifts at
 * match pace, so a half-done capture lasts longer than it was quick to make: in
 * the beginner's favour. Set through faction mods at setup, so the sim stays
 * deterministic.
 */
export const BRISK = { speed: 1.5, capture: 2, spawn: 1.5 };

export const brisk = (setup: MatchSetup): MatchSetup => ({
  ...setup,
  players: setup.players.map((p) => {
    if (!p.human) return p;
    const m = p.mods ?? defaultMods();
    return {
      ...p,
      mods: {
        ...m,
        captureRate: m.captureRate * BRISK.capture,
        spawnRate: m.spawnRate * BRISK.spawn,
        kind: m.kind.map((k) => ({ ...k, speed: k.speed * BRISK.speed })),
      },
    };
  }),
});

/**
 * The tutorial's rules (#520): Tactical, as it played before rulesets, without
 * the start picker (its maps are hand-made; the last mission's 1v1 never had one).
 */
export const TUTORIAL_RULES: Readonly<Rules> = { ...ruleset('tactical'), startPick: false };

/**
 * Every mission plays TUTORIAL_RULES, whatever the player's skirmish ruleset
 * (#520). A sped-up mission's setup goes through `brisk`: one flag drives both
 * the setup and the briefing's note.
 */
export const withPace = (m: Mission): Mission => ({
  ...m,
  setup: () => {
    const s = m.setup();
    return { ...(m.brisk ? brisk(s) : s), rules: { ...TUTORIAL_RULES } };
  },
});
