/** Console tools for multiplayer stalls and room trouble (#193, #216, #328). */

/** Dev, or `?debug` (#193): the gaps between world steps, ms: the stall a player sees. */
export class StepTimer {
  on = import.meta.env.DEV;
  private tick = -1;
  private at = 0;
  private gaps: number[] = [];

  /** Once a frame, with the world's tick: a new tick is a step, and the time since the last one is a gap. */
  record(tick: number): void {
    if (!this.on || tick === this.tick) return;
    const now = performance.now();
    if (this.tick >= 0 && this.gaps.length < 100_000) this.gaps.push(now - this.at);
    this.tick = tick;
    this.at = now;
  }

  /** The longest and 95th-percentile gaps since the last call, ms. */
  take(): { max: number; p95: number; steps: number } {
    const g = this.gaps.slice().sort((a, b) => a - b);
    this.gaps = [];
    return { max: Math.round(g[g.length - 1] ?? 0), p95: Math.round(g[Math.floor(g.length * 0.95)] ?? 0), steps: g.length };
  }
}

/**
 * The room traffic this page saw (#216), oldest first, with where finding
 * the host stands now. `mp` is the multiplayer module if it ever loaded.
 */
export function netLog(room: { lobby: object | null } | null, mp: { netLog(): string } | null): string {
  const l = room?.lobby;
  const now = l && 'debug' in l ? `now: ${(l as { debug(): string }).debug()}` : `now: ${room ? 'hosting' : 'not in a room'}`;
  return `${mp?.netLog() ?? '(multiplayer never loaded)'}\n${now}`;
}
