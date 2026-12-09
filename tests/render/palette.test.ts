import { afterEach, describe, expect, it } from 'vitest';
import { FACTION_HEX } from '../../src/content/factions';
import { setSideColors, sideColors, toggleSideColors } from '../../src/game/sideColors';
import { MATCH_HEX, MATCH_RGB, SIDE_HEX, paintMatch, paletteVersion, sidePalette } from '../../src/render/palette';
import { NEUTRAL } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { sidesSwitch } from '../../src/ui/hud/sides';
import { teamsList } from '../../src/ui/hud/teams';
import { stubStorage } from '../storage';

/** Twelve seats on a Giant map, in three teams of four: you (0) are on team 0 with 3, 6 and 9. */
const giant = (): MatchSetup => ({
  seed: 11,
  size: 'giant',
  terrain: 'none',
  events: 'off',
  players: Array.from({ length: 12 }, (_, f) => ({
    faction: f,
    team: f % 3,
    human: f === 0,
    ...(f ? { bot: { difficulty: 0, personality: 'rusher' as const } } : {}),
  })),
});

// put the palette back so other suites in this worker see player colours
afterEach(() => paintMatch([], -1, false));

describe('side colours (#410)', () => {
  it('is the player colours when off, or with no seat of yours', () => {
    const teamOf = [0, 1, 0, 1];
    expect(sidePalette(teamOf, 0, false)).toEqual([...FACTION_HEX]);
    expect(sidePalette(teamOf, -1, true)).toEqual([...FACTION_HEX]);
  });

  it('draws you, your allies and your enemies in three colours; neutral stays grey', () => {
    const w = createWorld(giant());
    const p = sidePalette(w.teamOf, 0, true);
    expect(p[0]).toBe(SIDE_HEX.you);
    for (const f of [3, 6, 9]) expect(p[f]).toBe(SIDE_HEX.ally);
    for (const f of [1, 2, 4, 5, 7, 8, 10, 11]) expect(p[f]).toBe(SIDE_HEX.enemy);
    expect(p[NEUTRAL]).toBe(FACTION_HEX[NEUTRAL]);
    // from another seat, the same factions change sides
    const q = sidePalette(w.teamOf, 1, true);
    expect([q[0], q[1], q[4]]).toEqual([SIDE_HEX.enemy, SIDE_HEX.you, SIDE_HEX.ally]);
  });

  it('paints the live match colours, and only rebuilds when something changed', () => {
    const w = createWorld(giant());
    paintMatch(w.teamOf, 0, true);
    const v = paletteVersion;
    expect(MATCH_HEX[3]).toBe(SIDE_HEX.ally);
    expect(MATCH_RGB[0]).toEqual([0xff, 0xf3, 0x5c]);
    paintMatch(w.teamOf, 0, true);
    expect(paletteVersion).toBe(v);
    paintMatch(w.teamOf, 0, false);
    expect(paletteVersion).toBe(v + 1);
    expect(MATCH_HEX).toEqual([...FACTION_HEX]);
    expect(MATCH_RGB[0]).toEqual([0x2d, 0xe2, 0xe6]);
  });

  it('colours the team list by side', () => {
    const w = createWorld(giant());
    paintMatch(w.teamOf, 0, true);
    const html = teamsList(w, 0);
    expect(html).toContain(`--c:${SIDE_HEX.ally}`);
    expect(html).toContain(`--c:${SIDE_HEX.enemy}`);
    expect(html).not.toContain(`--c:${FACTION_HEX[1]}`);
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
    expect(sideColors()).toBe(true);
    setSideColors(false);
    expect(mem.get('swarm.sideColors')).toBe('0');
  });
});

/*
 * Colour-blind check: simulate protanopia, deuteranopia and tritanopia
 * (Machado, Oliveira & Fernandes 2009, full severity) and measure the CIE76
 * distance in Lab between each pair of side colours, and from each to the
 * neutral grey. 20+ reads as clearly different at a glance.
 */
const CVD: Record<string, number[]> = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
function lab(m: number[], hex: string): number[] {
  const l = linear(hex);
  const [r, g, b] = [0, 1, 2].map((i) => Math.min(1, Math.max(0, m[3 * i] * l[0] + m[3 * i + 1] * l[1] + m[3 * i + 2] * l[2])));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('side colours stay apart with colour blindness (#410)', () => {
  const sides = [SIDE_HEX.you, SIDE_HEX.ally, SIDE_HEX.enemy];
  for (const [kind, m] of Object.entries(CVD)) {
    it(kind, () => {
      const l = sides.map((h) => lab(m, h));
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(dist(l[i], l[j]), `${sides[i]} vs ${sides[j]}`).toBeGreaterThan(30);
      const grey = lab(m, FACTION_HEX[NEUTRAL]);
      for (let i = 0; i < 3; i++) expect(dist(l[i], grey), `${sides[i]} vs neutral`).toBeGreaterThan(15);
    });
  }
});
