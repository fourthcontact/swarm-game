/**
 * Writes this build's save fixtures (#319): every format the game keeps in
 * browser storage, made by the real save code and read back raw from a
 * stand-in storage, as an older build would have left it.
 *
 *   npx vite-node -c scripts/capture-saves/vite.config.ts scripts/capture-saves/capture.ts [--tag <name>]
 *
 * Files land in tests/fixtures/saves/ as `<kind>.<tag>.json`; the tag is the
 * short commit by default. Existing files are never overwritten: a fixture,
 * once committed, stays as it is. See tests/fixtures/saves/README.md.
 */

import { execSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryStorage, toBase64, type SaveFixture } from '../../tests/fixtures/saves/fixture';

// The stand-ins go in before the game code loads, so every module sees them.
const local = memoryStorage();
const session = memoryStorage();
Object.assign(globalThis, { localStorage: local, sessionStorage: session });

const { finishRun, saveRun } = await import('../../src/campaign/store');
const { grow, moves, newRun, resolveTurn, skipRecruit, takeReward } = await import('../../src/campaign/run');
const { saveGuide } = await import('../../src/campaign/tour');
const { markBriefSeen } = await import('../../src/campaign/briefings');
const { saveProgress } = await import('../../src/game/tutorial');
const { loadPrefs, savePrefs } = await import('../../src/game/matchSetup');
const { addTold, saveHosted, seatToken } = await import('../../src/app/room/storage');
const { play, prefs, room: testRoom, ROOM_KEY } = await import('../../tests/rig');
const { LONELY_MS } = await import('../../src/net/match');

const here = join(dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/saves');
const argTag = process.argv.indexOf('--tag');
const tag = argTag > 0 ? process.argv[argTag + 1] : execSync('git rev-parse --short HEAD').toString().trim();
if (!tag || tag.startsWith('--')) throw new Error('--tag needs a name');
// The tag names the build that wrote the fixtures: with uncommitted changes, that isn't HEAD.
// Fixtures waiting to be committed don't count.
if (argTag < 0 && execSync("git status --porcelain -- . ':!tests/fixtures/saves'").toString().trim()) {
  throw new Error('uncommitted changes: commit them first, or name the build with --tag');
}
const captured = { tag, date: new Date().toISOString().slice(0, 10) };
/** a fixed clock for the campaign, so a rerun on the same build writes the same run */
const T0 = Date.UTC(2026, 10, 30, 12);

const out: SaveFixture[] = [];
/** the entry `key` as the game wrote it: parsed when it's JSON, else the raw text */
function take(kind: string, storage: 'localStorage' | 'sessionStorage', key: string, about: string): void {
  const raw = (storage === 'localStorage' ? local : session).getItem(key);
  if (raw === null) throw new Error(`${kind}: nothing saved under ${key}`);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    out.push({ kind, about, captured, storage, key, raw });
    return;
  }
  // JSON text that isn't an object or array (a bare number) is kept raw: its exact text matters
  if (typeof value !== 'object' || value === null) out.push({ kind, about, captured, storage, key, raw });
  else out.push({ kind, about, captured, storage, key, value });
}
const keyLike = (prefix: string): string => {
  for (let i = 0; i < local.length; i++) if (local.key(i)!.startsWith(prefix)) return local.key(i)!;
  throw new Error(`no key starting ${prefix}`);
};

// ---- campaign ----------------------------------------------------------------

/** A Hard run a few turns in: rewards taken, a brood grown, a reward waiting to be picked. */
const WIN = { won: true, survivors: [30, 12, 12, 12], nests: 6, seconds: 200 };
const run = newRun('fixture-ember', 2, 'swarm', T0, 'hard');
for (let turn = 0; turn < 4; turn++) {
  // a fresh node, the lowest id, so the walk is fixed
  const next = moves(run).filter((n) => !run.visited.includes(n)).sort((a, b) => a - b)[0];
  resolveTurn(run, next, WIN, run.broods.map((b) => b.id), T0 + (turn + 1) * 60_000);
  if (run.recruit) skipRecruit(run);
  // take the first reward that fits, except on the last turn: that offer stays open in the save
  if (run.offer && turn < 3) for (const id of run.offer.ids) if (takeReward(run, id, run.broods[0].id)) break;
}
grow(run, run.broods[0].id);
run.fighting = { node: moves(run).sort((a, b) => a - b)[0], fielded: run.broods.map((b) => b.id), turn: run.turn };
saveRun(run);
take('campaign-run', 'localStorage', keyLike('swarm.run.v'), 'An active Hard run four turns in, mid-battle, with a reward offer open (store.ts saveRun).');

const won = newRun('fixture-tide', 0, 'swarm', T0);
won.status = 'won';
won.turn = 17;
won.biomass = 140;
won.updated = T0 + 3_600_000;
finishRun(won);
take('campaign-history', 'localStorage', 'swarm.runHistory', 'One finished run in the history (store.ts finishRun).');

saveGuide({ toured: true, campHinted: false });
take('run-guide', 'localStorage', 'swarm.runGuide', 'The run tour seen, the camp reminder not (tour.ts saveGuide).');

markBriefSeen('conquest');
markBriefSeen('skirmish:hold');
take('battle-briefs', 'localStorage', 'swarm.battleBriefs', 'A campaign and a skirmish briefing already seen (briefings.ts markBriefSeen).');

// ---- tutorial and menus -----------------------------------------------------

saveProgress({ done: ['move', 'rally', 'final'], graduated: true, offered: true, next: 'ffa' });
take('tutorial-progress', 'localStorage', 'swarm.tutorial', 'Three missions done and graduated by winning the 1v1 (tutorial.ts saveProgress).');

savePrefs({ ...loadPrefs(), color: 3, size: 'large', terrain: 'heavy', caves: 'belt', layout: 'lanes', mode: 'hold', waves: 2 });
take('setup-prefs', 'localStorage', 'swarm.setup', 'Skirmish setup: a large heavy-terrain lanes map with caves, Hold the line (matchSetup.ts savePrefs).');

// ---- multiplayer room -------------------------------------------------------

// the rig's rooms start from the saved setup: not the one saved above
local.clear();

const ROOM = ROOM_KEY.split('.')[0];
seatToken(ROOM);
take('seat-token', 'sessionStorage', `swarm-seat:${ROOM}`, "This tab's seat token for a room (app/room/storage.ts seatToken).");

addTold(ROOM, 'peer-hhhhhhhh');
addTold(ROOM, 'peer-bbbbbbbb');
take('told', 'sessionStorage', `swarm-told:${ROOM}`, 'Two peers told our seat token (app/room/storage.ts addTold).');

// The host's room while players gather, as main.ts saves it on every change before the match (#184).
{
  const rm = testRoom();
  const h = rm.host({ prefs: prefs({ size: 'small' }) });
  h.lobby.setRow(5, { k: 'bot', team: 1, difficulty: 1, personality: 'expander' });
  h.lobby.setBotSecs(60);
  rm.guest('A');
  rm.guest('B').lobby.ready();
  if (h.lobby.state.phase !== 'lobby') throw new Error(`hosted-room: the room is ${h.lobby.state.phase}`);
  saveHosted(ROOM, h.lobby.state);
}
take('hosted-room', 'sessionStorage', `swarm-hosted:${ROOM}`, 'A room this tab hosts, before its match started (app/room/storage.ts saveHosted).');

// A guest's match saved when everyone lost touch (#191), as main.ts saveRoomMatch builds it.
const p = play({ botSecs: 30 });
p.run(10_000);
for (const [a, b] of [['H', 'A'], ['H', 'B'], ['A', 'B']]) p.drop(a, b);
p.run(LONELY_MS + 1000);
const [room, secret] = ROOM_KEY.split('.');
const save = { ...p.matches.get('A')!.exportSave(), room, secret, savedAt: T0, token: p.tokenOf('A'), lobby: structuredClone(p.gs[0].lobby.state!) };
out.push({
  kind: 'match-save',
  about: "Guest A's match saved 10 s in after everyone lost touch (game/replay/store.ts saveMatch; IndexedDB, so `snap` is base64).",
  captured,
  storage: 'indexedDB',
  key: `swarm/matches/${room}`,
  value: { ...save, snap: { $bytes: toBase64(save.snap) } },
});

// ---- write ------------------------------------------------------------------

for (const f of out) {
  const file = join(here, `${f.kind}.${tag}.json`);
  if (existsSync(file)) {
    console.log(`skip  ${f.kind}.${tag}.json (exists)`);
    continue;
  }
  writeFileSync(file, JSON.stringify(f, null, 1) + '\n');
  console.log(`wrote ${f.kind}.${tag}.json`);
}
