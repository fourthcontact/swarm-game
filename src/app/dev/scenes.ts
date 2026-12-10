/**
 * Dev scenes (#328): matches and runs set up for testing, opened by URL flags.
 * Nothing here is saved.
 */

import { nodeSetup } from '../../campaign/battle';
import type { Playtest } from '../../campaign/playtest';
import { newRun, type RunState } from '../../campaign/run';
import { Kind, MAX_UNITS, NEUTRAL, TICK_HZ } from '../../sim/constants';
import { FORTIFY } from '../../sim/modes/fortify';
import type { MatchSetup } from '../../sim/setup';
import { spawnUnit } from '../../sim/world';
import { playtestMenu } from '../../ui/dev/playtest';
import { loadPrefs } from '../../game/matchSetup';
import type { AppContext } from '../context';

/** The campaign moves a playtest jumps into (app/campaign.ts, #330). */
export interface PlaytestCampaign {
  showRunMap(run: RunState): void;
  runMove(run: RunState, id: number, fielded: number[]): void;
}

/** The shell, plus the campaign, which loads on first use (#197). */
export interface DevContext extends AppContext {
  /** show (true) or toggle the perf overlay, which loads on first use (#493) */
  toggleOverlay(show?: boolean): void;
  withCampaign(use: (c: PlaytestCampaign) => void): void;
}

/** `?bench=N`: a large map with N extra dots fighting in the middle. */
export function startBench(app: DevContext, n: number): void {
  app.toggleOverlay(true);
  const setup: MatchSetup = {
    seed: 99,
    size: 'large',
    players: [
      { faction: 0, team: 0, human: true },
      { faction: 1, team: 1, human: false, bot: { difficulty: 0, personality: 'turtler' } },
    ],
  };
  app.startGame(setup, { record: false });
  const w = app.state.game!.world;
  const half = Math.floor(Math.min(n, MAX_UNITS - w.count - 64) / 2);
  for (let k = 0; k < half * 2; k++) {
    const side = k % 2;
    const x = side ? w.width * 0.75 + (k % 37) * 4 : w.width * 0.25 - (k % 37) * 4;
    const y = w.height * 0.2 + ((k * 7) % Math.floor(w.height * 0.6));
    spawnUnit(w, side, Kind.Dot, x, y, w.width / 2, w.height / 2, 60);
  }
  app.camera.fit();
}

/** `?eventdemo`: a match where every map event fires within seconds. */
export function startEventDemo(app: DevContext): void {
  app.startGame({
    seed: 7,
    size: 'small',
    terrain: 'standard',
    events: { swarm: { first: 3, every: 40, size: 30 }, drop: { first: 2, every: 30 }, colossus: [5], regrow: 5 },
    players: [
      { faction: 0, team: 0, human: true },
      { faction: 1, team: 1, human: false, bot: { difficulty: 1, personality: 'expander' } },
    ],
  }, { record: false });
}

/** Playtests (?playtest): throwaway runs that open on one feature. Nothing is saved. */
export function showPlaytests(app: DevContext): void {
  if (app.state.game) app.showMenu();
  app.withCampaign((c) => app.setModal(playtestMenu({ play: (p) => startPlaytest(app, c, p), back: () => app.showMenu() })));
}

// Dev playtests write straight into the world, outside the sim's command stream: never in a networked match (#159).
function startPlaytest(app: DevContext, campaign: PlaytestCampaign, p: Playtest): void {
  const scene = p.make(loadPrefs().color);
  if (scene.kind === 'map') return campaign.showRunMap(scene.run);
  const run = scene.run;
  campaign.runMove(run, scene.node, run.broods.map((b) => b.id));
  const game = app.state.game;
  const w = game?.world;
  if (!w || game?.session.net) return;
  if (w.siege && scene.extra === 'ending') {
    // The clock nearly out, and no waves left to come.
    w.siege.until = w.tick + 15 * TICK_HZ;
    w.siege.next = w.siege.waves.length;
    return;
  }
  if (w.siege && scene.extra === 'capital') {
    const sg = w.siege;
    setTimeout(() => {
      if (app.state.game !== game || w.over) return;
      const cap = w.nests[sg.defenders[0].capital];
      cap.owner = -1;
      cap.controller = NEUTRAL;
      cap.control = 0;
    }, 4000);
    return;
  }
  if (w.citadel < 0) return;
  const c = w.nests[w.citadel];
  const human = game!.human;
  if (scene.extra === 'gates') {
    // Your army, just outside the gate that faces the middle.
    const dx = w.width / 2 - c.x, dy = w.height / 2 - c.y, d = Math.hypot(dx, dy) || 1;
    const R = FORTIFY.ringR[run.nodes[scene.node].size] + 70;
    const gx = c.x + (dx / d) * R, gy = c.y + (dy / d) * R;
    let k = 0;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== human) continue;
      const x = gx + ((k % 8) - 3.5) * 9, y = gy + (Math.floor(k / 8) - 2) * 9;
      w.x[i] = w.px[i] = w.ox[i] = x;
      w.y[i] = w.py[i] = w.oy[i] = y;
      k++;
    }
    app.camera.open(gx, gy, app.renderer.dpr);
  } else if (scene.extra === 'fall') {
    // A few seconds in, its guards fall and the citadel is yours.
    app.camera.open(c.x, c.y, app.renderer.dpr);
    setTimeout(() => {
      if (app.state.game !== game || w.over) return;
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === c.owner && Math.hypot(w.x[i] - c.x, w.y[i] - c.y) < 260) w.dmg[i] = 1e9;
      c.owner = c.controller = human;
      c.control = 1;
      app.sfx.citadelFall();
    }, 4000);
  }
}

/** `?heart=N`: a throwaway run's finale, the Bloom fed by N nodes. Nothing is saved. */
export function startHeartDemo(app: DevContext, strength: number): void {
  const run = newRun(`heart-${strength}`, loadPrefs().color, 'swarm', Date.now());
  run.swallowed = run.nodes.filter((n) => n.kind !== 'start' && n.kind !== 'finale').slice(0, strength).map((n) => n.id);
  for (const b of run.broods) b.size = 20;
  app.startGame(nodeSetup(run, run.heart, run.broods.map((b) => b.id)), { scenario: 'campaign: finale (dev)', goal: false });
}
