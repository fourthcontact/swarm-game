/**
 * The tutorial flow (#17, moved out of main.ts in #329): its menu, a
 * mission's briefing, play and debrief, and the ghost cursor that acts out
 * each step. The menu's own suggestion card stays in the shell. It loads on
 * first use (#197), with the mission scripts.
 */

import type { GameView } from '../game/view';
import type { EndReason } from '../game/replay/recording';
import { loadProgress, MISSIONS, MissionRun, saveProgress } from '../game/tutorial';
import { DemoOverlay } from '../ui/menu/demo';
import { isMobile } from '../ui/common/mobile';
import { missionBriefing, missionDebrief, tutorialMenu } from '../ui/menu/tutorial';
import type { SuggestedMatch } from '../game/matchSetup';
import type { AppContext } from './context';

/** What the tutorial asks of the menu it lives in. */
export interface TutorialShell {
  showCampaign(): void;
  playSuggested(kind: SuggestedMatch): void;
}

export class TutorialFlow {
  /** ghost cursor acting out the current tutorial step */
  private demoOverlay: DemoOverlay | null = null;
  private demoKey = '';

  constructor(
    private readonly app: AppContext,
    private readonly shell: TutorialShell,
  ) {}

  showTutorial(): void {
    // Back from a mission's briefing returns here, and from here to the Campaign menu.
    this.app.setModal(tutorialMenu(loadProgress(), { play: (i) => this.briefMission(i, () => this.showTutorial()), back: () => this.shell.showCampaign() }));
  }

  briefMission(i: number, back: () => void = () => this.app.setModal(null)): void {
    if (this.app.state.game) this.app.showMenu();
    this.app.setModal(missionBriefing(MISSIONS[i], i, { start: () => this.playMission(i), back }));
  }

  playMission(i: number, prevEnd: EndReason = 'quit'): void {
    const m = MISSIONS[i];
    this.app.startGame(m.setup(), { scenario: `tutorial: ${m.title}`, goal: false }, prevEnd);
    const g = this.app.state.game!;
    g.mission = new MissionRun(m, i);
    g.locked = new Set(m.locked);
    this.demoOverlay = new DemoOverlay(this.app.ui, this.app.camera, () => this.app.renderer.dpr, isMobile);
    // Tutorial maps are small: show all of it.
    this.app.camera.fit();
  }

  /** Restart the ghost-cursor demo whenever the tutorial step changes. */
  updateDemo(g: GameView, dt: number): void {
    const d = this.demoOverlay;
    const m = g.mission;
    if (!d || !m) return;
    // Once you've done your part and the step waits on the world, the demo stops (#115):
    // replaying the action then reads as the next thing to do.
    const waiting = !!g.waitHint;
    const key = `${m.step}:${waiting}`;
    if (key !== this.demoKey) {
      this.demoKey = key;
      const step = m.current;
      d.play(step?.demo && !waiting ? () => step.demo!(m.ctx({ w: g.world, human: g.human, log: g.session.log })) : null);
    }
    // The demo is decoration: if it ever breaks, drop it rather than the game loop.
    try {
      d.update(dt, !g.result && !g.session.paused && !this.app.input.busy);
    } catch (err) {
      console.error('tutorial demo stopped', err);
      d.destroy();
      this.demoOverlay = null;
    }
  }

  /** Record a finished (or skipped) mission and move on. */
  private completeMission(i: number): void {
    const p = loadProgress();
    const first = !p.done.includes(MISSIONS[i].id);
    if (first) p.done.push(MISSIONS[i].id);
    // Winning the graduation 1v1 (#147) the first time: graduated, and the menu suggests a
    // free-for-all. A replay later doesn't bring that suggestion back.
    if (MISSIONS[i].real && first) {
      p.graduated = true;
      p.next = 'ffa';
    }
    saveProgress(p);
  }

  /** Straight into the next mission: the debrief already said what's next, and the coach names it. */
  private afterMission(i: number): void {
    if (i < MISSIONS.length - 1) this.playMission(i + 1);
  }

  skipMission(): void {
    const g = this.app.state.game;
    const m = g?.mission;
    // A battle briefing (#218): skipping it just lets the battle go on.
    if (g?.briefing) return g.endGuide();
    // The graduation match can't be skipped (#147).
    if (!m || m.mission.real) return;
    this.completeMission(m.index);
    this.afterMission(m.index);
  }

  /** The end-screen hook: a mission's debrief. False when the match wasn't a mission. */
  showEnd(g: GameView, won: boolean): boolean {
    if (!g.mission) return false;
    const i = g.mission.index;
    const real = !!g.mission.mission.real;
    if (won) this.completeMission(i);
    // Lost the graduation 1v1 before ever winning it: the menu suggests a rematch, or a warm-up.
    else if (real && !loadProgress().done.includes(g.mission.mission.id)) saveProgress({ ...loadProgress(), next: 'rematch' });
    this.app.setModal(
      missionDebrief(g.mission.mission, i, won, {
        next: () => (won ? this.afterMission(i) : this.skipMission()),
        retry: () => this.playMission(i, 'restart'),
        menu: () => this.app.showMenu(),
        warmUp: () => this.shell.playSuggested('beginner1v1'),
      }),
    );
    return true;
  }

  /** The match-teardown hook: the ghost cursor goes with the match. */
  endGame(): void {
    this.demoOverlay?.destroy();
    this.demoOverlay = null;
    this.demoKey = '';
  }
}
