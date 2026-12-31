import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { briefsSeen } from '../../src/campaign/briefings';
import { abandoned, settleAbandoned } from '../../src/campaign/inBattle';
import { moves, runRules, RUN_VERSION, type RunState } from '../../src/campaign/run';
import { nodeSetup } from '../../src/campaign/battle';
import { RULESETS } from '../../src/sim/rules';
import { listRuns, loadHistory, loadRun, saveRun, type PastRun } from '../../src/campaign/store';
import { loadGuide } from '../../src/campaign/tour';
import { buildSetup, loadPrefs, matchRules, prefsProblem, type SetupPrefs } from '../../src/game/matchSetup';
import { loadProgress, MISSIONS, type TutorialProgress } from '../../src/game/tutorial';
import { HostLobby, parseLobby, type LobbyState } from '../../src/net/lobby';
import { NetMatch } from '../../src/net/match';
import { canResume, olderSave, type MatchSave } from '../../src/net/match/save';
import { hostsAgain, loadHosted, loadTold, seatToken } from '../../src/app/room/storage';
import { MAX_SEATS } from '../../src/net/wire/protocol';
import { LOBBY_KINDS, MATCH_KINDS } from '../../src/net/transport/transport';
import { fullHash, isCurrentSnap } from '../../src/sim/snapshot';
import { allFixtures, memoryStorage, rawOf, revive, type SaveFixture } from '../fixtures/saves/fixture';
import { prefs, room } from '../rig';
import '../../src/sim/playtestLoad';

/**
 * Saves written by older builds (#319), loaded through today's loaders.
 * The fixtures are real entries the game wrote (scripts/capture-saves), kept
 * as they were: a change that stops one loading fails here. See
 * tests/fixtures/saves/README.md.
 */

const FIXTURES = allFixtures();

/** the room in a `swarm-…:<room>` sessionStorage key */
const roomOf = (f: SaveFixture) => f.key.slice(f.key.indexOf(':') + 1);

beforeEach(() => Object.assign(globalThis, { localStorage: memoryStorage(), sessionStorage: memoryStorage() }));
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

/** Put the fixture's entry where the game left it. */
function restore(f: SaveFixture): void {
  if (f.storage === 'indexedDB') throw new Error(`${f.kind}: IndexedDB entries are handed to the loader directly`);
  (f.storage === 'localStorage' ? localStorage : sessionStorage).setItem(f.key, rawOf(f));
}

/** What each kind of save must still do once loaded. */
const CHECKS: Record<string, (f: SaveFixture) => void> = {
  'campaign-run': (f) => {
    const v = f.value as RunState;
    // A run saved under another RUN_VERSION is dropped on purpose (listRuns): bumping it needs a decision, not a fixture update.
    expect(f.key.startsWith(`swarm.run.v${RUN_VERSION}.`), `run saves are now v${RUN_VERSION}; this one is ${f.key}`).toBe(true);
    restore(f);
    const runs = listRuns();
    expect(runs.map((r) => r.id)).toEqual([v.id]);
    const run = runs[0];
    expect(run).toMatchObject({ seedText: v.seedText, turn: v.turn, at: v.at, status: 'active', biomass: v.biomass, perks: v.perks, visited: v.visited });
    expect(run.broods.map((b) => [b.id, b.size, b.strains])).toEqual(v.broods.map((b) => [b.id, b.size, b.strains ?? []]));
    expect(run.nodes.length).toBe(v.nodes.length);
    expect(run.offer?.ids).toEqual(v.offer?.ids);
    // still playable: a way on, and a battle left mid-way settles as main.ts does on load (#266)
    expect(moves(run).length).toBeGreaterThan(0);
    if (v.fighting) {
      expect(abandoned(run)).toEqual(v.fighting);
      expect(settleAbandoned(run, v.updated)).not.toBeNull();
      expect(run.fighting).toBeUndefined();
      expect(run.turn).toBe(v.turn + 1);
    }
    // and saves again as it loads
    saveRun(run);
    expect(loadRun(run.id)).toEqual(run);
    // Rulesets (#520): a run from before them was played with Tactical's rules, and keeps them (no start picker)
    if (v.rules === undefined) {
      expect(runRules(run)).toBe('tactical');
      expect(nodeSetup(run, run.nodes.find((n) => n.kind === 'conquest')!.id).rules).toEqual({ ...RULESETS.tactical, startPick: false });
    }
  },
  'campaign-history': (f) => {
    restore(f);
    const past = loadHistory();
    expect(past).toEqual(f.value as PastRun[]);
    for (const p of past) expect(p).toMatchObject({ seedText: expect.any(String), status: expect.stringMatching(/^(won|lost)$/), turns: expect.any(Number), biomass: expect.any(Number), ended: expect.any(Number) });
  },
  'run-guide': (f) => {
    restore(f);
    const v = f.value as { toured?: boolean; campHinted?: boolean };
    expect(loadGuide()).toEqual({ toured: !!v.toured, campHinted: !!v.campHinted });
  },
  'battle-briefs': (f) => {
    restore(f);
    expect(briefsSeen()).toEqual((f.value as { seen: string[] }).seen);
  },
  'tutorial-progress': (f) => {
    restore(f);
    const v = f.value as TutorialProgress;
    const p = loadProgress();
    expect(p).toMatchObject({ graduated: v.graduated, offered: v.offered, next: v.next });
    for (const id of v.done) expect(p.done).toContain(id);
    // every mission it names still exists
    for (const id of p.done) expect(MISSIONS.map((m) => m.id)).toContain(id);
  },
  'setup-prefs': (f) => {
    restore(f);
    const p = loadPrefs();
    expect(p).toEqual({ ...p, ...(f.value as Partial<SetupPrefs>) });
    expect(prefsProblem(p)).toBeNull();
    expect(() => buildSetup(p, 'fixture')).not.toThrow();
    // Rulesets (#520): prefs from before them play Rush, the skirmish default
    if ((f.value as Partial<SetupPrefs>).rules === undefined) expect(buildSetup(p, 'fixture').rules).toEqual(matchRules('rush', 'conquest'));
  },
  'seat-token': (f) => {
    restore(f);
    // kept, not swapped for a new one: the seat comes back after a reload (#164)
    expect(seatToken(roomOf(f))).toBe(f.raw);
  },
  told: (f) => {
    restore(f);
    expect(loadTold(roomOf(f))).toEqual(f.value);
  },
  'hosted-room': (f) => {
    restore(f);
    const raw = loadHosted(roomOf(f));
    expect(raw).not.toBeNull();
    const v = f.value as LobbyState;
    // main.ts decides from the raw text, before the multiplayer code loads
    expect(hostsAgain(raw)).toBe(v.phase === 'lobby' || v.phase === 'starting');
    const state = parseLobby(raw!);
    // A room from before #389 had six rows: it loads with the six new seats open.
    const pad = Array.from({ length: MAX_SEATS - v.rows.length }, (_, k) => ({ k: 'open', team: v.rows.length + k }));
    expect(state).toEqual({ ...v, rows: [...v.rows, ...pad] });
    // the room runs again from it, as main.ts openRoom does (#184)
    const rm = room();
    const lobby = new HostLobby(rm.link('H2').view(LOBBY_KINDS), { build: 'test', char: 0, prefs: prefs(), seed: state!.seed, clock: () => 0, roomKey: `${roomOf(f)}.s3cret`, takeOver: { state: state!, connected: [], reclaim: true } });
    // its settings and bots as they were; players not back yet are open seats until they are
    expect(lobby.state).toMatchObject({ seed: v.seed, map: v.map, teams: v.teams, botSecs: v.botSecs });
    expect(lobby.state.rows.filter((r) => r.k === 'bot')).toEqual(v.rows.filter((r) => r.k === 'bot'));
  },
  'match-save': (f) => {
    // IndexedDB hands back what was put in: the value, with its bytes as bytes
    const save = revive<MatchSave>(f.value);
    expect(save.snap).toBeInstanceOf(Uint8Array);
    const roomKey = `${save.room}.${save.secret}`;
    // Before #389 neutral was faction 6: such a world can't be resumed, and is refused before the room is touched.
    if (!isCurrentSnap(save.snap)) {
      expect(olderSave(save), 'told apart, so the game says why').toBe(true);
      expect(canResume(save, roomKey)).toBe(false);
      expect(canResume({ ...save, snap: undefined }, roomKey), 'refused for its layout alone').toBe(true);
      return;
    }
    expect(canResume(save, roomKey)).toBe(true);
    // picked up as main.ts resumeSaved does (#191): the room from the save, then the match
    const rm = room();
    const r = rm.link('A2');
    const lobby = new HostLobby(r.view(LOBBY_KINDS), { build: 'test', char: 0, prefs: prefs(), seed: save.lobby.seed, clock: () => 0, ownToken: save.token, roomKey, takeOver: { state: save.lobby, connected: [], setup: save.setup, resume: true } });
    expect(lobby.state.phase).toBe('playing');
    const m = NetMatch.resume(r.view(MATCH_KINDS), save, { clock: () => 0, heartbeat: false, gzip: false, net: { gzipSnaps: false } });
    expect(m.session.world.tick).toBe(save.tick);
    expect(fullHash(m.session.world)).toBe(save.hash);
    expect(m.host).toBe(true);
  },
};

describe('saves from older builds (#319)', () => {
  it('every fixture is a kind with checks, and every kind has a fixture', () => {
    expect(FIXTURES.length).toBeGreaterThan(0);
    for (const { file, f } of FIXTURES) {
      expect(Object.keys(CHECKS), file).toContain(f.kind);
      expect(file.startsWith(`${f.kind}.`), file).toBe(true);
    }
    for (const kind of Object.keys(CHECKS)) expect(FIXTURES.some(({ f }) => f.kind === kind), kind).toBe(true);
  });

  for (const { file, f } of FIXTURES) it(`${file}: ${f.about}`, () => CHECKS[f.kind]?.(f));
});
