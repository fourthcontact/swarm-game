/**
 * The procedural campaign's flow (#18, moved out of main.ts in #330): the run
 * hub, the run map, a run's battles, the debrief and saving the run. The
 * battle in play is `state.run`, which the shell's pause menu also reads. It
 * loads on first use (#197), with the campaign's code and screens.
 */

import { runmapSfx } from '../audio/sfx/runmap';
import { battleReport, nodeSetup, warlordOf } from '../campaign/battle';
import { battleType, briefingFor, briefsSeen, markBriefSeen, resetBriefs, type BriefLord } from '../campaign/briefings';
import type { BattleReport } from '../campaign/broods';
import { abandoned, noteBattle, settleAbandoned, settledElsewhere, startBattle } from '../campaign/inBattle';
import { PLAYTEST } from '../campaign/playtest';
import { endRun, mapBloom, needsBattle, newRun, payRetry, resolveTurn, stranded, type RunDifficulty, type RunNode, type RunState, type TurnResult } from '../campaign/run';
import { deleteRun, finishRun, listRuns, loadHistory, loadRun, saveRun } from '../campaign/store';
import { loadGuide, saveGuide, wantsCampHint, wantsTour, type TourKind } from '../campaign/tour';
import { FACTION_HEX } from '../content/factions';
import { MATCH_HEX } from '../render/palette';
import type { GameView } from '../game/view';
import { MissionRun } from '../game/tutorial/run';
import { runHub, runMap, starterPick, type MapIntro } from '../ui/campaign';
import { FADE } from '../ui/common/fade';
import { runDebrief } from '../ui/campaign/debrief';
import { defeatScreen } from '../ui/campaign/defeat';
import { recruitPick, rewardPick } from '../ui/campaign/rewardpick';
import { runHowTo } from '../ui/campaign/runtour';
import { loadPrefs, randomSeed } from '../game/matchSetup';
import type { AppContext } from './context';

/** What the campaign asks of the menu it lives in. */
export interface CampaignShell {
  showCampaign(): void;
  /** the dev playtest list (?playtest), which a playtest run goes back to */
  playtests(): void;
}

export class CampaignFlow {
  constructor(
    private readonly app: AppContext,
    private readonly shell: CampaignShell,
  ) {
    // The run map's sounds are only heard here, so they load with it and not with the menu (#456).
    app.sfx.add(runmapSfx);
  }

  /** Active runs, for the Campaign menu. */
  runCount(): number {
    return listRuns().length;
  }

  showRunHub(): void {
    if (this.app.state.game) this.app.showMenu();
    this.app.setModal(
      runHub(listRuns(), loadHistory(), randomSeed(), this.app.sfx, {
        resume: (run) => this.app.state.fader.through(() => this.showRunMap(run)),
        start: (seed) => this.startRun(seed),
        remove: (run) => {
          deleteRun(run.id);
          this.showRunHub();
        },
        replayBriefs: resetBriefs,
        back: () => this.shell.showCampaign(),
        howto: () => this.showRunHowTo(),
      }),
    );
  }

  /** Pick a swarm and start a run on `seed`. `difficulty`: preselected, as from the defeat screen (#271). */
  private startRun(seed: string, difficulty?: RunDifficulty): void {
    this.app.setModal(
      starterPick(
        seed,
        {
          pick: (pack, d, rules) => {
            const run = newRun(seed, loadPrefs().color, pack, Date.now(), d, rules);
            saveRun(run);
            this.app.sfx.runStart();
            this.app.state.fader.through(() => this.showRunMap(run));
          },
          back: () => this.showRunHub(),
        },
        difficulty,
      ),
    );
  }

  /** The procedural campaign's How to play (#217): its terms, and the map tour on your latest run. */
  private showRunHowTo(): void {
    const latest = listRuns()[0];
    this.app.setModal(
      runHowTo({
        color: latest ? FACTION_HEX[latest.color] : undefined,
        back: () => this.showRunHub(),
        replay: latest ? () => this.showRunMap(latest, null, 'map') : undefined,
        replayLabel: latest ? `Tour the map (${latest.seedText})` : undefined,
        note: latest ? undefined : 'Your first run opens with a tour of the map. Tap ? on a run\'s map to see it again.',
      }),
    );
  }

  showRunMap(run: RunState, intro: MapIntro | null = null, tour: TourKind | null = null): void {
    if (this.app.state.game) this.app.showMenu();
    // The page closed on a battle (#266): it counts as a retreat (or as it ended, if decided), so a reload is no free retry.
    const from = run.bloom.time;
    const fight = abandoned(run);
    const left = settleAbandoned(run);
    if (fight && left) {
      this.saveRunState(run);
      const won = !!fight.report?.won;
      return this.showTurnDebrief(run, fight.node, won, from, left, !won);
    }
    // Out of ways on (#253): the camp can spend the last retry's price, so check here as well as after a turn.
    if (stranded(run)) {
      const restored = endRun(run, 'bloom');
      this.saveRunState(run);
      if (!restored) return this.showRunLost(run);
      this.app.sfx.checkpointRestart();
      // The rewind moved the Bloom back: the caller's turn animation no longer fits.
      intro = null;
    }
    // A rescued brood waiting for a place, then a reward waiting to be picked, come first (also when resuming a run).
    if (run.recruit && run.status === 'active') {
      this.app.setModal(recruitPick(run, this.app.sfx, { save: () => saveRun(run), done: () => this.app.state.fader.through(() => this.showRunMap(run, this.arriving(intro), tour)) }));
      return;
    }
    if (run.offer && run.status === 'active') {
      this.app.setModal(rewardPick(run, this.app.sfx, { save: () => saveRun(run), done: () => this.app.state.fader.through(() => this.showRunMap(run, this.arriving(intro), tour)) }));
      return;
    }
    this.app.setModal(
      runMap(
        run,
        this.app.sfx,
        {
          go: (id, fielded) => this.runMove(run, id, fielded),
          leave: () => this.leaveRun(run),
          save: () => saveRun(run),
          toured: (kind) => saveGuide({ ...loadGuide(), ...(kind === 'map' ? { toured: true } : { campHinted: true }) }),
          checked: () => this.showRunMap(run),
        },
        intro,
        // A run's first turn opens with the map tour, once (#217); the first return with biomass, with the camp reminder (#251). Playtests never.
        tour ?? (run.id.startsWith(PLAYTEST) ? null : wantsTour(run) ? 'map' : wantsCampHint(run) ? 'camp' : null),
      ),
    );
    this.app.sfx.setBloom(mapBloom(run));
  }

  /** Out of a run: back to the run list, or to the playtests a playtest run came from. */
  private leaveRun(run: RunState): void {
    this.app.state.fader.through(() => {
      if (run.id.startsWith(PLAYTEST)) this.shell.playtests();
      else this.showRunHub();
    });
  }

  /** Move to a node: fight for it, or march through a node already taken. A sealed node (#253) is paid for first. */
  runMove(run: RunState, id: number, fielded: number[]): void {
    if (run.sealed?.includes(id)) {
      if (!payRetry(run, id)) return this.showRunMap(run);
      this.saveRunState(run);
      this.app.sfx.biomassSpent();
    }
    if (!needsBattle(run, id)) {
      const from = run.bloom.time;
      const res = resolveTurn(run, id, null);
      this.saveRunState(run);
      this.runSounds(res);
      this.showRunMap(run, this.runIntro(from, res));
      return;
    }
    // An ordinary battle gets its sound as it fades in (#299); a warlord's ground has its sting.
    const enter = () => !warlordOf(run, id) && this.app.sfx.battleEnter();
    this.app.state.fader.through(() => {
      try {
        this.fightRunBattle(run, id, fielded);
      } catch (err) {
        // The map's own catch can't see a swap that runs after the fade (#299): never strand the run mid-march.
        console.error('run move failed', err);
        this.showRunMap(run);
      }
    }, FADE.battle, enter);
  }

  /**
   * Start a run battle: the setup comes from the node seed and the run, so a retry (#253) is the same battle.
   * On top of the match: campaign locks, the warlord, the first-time briefing.
   */
  private fightRunBattle(run: RunState, id: number, fielded: number[]): void {
    const node = run.nodes[id];
    // Saved before the battle starts (#266): leaving the page now settles it as a retreat on resume.
    startBattle(run, id, fielded);
    this.saveRunState(run);
    this.app.startGame(nodeSetup(run, id, fielded), { scenario: `campaign: ${node.kind}`, goal: false });
    this.app.state.run = { state: run, node: id, fielded };
    if (!run.unlocks.nova) this.app.state.game!.lock('nova', 'Unlock Nova at the camp');
    // A warlord's ground (#66): its sting, and its trait announced and kept on screen.
    const lord = warlordOf(run, id);
    if (lord) {
      this.app.state.game!.warlord = { faction: lord.faction, trait: lord.traitId };
      this.app.state.hud?.setWarlord(lord);
      this.app.state.hud?.toast(lord.citadel ? `♛ ${lord.name}'s stronghold: take the citadel to win` : `♛ ${lord.name}: ${lord.text}`, MATCH_HEX[lord.faction]);
      this.app.sfx.warlordSting(lord.faction);
    }
    this.briefBattle(run, node.kind, lord);
  }

  /**
   * The first battle of each kind (#218): hold at the start and show what's
   * different about it. Once per kind, finished or skipped; never in playtests.
   */
  private briefBattle(run: RunState, kind: RunNode['kind'], lord: BriefLord | null): void {
    const g = this.app.state.game;
    if (!g || run.id.startsWith(PLAYTEST)) return;
    const type = battleType(g.world);
    if (!type || briefsSeen().includes(type)) return;
    const m = briefingFor(g.world, kind, lord ?? undefined);
    if (!m) return;
    g.briefing = new MissionRun(m, 0);
    g.onGuideEnd = () => markBriefSeen(type);
  }

  /** How the battle ended for the run: survivors by kind, nests held, time. */
  private battleReport(won: boolean): BattleReport {
    const g = this.app.state.game;
    return g ? battleReport(g.world, g.human, won) : { won, survivors: [0, 0, 0, 0], nests: 0, seconds: 0 };
  }

  /** The map's Bloom animation for a turn; none after a checkpoint restore, which rewinds the Bloom. */
  private runIntro(from: number, res: TurnResult): MapIntro | null {
    return res.checkpoint === 'restored' ? null : { from, fresh: res.fresh };
  }

  /** A turn's map animation, held back until the fade in has finished (#299), so the Bloom's advance is seen. */
  private arriving(intro: MapIntro | null): MapIntro | null {
    return intro && { ...intro, delay: this.app.state.fader.arrival() / 1000 };
  }

  private runSounds(res: TurnResult): void {
    const s = this.app.sfx;
    for (const e of res.events) {
      if (e.what === 'died') s.broodLost();
      else if (e.what === 'wounded') s.broodWounded();
      else if (e.what === 'rescued') s.broodRescued();
      else if (e.what === 'veteran') s.broodVeteran();
    }
    if (res.warlords.some((w) => w.what === 'broken')) s.domainBroken();
    if (res.checkpoint === 'reached') s.checkpointReached();
    if (res.checkpoint === 'restored') s.checkpointRestart();
  }

  /** The battle is over (or abandoned): update the run and show the debrief. */
  private finishRunBattle(report: BattleReport): void {
    const r = this.app.state.run;
    if (!r) return;
    this.app.state.run = null;
    // Another tab settled this battle meanwhile (#266): keep its result, not this one.
    const saved = r.state.id.startsWith(PLAYTEST) ? null : loadRun(r.state.id);
    if (settledElsewhere(saved, r.state)) return this.showRunMap(saved!);
    this.resolveRunBattle(r, report);
  }

  /** Keep how a run battle stands on the saved run (#266), for a page closed before its debrief. */
  private noteRunBattle(won: boolean): void {
    const r = this.app.state.run;
    if (!r || r.noted) return;
    noteBattle(r.state, this.battleReport(won));
    this.saveRunState(r.state);
    r.noted = won || !!this.app.state.game?.result;
  }

  /** The run ended on the map (#253): no way on, so the Bloom takes it. */
  private showRunLost(run: RunState): void {
    this.showDefeat(run, { fresh: [], events: [], biomass: 0, warlords: [] });
  }

  /** A lost run's defeat screen (#271), with the music darkened under it (after setModal, which clears it). */
  private showDefeat(run: RunState, res: TurnResult, left = false): void {
    this.app.setModal(defeatScreen(run, res, { start: (seed, d) => this.startRun(seed, d), hub: () => this.leaveRun(run), burst: () => this.app.sfx.swallow(0) }, left));
    this.app.sfx.defeat();
    this.app.sfx.setBloom(1);
  }

  /** Settle a run battle: resolve the turn, save, and show the debrief. */
  private resolveRunBattle(r: { state: RunState; node: number; fielded: number[] }, report: BattleReport): void {
    const from = r.state.bloom.time;
    const res = resolveTurn(r.state, r.node, report, r.fielded);
    this.saveRunState(r.state);
    this.showTurnDebrief(r.state, r.node, report.won, from, res);
  }

  /** A battle's turn is settled: the debrief, which plays each line's sound as it shows (#272). `left`: the page closed mid-battle (#266). */
  private showTurnDebrief(run: RunState, node: number, won: boolean, from: number, res: TurnResult, left = false): void {
    if (run.status === 'lost') {
      this.runSounds(res);
      return this.showDefeat(run, res, left);
    }
    // The battle played its victory; the run's end gets its own (#299).
    if (run.status === 'won') this.app.sfx.runWon();
    // A restore has no lines to carry its sound.
    if (res.checkpoint === 'restored') this.app.sfx.checkpointRestart();
    this.app.setModal(
      runDebrief(run, run.nodes[node], won, res, {
        next: () => this.app.state.fader.through(() => this.showRunMap(run, this.arriving(this.runIntro(from, res)))),
        hub: () => this.leaveRun(run),
      }, this.app.sfx, left),
    );
  }

  private saveRunState(run: RunState): void {
    if (run.status === 'active') saveRun(run);
    else finishRun(run);
  }

  // ---- hooks the shell calls ------------------------------------------------

  /** The page hid (#266): a phone may never come back, so a run battle left now counts as a retreat, with the heart damage dealt. */
  pageHidden(): void {
    if (!this.app.state.game?.result) this.noteRunBattle(false);
  }

  /** Each frame of a match: decided (#266), saved now, as the debrief waits out the victory pause. */
  frame(g: GameView): void {
    if (g.result && this.app.state.run && !this.app.state.run.noted) this.noteRunBattle(g.result === 'victory');
  }

  /** The pause menu's quit in a run battle: a retreat, which counts as a loss. False when no run battle is on. */
  retreat(): boolean {
    if (!this.app.state.run) return false;
    const report = this.battleReport(false);
    const r = this.app.state.run;
    this.app.state.fader.through(() => {
      // A second retreat (Esc, then Retreat again mid-fade) must not close the debrief the first one opened (#299).
      if (this.app.state.run !== r) return;
      this.app.showMenu();
      this.finishRunBattle(report);
    }, FADE.debrief);
    return true;
  }

  /** The end-screen hook: a run battle goes to its debrief. False when the match wasn't one. */
  showEnd(won: boolean): boolean {
    if (!this.app.state.run) return false;
    const report = this.battleReport(won);
    const r = this.app.state.run;
    this.app.state.fader.through(() => {
      if (this.app.state.run !== r) return; // settled already, e.g. by a retreat mid-fade (#299)
      this.app.showMenu();
      this.finishRunBattle(report);
    }, FADE.debrief);
    return true;
  }
}
