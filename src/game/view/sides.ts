/**
 * Side colours in a match (#410 trial): whether they show, and Y to switch.
 * Only in a team match where you hold a seat: in free-for-all every rival is
 * an enemy, so three colours would only hide who is who. With colour blindness
 * set, any match may (#456): past six players their colours can't be told apart
 * anyway, and below that a switch that did nothing looked broken.
 */
import { colorsVersion } from '../../content/factions';
import { paintPlayers, paintSides, SIDE_HEX } from '../../render/palette';
import type { World } from '../../sim/world';
import { teamLayout } from '../../ui/hud/teams';
import { NEUTRAL } from '../../sim/constants';
import { colorBlind, spread } from '../colorBlind';
import { sideColors, toggleSideColors } from '../sideColors';

export class SideColours {
  /** what the palette shows now; null until the first sync */
  private shown: boolean | null = null;
  /** a team match with you in it: worked out once, teams don't change */
  private able: boolean | null = null;
  /** the players' ids; and whose colour each takes, worked out again when the colours change */
  private ids: number[] = [];
  private as: number[] | null = null;
  private version = -1;

  /** Side colours show now. */
  get on(): boolean {
    return !!this.shown;
  }

  /** Can this match show side colours? */
  allowed(w: World, human: number): boolean {
    if (this.able === null) {
      this.able = human >= 0 && teamLayout(w, human).team;
      this.ids = w.factions.filter((f) => f.active && f.id !== NEUTRAL).map((f) => f.id);
    }
    return this.able || (human >= 0 && colorBlind() !== 'off');
  }

  /** Each frame: paint the palette if the setting (or the match) changed. Allocates nothing when it hasn't. */
  sync(w: World, human: number): void {
    const on = this.allowed(w, human) && sideColors();
    if (on === this.shown && this.version === colorsVersion) return;
    this.shown = on;
    this.version = colorsVersion;
    this.as = spread(this.ids);
    if (on) paintSides(teamLayout(w, human), human);
    else paintPlayers(this.as);
  }

  /** Y, or the team list's switch: flip the setting and say what shows now. */
  toggle(w: World, human: number, toast: (msg: string, color?: string) => void): void {
    if (!this.allowed(w, human)) {
      toast(human < 0 ? 'Side colours: not while watching' : 'Side colours: team matches, or with color blindness set', '#9aa4c7');
      return;
    }
    const on = toggleSideColors();
    this.sync(w, human);
    toast(on ? 'Side colours' : 'Player colours', on ? SIDE_HEX.ally : '#ffffff');
  }
}
