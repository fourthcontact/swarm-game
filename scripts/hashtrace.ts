// Sim performance work: prints a worldHash per second of play for a spread
// of matches, so a change meant to keep results identical can be checked
// against the code before it (run on both, diff the output).
//   npx vite-node scripts/hashtrace.ts > after.txt
//   npx vite-node scripts/hashtrace.ts 60 --full   (fullHash: every bit of state, as clients compare it)
// The first cases run for the given length. The rest (#318) always run for
// their own fixed lengths (20 s to about 6 min of match time, a few seconds
// to compute), whatever the argument, and cover what the first miss: other
// difficulties and personalities, human seats, game modes, small maps and
// forced map forms.
// CI checks `60 --full` against tests/fixtures/golden/hashtrace.txt (README > Tools).
//   npx vite-node scripts/hashtrace.ts 60 --full --part=2/4   (every 4th case from the 2nd)
// CI runs the parts on separate runners and checks each against the matching
// lines of the golden: one line per case, in CASES order.
import { worldHash } from '../src/sim/hash';
import { fullHash } from '../src/sim/snapshot';
import { createWorld, type MatchSetup } from '../src/sim/setup';
import { step } from '../src/sim/step';
import { Kind, TICK_HZ } from '../src/sim/constants';
import { siegeAt } from '../src/sim/modes/siege';
import { ruleset } from '../src/sim/rules';
import { matchRules } from '../src/game/matchSetup';
import '../src/sim/playtestLoad';
import { spawnUnit, type World } from '../src/sim/world';
import type { Personality } from '../src/sim/ai/bot';

const bots = (seed: number, n: number, extra: Partial<MatchSetup> = {}): MatchSetup => ({
  seed,
  size: n > 4 ? 'large' : 'medium',
  terrain: 'standard',
  players: Array.from({ length: n }, (_, f) => ({
    faction: f,
    team: extra.players ? f : f,
    human: false,
    bot: { difficulty: (f % 3) as 0 | 1 | 2, personality: (['rusher', 'turtler', 'expander'] as const)[(f + seed) % 3] },
  })),
  ...extra,
});

const teams = (s: MatchSetup): MatchSetup => ({ ...s, players: s.players.map((p, i) => ({ ...p, team: i % 2 })) });

/** Name, setup, and a fixed length in seconds (none: the length given on the command line). */
const CASES: [string, MatchSetup, number?][] = [];
for (let seed = 1; seed <= 4; seed++) {
  CASES.push([`4 bots ${seed}`, bots(seed, 4)]);
  CASES.push([`6 bots wild heavy ${seed}`, bots(100 + seed, 6, { terrain: 'heavy', events: 'wild' })]);
  CASES.push([`2v2 caves ${seed}`, teams(bots(200 + seed, 4, { caves: 'full', form: 'caves', events: 'normal' }))]);
  CASES.push([`3v3 open ${seed}`, teams(bots(300 + seed, 6, { terrain: 'none' }))]);
}

/** the ?bench scene: two dense blobs of Dots (n per side) meeting in the middle */
function blobs(w: World, n: number): void {
  for (let k = 0; k < n * 2; k++) {
    const side = k % 2;
    let x = side ? w.width * 0.75 + (k % 37) * 4 : w.width * 0.25 - (k % 37) * 4;
    let y = w.height * 0.2 + ((k * 7) % Math.floor(w.height * 0.6));
    [x, y] = w.terrain.freePoint(x, y, 4);
    spawnUnit(w, side, Kind.Dot, x, y, w.width / 2, w.height / 2, 60);
  }
}
const BLOBS: Record<string, number> = {};
for (const [n, terrain] of [[1500, 'none'], [3000, 'standard'], [2000, 'heavy']] as const) {
  const name = `blobs ${n} ${terrain}`;
  BLOBS[name] = n;
  CASES.push([name, { ...bots(99, 2), size: 'large', terrain, events: 'calm' }]);
}

// Short cases (#318) for what the matches above never run: the matches above
// are all bots at difficulty f % 3, never opportunist, with no human seat.
/** One seat per entry: a human (no commands, so it sits still) or a bot of that difficulty and personality. */
type Seat = 'human' | [difficulty: number, personality: Personality, extra?: { passive?: boolean; citadel?: boolean }];
const seats = (seed: number, size: MatchSetup['size'], list: Seat[], extra: Partial<MatchSetup> = {}): MatchSetup => ({
  seed,
  size,
  terrain: 'standard',
  players: list.map((s, f) => (s === 'human' ? { faction: f, team: f, human: true } : { faction: f, team: f, human: false, bot: { difficulty: s[0], personality: s[1], ...s[2] } })),
  ...extra,
});
CASES.push(['brutal ffa', seats(401, 'medium', [[3, 'rusher'], [3, 'opportunist'], [3, 'turtler'], [3, 'expander']]), 30]);
CASES.push(['opportunists small', seats(402, 'small', [[1, 'opportunist'], [2, 'opportunist']], { terrain: 'light' }), 30]);
// Beginner bots facing a human take turns after a 90 s grace (#117): long enough for a few turns.
CASES.push(['beginners vs human', seats(403, 'medium', ['human', [4, 'rusher'], [4, 'opportunist'], [4, 'expander']]), 180]);
CASES.push(['brutal vs human', seats(404, 'small', ['human', [3, 'rusher'], [0, 'opportunist']]), 30]);
CASES.push(['passive', seats(405, 'medium', ['human', [1, 'expander', { passive: true }], [2, 'turtler', { passive: true }]]), 30]);
// A warlord's stronghold (#100), like a skirmish's (game/matchSetup.ts: STRONGHOLD_PROD, STRONGHOLD_SHARE, two attacking sides).
const hold = seats(406, 'medium', ['human', [2, 'turtler', { citadel: true }], [1, 'rusher']], { caves: 'off', domShare: 0.8, stronghold: { player: 1, scale: 1.25 } });
hold.players[1].prod = 0.7;
CASES.push(['stronghold', hold, 30]);
// Hold the line (#67), alone and in co-op (#228): past the first wave at 20 s.
CASES.push(['hold the line', seats(407, 'medium', ['human'], { caves: 'off', events: 'calm', siege: siegeAt(0.5) }), 45]);
CASES.push(['hold the line co-op', { ...seats(408, 'medium', ['human', 'human'], { caves: 'off', events: 'normal', siege: siegeAt(0.8, 1.3) }), players: [0, 1].map((f) => ({ faction: f, team: 0, human: true })) }, 45]);
// Key nests (#87) are sealed for the first 60 s.
CASES.push(['keys', seats(409, 'medium', [[1, 'rusher'], [2, 'expander'], [1, 'opportunist']], { keys: 3 }), 75]);
CASES.push(['small 1v1', seats(410, 'small', [[2, 'rusher'], [2, 'turtler']], { terrain: 'heavy' }), 30]);
// A giant map's twelve players (#389): colors 6..11 and neutral at 12.
CASES.push(['giant 12p', seats(411, 'giant', Array.from({ length: 12 }, (_, f): Seat => [f % 3, (['rusher', 'turtler', 'expander', 'opportunist'] as const)[f % 4]]), { events: 'normal' }), 45]);
// Forced forms (#98), and the noise fill on an open form.
const FORMS = [['ring', 'noise'], ['river', 'sprinkle'], ['spiral', 'noise'], ['islands'], ['warrens'], ['classic', 'noise']] as const;
FORMS.forEach(([form, fill], i) => {
  CASES.push([`form ${form}${fill ? ` ${fill}` : ''}`, seats(420 + i, 'medium', [[1, 'expander'], [2, 'rusher'], [1, 'opportunist']], { form, fill, caves: form === 'warrens' ? 'full' : undefined }), 20]);
});
// A campaign finale (heart, with the Bloom's events, as campaign/battle.ts builds it) and a Conquest's late surge (#87).
const BLOOM = { swarm: { first: 30, every: 40, size: 30 }, drop: { first: 75, every: 80 }, colossus: [50], regrow: 7, bloom: true };
CASES.push(['heart', seats(430, 'medium', ['human', [2, 'rusher'], [1, 'opportunist']], { events: BLOOM, heart: { strength: 8, rule: 'heart+rivals', wound: 0.2 } }), 60]);
CASES.push(['bloom surge', seats(431, 'small', ['human', [1, 'turtler', { passive: true }]], { events: { ...BLOOM, swarm: null, colossus: [] }, surge: { size: 18 }, domShare: 0.8 }), 365]);
// Rulesets (#520): the cases above name no rules, so they run the default (Tactical, no start picker).
// These run each preset: Rush, and Tactical with its start picker (bots pick at GO).
CASES.push(['rush', seats(440, 'medium', ['human', [2, 'rusher'], [1, 'expander'], [3, 'opportunist']], { rules: ruleset('rush'), events: 'normal' }), 90]);
CASES.push(['tactical picks', seats(441, 'medium', [[2, 'turtler'], [1, 'rusher'], [2, 'opportunist']], { rules: ruleset('tactical'), opening: 3 * TICK_HZ }), 90]);
// And what skirmishes and rooms play (#456, matchRules): varied maps, finer paths, and Tactical's smaller scale and slower pace.
CASES.push(['rush match', seats(450, 'medium', [[2, 'rusher'], [1, 'expander'], [3, 'opportunist'], [2, 'turtler']], { rules: matchRules('rush', 'conquest'), events: 'normal' }), 120]);
CASES.push(['tactical match', seats(451, 'medium', [[2, 'turtler'], [2, 'rusher'], [2, 'opportunist'], [2, 'expander']], { rules: matchRules('tactical', 'conquest'), events: 'normal', opening: 3 * TICK_HZ }), 240]);
CASES.push(['tactical match large', seats(452, 'large', [[3, 'rusher'], [2, 'expander'], [3, 'opportunist'], [2, 'turtler'], [2, 'rusher'], [3, 'expander']], { rules: matchRules('tactical', 'conquest'), events: 'wild', opening: 3 * TICK_HZ }), 120]);

const args = process.argv.slice(2);
const secs = Number(args.find((a) => !a.startsWith('--')) ?? 240);
if (!(secs > 0)) throw new Error(`hashtrace: bad length ${secs}`);
// worldHash rounds positions and skips RNG, bot and timer state; fullHash is the whole world, bit for bit
const hash = args.includes('--full') ? fullHash : worldHash;
const partArg = args.find((a) => a.startsWith('--part='));
const pm = partArg ? /^--part=(\d+)\/(\d+)$/.exec(partArg) : null;
if (partArg && (!pm || +pm[1] < 1 || +pm[1] > +pm[2])) throw new Error(`hashtrace: bad ${partArg}, want --part=k/n`);
const [part, parts] = pm ? [+pm[1] - 1, +pm[2]] : [0, 1];
for (const [i, [name, setup, len]] of CASES.entries()) {
  if (i % parts !== part) continue;
  const w = createWorld(setup);
  if (BLOBS[name]) blobs(w, BLOBS[name]);
  const out: string[] = [];
  for (let t = 1; t <= (len ?? secs) * TICK_HZ && !w.over; t++) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (t % TICK_HZ === 0) out.push(hash(w).toString(16));
  }
  console.log(`${name}: tick ${w.tick} units ${w.count} ${out.join(' ')}`);
}
