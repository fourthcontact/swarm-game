/** Fixed fights for `?debug&fight=<id>` (#456): the same seed and tick every time, bots on every seat. */
import type { AppContext } from '../app/context';
import { matchRules } from '../game/matchSetup';
import { Bot, PERSONALITIES } from '../sim/ai/bot';
import type { MapSize } from '../sim/mapgen';
import type { RulesetName } from '../sim/rules';
import type { MatchSetup } from '../sim/setup';
import { step } from '../sim/step';
import type { World } from '../sim/world';
import type { Memory } from './memory';

export interface Fight { id: string; name: string; rules: RulesetName; size: MapSize; players: number; seed: number; tick: number;
  /** the seat shown as yours: one that lasts */
  seat: number }

export const FIGHTS: Fight[] = [
  { id: 'tactical', name: 'Tactical: a big fight', rules: 'tactical', size: 'medium', players: 4, seed: 77, tick: 24560, seat: 2 },
  { id: 'rush', name: 'Rush: a big fight', rules: 'rush', size: 'medium', players: 4, seed: 9, tick: 13180, seat: 1 },
  { id: 'fall', name: 'A color dies: 10 seconds in', rules: 'rush', size: 'medium', players: 4, seed: 5, tick: 14710, seat: 2 },
  { id: 'end', name: 'The war ends: 10 seconds in', rules: 'rush', size: 'medium', players: 4, seed: 5, tick: 16690, seat: 2 },
  { id: 'six', name: 'Six players: a small map', rules: 'rush', size: 'small', players: 6, seed: 3, tick: 3600, seat: 1 },
  { id: 'twelve', name: 'Twelve players: a giant map', rules: 'rush', size: 'giant', players: 12, seed: 3, tick: 7200, seat: 1 },
];

export function fightSetup(f: Fight): MatchSetup {
  return {
    seed: f.seed,
    size: f.size,
    terrain: 'standard',
    events: 'normal',
    rules: matchRules(f.rules, 'conquest'),
    opening: 0,
    players: Array.from({ length: f.players }, (_, i) => ({ faction: i, team: i, human: i === f.seat, bot: { difficulty: 3, personality: PERSONALITIES[i % PERSONALITIES.length] } })),
  };
}

/** Your seat is a person's to the HUD, but a bot plays it. */
export function seatBot(w: World, setup: MatchSetup): void {
  const p = setup.players.find((q) => q.human)!;
  if (p.bot && !w.bots.some((b) => b.faction === p.faction)) w.bots.push(new Bot(p.faction, p.bot, w.seed));
  // the order they think in decides the match: the one the fights were picked with
  w.bots.sort((a, b) => ((a.faction + 3) % 4) - ((b.faction + 3) % 4));
}

/** Start the fight and run it up to its tick, a slice at a time so the page stays alive. */
export async function startFight(app: AppContext, f: Fight, mem: Memory, progress: (k: number) => void): Promise<void> {
  const setup = fightSetup(f);
  // its code first, or startGame would come back to us later
  await (f.rules === 'tactical' ? import('../app/tacticalPart').then((m) => m.tacticalPart.get()) : import('../app/tacticalPart').then((m) => m.variedPart.get()));
  app.startGame(setup, { record: false, goal: false });
  const g = app.state.game!, w = g.world;
  seatBot(w, setup);
  g.session.setPaused(true);
  mem.start(w);
  while (w.tick < f.tick && !w.over && app.state.game === g) {
    const end = performance.now() + 60;
    while (performance.now() < end && w.tick < f.tick) {
      step(w, []);
      mem.note(w);
      mem.step(w);
      w.deaths.length = w.fx.length = 0;
    }
    progress(w.tick / f.tick);
    await new Promise((go) => setTimeout(go));
  }
  g.session.setPaused(false);
}
