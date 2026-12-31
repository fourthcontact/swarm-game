import { afterEach, describe, expect, it } from 'vitest';
import { FACTION_HEX, FACTION_NAMES } from '../../src/content/factions';
import { setSideColors, sideColors, toggleSideColors } from '../../src/game/sideColors';
import { SideColours } from '../../src/game/view/sides';
import { BLOOM_RGB } from '../../src/render/bloom';
import { MATCH_HEX, MATCH_NAMES, MATCH_RGB, SIDE_HEX, nameOf, namedYou, paintPlayers, paintSides, paletteVersion, setRoomNames, sidePalette, sidesShown } from '../../src/render/palette';
import { BOON_RGB, KEY_RGB } from '../../src/render/scene';
import { NEUTRAL } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { sidesSwitch } from '../../src/ui/hud/sides';
import { teamLayout, teamName, teamsList } from '../../src/ui/hud/teams';
import { stubStorage } from '../storage';

/** Twelve seats on a Giant map: three teams of four (you, 0, with 3, 6 and 9), or everyone alone. */
const giant = (teams = true): MatchSetup => ({
  seed: 11,
  size: 'giant',
  terrain: 'none',
  events: 'off',
  players: Array.from({ length: 12 }, (_, f) => ({
    faction: f,
    team: teams ? f % 3 : f,
    human: f === 0,
    ...(f ? { bot: { difficulty: 0, personality: 'rusher' as const } } : {}),
  })),
});

// put the palette back so other suites in this worker see player colours
afterEach(() => {
  paintPlayers();
  setRoomNames(null);
});

describe('side colours (#410)', () => {
  it('draws you, your allies and your enemies in three colours, and names them by side', () => {
    const w = createWorld(giant());
    const { hex, names } = sidePalette(teamLayout(w, 0), 0);
    expect(hex[0]).toBe(SIDE_HEX.you);
    for (const f of [3, 6, 9]) expect(hex[f]).toBe(SIDE_HEX.ally);
    for (const f of [1, 2, 4, 5, 7, 8, 10, 11]) expect(hex[f]).toBe(SIDE_HEX.enemy);
    expect(hex[NEUTRAL]).toBe(FACTION_HEX[NEUTRAL]);
    expect(names[0]).toBe('You');
    expect([3, 6, 9].map((f) => names[f])).toEqual(['Ally 1', 'Ally 2', 'Ally 3']);
    // two enemy teams: their letter in the name
    expect([1, 4, 2, 5].map((f) => names[f])).toEqual(['Enemy B1', 'Enemy B2', 'Enemy C1', 'Enemy C2']);
    expect(names[NEUTRAL]).toBe(FACTION_NAMES[NEUTRAL]);
  });

  it('leaves out the letter with one enemy team', () => {
    const s = giant();
    s.players = s.players.slice(0, 4).map((p) => ({ ...p, team: p.faction % 2 }));
    const w = createWorld(s);
    expect(sidePalette(teamLayout(w, 0), 0).names.slice(0, 4)).toEqual(['You', 'Enemy 1', 'Ally 1', 'Enemy 2']);
  });

  it('paints the live colours and names, and goes back to player colours', () => {
    const w = createWorld(giant());
    paintSides(teamLayout(w, 0), 0);
    expect(sidesShown).toBe(true);
    expect(MATCH_HEX[3]).toBe(SIDE_HEX.ally);
    expect(MATCH_NAMES[3]).toBe('Ally 1');
    expect(MATCH_RGB[0]).toEqual([0xb9, 0x56, 0xfb]);
    paintPlayers();
    expect(sidesShown).toBe(false);
    expect(MATCH_HEX).toEqual([...FACTION_HEX]);
    expect(MATCH_NAMES).toEqual([...FACTION_NAMES]);
    expect(MATCH_RGB[0]).toEqual([0x2d, 0xe2, 0xe6]);
    // already showing player colours: nothing to repaint
    const v = paletteVersion;
    paintPlayers();
    expect(paletteVersion).toBe(v);
  });

  it('shows only in a team match with you in it, and repaints only when the setting changes', () => {
    stubStorage();
    setSideColors(true);
    const team = createWorld(giant());
    const s = new SideColours();
    s.sync(team, 0);
    expect(MATCH_HEX[0]).toBe(SIDE_HEX.you);
    const v = paletteVersion;
    s.sync(team, 0);
    expect(paletteVersion).toBe(v);
    setSideColors(false);
    s.sync(team, 0);
    expect(MATCH_HEX[0]).toBe(FACTION_HEX[0]);

    // free-for-all: every rival is an enemy, so it stays off, and Y says why
    setSideColors(true);
    const ffa = createWorld(giant(false));
    const f = new SideColours();
    const toasts: string[] = [];
    f.sync(ffa, 0);
    expect(MATCH_HEX[0]).toBe(FACTION_HEX[0]);
    f.toggle(ffa, 0, (m) => toasts.push(m));
    expect(toasts).toEqual(['Side colours: team matches, or with color blindness set']);
    expect(sideColors()).toBe(true);
    // nor with no seat (watching), and Y says that instead
    const watch = new SideColours();
    expect(watch.allowed(team, -1)).toBe(false);
    watch.toggle(team, -1, (m) => toasts.push(m));
    expect(toasts.at(-1)).toBe('Side colours: not while watching');
    expect(watch.on).toBe(false);
  });

  it('toggles on Y and says so', () => {
    stubStorage();
    setSideColors(false);
    const w = createWorld(giant());
    const s = new SideColours();
    const toasts: string[] = [];
    s.toggle(w, 0, (m) => toasts.push(m));
    expect(MATCH_HEX[3]).toBe(SIDE_HEX.ally);
    s.toggle(w, 0, (m) => toasts.push(m));
    expect(MATCH_HEX[3]).toBe(FACTION_HEX[3]);
    expect(toasts).toEqual(['Side colours', 'Player colours']);
  });

  it('labels the team list and team names by side', () => {
    const w = createWorld(giant());
    paintSides(teamLayout(w, 0), 0);
    const html = teamsList(w, 0);
    expect(html).toContain(`--c:${SIDE_HEX.ally}`);
    expect(html).toContain(`--c:${SIDE_HEX.enemy}`);
    expect(html).toContain('>You<');
    expect(html).not.toContain('(you)');
    expect(html).not.toContain('Magenta');
    // an enemy team goes by its letter, not a list of "Enemy B1 + …"
    expect(teamName(w, 0, 1)).toEqual({ name: 'Team B', plural: false });
    paintPlayers();
    expect(teamName(w, 0, 1).name).toBe('Magenta + Violet + Yellow + Ice');
  });

  it('names room players by the room, whatever the colours, and keeps their (you)', () => {
    const w = createWorld(giant());
    paintSides(teamLayout(w, 0), 0);
    expect(nameOf(1)).toBe('Enemy B1');
    expect(namedYou()).toBe(true);
    expect(teamsList(w, 0)).not.toContain('(you)');
    setRoomNames((f) => (f === 0 ? 'Ada' : `Bot ${f}`));
    expect(nameOf(1)).toBe('Bot 1');
    expect(namedYou()).toBe(false);
    expect(teamsList(w, 0)).toContain('Ada (you)');
  });

  it('marks the switch on or off', () => {
    expect(sidesSwitch(true)).toContain('sides-switch on');
    expect(sidesSwitch(true)).toContain('aria-pressed="true"');
    expect(sidesSwitch(false)).not.toContain('sides-switch on');
  });

  it('keeps the setting per device, off until turned on', () => {
    const mem = stubStorage();
    setSideColors(false);
    expect(sideColors()).toBe(false);
    expect(toggleSideColors()).toBe(true);
    expect(mem.get('swarm.sideColors')).toBe('1');
    setSideColors(false);
    expect(mem.get('swarm.sideColors')).toBe('0');
  });
});

/*
 * Colour-blind check: simulate protanopia, deuteranopia and tritanopia
 * (Machado, Oliveira & Fernandes 2009, full severity) and measure the CIE76
 * distance in Lab. 20+ reads as clearly different at a glance.
 */
const CVD: Record<string, number[]> = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function lab(m: number[], rgb: readonly number[]): number[] {
  const l = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = [0, 1, 2].map((i) => Math.min(1, Math.max(0, m[3 * i] * l[0] + m[3 * i + 1] * l[1] + m[3 * i + 2] * l[2])));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('side colours stay apart with colour blindness (#410)', () => {
  const sides = [SIDE_HEX.you, SIDE_HEX.ally, SIDE_HEX.enemy].map(rgbOf);
  /** colours with a fixed meaning that sit beside dots: wild swarms, key nests, neutral guards, boon drops */
  const fixed: Record<string, readonly number[]> = { bloom: BLOOM_RGB, key: KEY_RGB, neutral: rgbOf(FACTION_HEX[NEUTRAL]), boon: BOON_RGB };
  for (const [kind, m] of Object.entries(CVD)) {
    it(kind, () => {
      const l = sides.map((c) => lab(m, c));
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(dist(l[i], l[j]), `side ${i} vs ${j}`).toBeGreaterThan(30);
      for (const [name, c] of Object.entries(fixed)) for (let i = 0; i < 3; i++) expect(dist(l[i], lab(m, c)), `side ${i} vs ${name}`).toBeGreaterThan(18);
      // your selected dots mix halfway toward white (scene.ts SELECT_MIX): that has to show
      const lit = sides[0].map((v) => v + (255 - v) * 0.5);
      expect(dist(l[0], lab(m, lit)), 'your selection').toBeGreaterThan(20);
    });
  }
});
