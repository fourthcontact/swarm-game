/**
 * The last stretch of a match on a loop (#456), to compare looks on the same
 * fight. It keeps a snapshot every few seconds; a loop restores one and plays
 * the logged orders again. The live match waits, untouched, and comes back.
 */
import type { AppContext } from '../app/context';
import type { GameView } from '../game/view';
import type { LocalSession, TimedCommand } from '../game/session';
import { DT, TICK_HZ } from '../sim/constants';
import { restoreWorld, snapshotWorld, type WorldSnap } from '../sim/snapshot';
import { step } from '../sim/step';
import type { World } from '../sim/world';
import type { Memory } from './memory';

const EVERY = 4 * TICK_HZ, KEEP = 7;
type Open = { world: World; alpha: number };

export class Replay {
  private snaps: { tick: number; snap: WorldSnap; mem: Memory }[] = [];
  private game: GameView | null = null;
  /** looping: the live world to go back to, and the stretch */
  private loop: { live: World; liveMem: Memory; from: WorldSnap; mem: Memory; end: number; log: TimedCommand[]; at: number } | null = null;

  constructor(private readonly app: AppContext, private readonly mem: Memory, private readonly jumped: () => void) {}

  get looping(): boolean {
    return !!this.loop;
  }

  /** This match is known already, memory and all (a prepared fight made it). */
  seen(): void {
    this.game = this.app.state.game;
    this.snaps = [];
    this.loop = null;
  }

  /** Once a frame: keep a snapshot now and then. */
  frame(): void {
    const g = this.app.state.game;
    if (g !== this.game) {
      this.game = g;
      this.snaps = [];
      this.loop = null;
      if (g) this.mem.start(g.world);
      this.jumped();
    }
    if (!g || g.session.net || this.loop || g.world.over || g.world.tick === 0) return;
    const last = this.snaps[this.snaps.length - 1];
    if (last && g.world.tick < last.tick + EVERY) return;
    this.snaps.push({ tick: g.world.tick, snap: snapshotWorld(g.world), mem: this.mem.clone() });
    if (this.snaps.length > KEEP) this.snaps.shift();
  }

  /** Loop the last 20 seconds or so; false when there is nothing to loop yet. */
  start(): boolean {
    const g = this.game;
    if (!g || g.session.net || this.loop || !this.snaps.length) return false;
    const s = g.session as LocalSession, first = this.snaps[0];
    if (g.world.tick - first.tick < TICK_HZ * 3) return false;
    const open = s as unknown as Open;
    const l = (this.loop = { live: g.world, liveMem: this.mem.clone(), from: first.snap, mem: first.mem, end: g.world.tick, log: s.log.filter((c) => c.tick > first.tick), at: 0 });
    let acc = 0;
    const rewind = () => {
      open.world = restoreWorld(s.setup, l.from);
      this.mem.set(l.mem);
      l.at = 0;
      acc = 0;
      this.jumped();
    };
    rewind();
    s.setPaused(false);
    // an instance field hides the session's own method while we loop
    s.update = (dt: number) => {
      if (s.paused) return (open.alpha = 1), 0;
      acc += dt * s.speed;
      let n = 0;
      while (acc >= DT && n < 6) {
        const w = s.world, cmds = [];
        while (l.at < l.log.length && l.log[l.at].tick === w.tick + 1) cmds.push(l.log[l.at++].cmd);
        step(w, cmds);
        acc -= DT;
        n++;
        if (w.tick >= l.end || w.over) return rewind(), n;
      }
      open.alpha = Math.min(1, acc / DT);
      return n;
    };
    return true;
  }

  /** Back to the live match, where it was left. */
  stop(): void {
    const l = this.loop, g = this.game;
    this.loop = null;
    if (!l || !g) return;
    const s = g.session as LocalSession;
    delete (s as { update?: unknown }).update;
    (s as unknown as Open).world = l.live;
    this.mem.set(l.liveMem);
    this.jumped();
  }
}
