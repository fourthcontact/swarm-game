/**
 * Side colours in a match (#410 trial): whether they show, and Y to switch.
 * Only in a team match where you hold a seat: in free-for-all every rival is
 * an enemy, so three colours would only hide who is who.
 */
import { paintPlayers, paintSides, SIDE_HEX } from '../../render/palette';
import type { World } from '../../sim/world';
import { teamLayout } from '../../ui/hud/teams';
import { sideColors, toggleSideColors } from '../sideColors';

export class SideColours {
  /** what the palette shows now; null until the first sync */
  private shown: boolean | null = null;
  /** a team match with you in it: worked out once, teams don't change */
  private able: boolean | null = null;

  /** Side colours show now. */
  get on(): boolean {
    return !!this.shown;
  }

  /** Can this match show side colours? */
  allowed(w: World, human: number): boolean {
    return (this.able ??= human >= 0 && teamLayout(w, human).team);
  }

  /** Each frame: paint the palette if the setting (or the match) changed. Allocates nothing when it hasn't. */
  sync(w: World, human: number): void {
    const on = sideColors() && this.allowed(w, human);
    if (on === this.shown) return;
    this.shown = on;
    if (on) paintSides(teamLayout(w, human), human);
    else paintPlayers();
  }

  /** Y, or the team list's switch: flip the setting and say what shows now. */
  toggle(w: World, human: number, toast: (msg: string, color?: string) => void): void {
    if (!this.allowed(w, human)) {
      toast(human < 0 ? 'Side colours: not while watching' : 'Side colours: team matches only', '#9aa4c7');
      return;
    }
    const on = toggleSideColors();
    this.sync(w, human);
    toast(on ? 'Side colours' : 'Player colours', on ? SIDE_HEX.ally : '#ffffff');
  }
}
