import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLOR_BLIND, colorBlind, colorSet, groundPatterns, pickColor, setColorBlind, setGroundPatterns, SETS, SIGHTS_OF, spread } from '../../src/game/colorBlind';
import { colorsVersion, FACTION_HEX, FACTION_NAMES, FACTION_RGB, SEAT_NAMES } from '../../src/content/factions';
import { setSideColors } from '../../src/game/sideColors';
import { SideColours } from '../../src/game/view/sides';
import { weaves } from '../../src/looks/stain';
import { BLOOM_RGB } from '../../src/render/bloom';
import { groundColors, setGroundColors } from '../../src/render/groundColors';
import { MATCH_HEX, MATCH_NAMES, MATCH_RGB, paintPlayers, SIDE_HEX } from '../../src/render/palette';
import { KEY_RGB } from '../../src/render/scene';
import { apart, apartFor, labOf, rgbOf } from '../../src/render/sight';
import { dealWeaves } from '../../src/render/weaves';
import { NEUTRAL } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { CLOSE, nameFor, troubles } from '../../src/ui/menu/colorsPage';
import { stubStorage } from '../storage';

/** These players, everyone for themselves unless `teams`. You have the first seat. */
const match = (ids: number[], teams = 0): MatchSetup => ({
  seed: 11, size: 'giant', terrain: 'none', events: 'off',
  players: ids.map((f, i) => ({ faction: f, team: teams ? i % teams : i, human: i === 0, ...(i ? { bot: { difficulty: 0, personality: 'rusher' as const } } : {}) })),
});
const USUAL = [...FACTION_HEX], USUAL_SIDES = { ...SIDE_HEX };
const twelve = Array.from({ length: 12 }, (_, f) => f);

afterEach(() => {
  for (const k of ['rg', 'by'] as const) setColorBlind(k), pickColor(0, null);
  setColorBlind('off');
  setGroundPatterns(false);
  setSideColors(false);
  paintPlayers();
  vi.unstubAllGlobals();
});

describe('color blindness (#456)', () => {
  it('measures color distance as CIEDE2000 does', () => {
    // from Sharma, Wu & Dalal's test pairs
    for (const [a, b, d] of [
      [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
      [[50, 2.5, 0], [73, 25, -18], 27.1492],
      [[50, -1, 2], [50, 0, 0], 2.3669],
      [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
      [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
    ] as [number[], number[], number][]) expect(apart(a, b)).toBeCloseTo(d, 3);
  });

  for (const k of ['rg', 'by'] as const)
    it(`keeps six players apart: ${k}`, () => {
      const hex = SETS[k].map((c) => c[0]), six = hex.slice(0, 6), eyes = SIGHTS_OF[k];
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < i; j++) expect(apartFor(six[i], six[j], [...eyes, 'normal']), `${i} and ${j}`).toBeGreaterThan(17);
        for (const s of eyes) {
          const l = labOf(rgbOf(six[i]), s);
          // on the dark ground, beside what isn't a player's, and when selected (halfway to white)
          expect(l[0]).toBeGreaterThan(42);
          for (const c of [BLOOM_RGB, KEY_RGB, rgbOf(FACTION_HEX[NEUTRAL])]) expect(apart(l, labOf(c, s)), `${i} on ${s}`).toBeGreaterThan(7);
          expect(apart(l, labOf(rgbOf(six[i]).map((v) => v + (255 - v) / 2), s))).toBeGreaterThan(5);
        }
      }
      expect(troubles(six, eyes)).toEqual([]);
      expect(new Set(hex).size).toBe(12);
      expect(new Set(SETS[k].map((c) => c[1])).size).toBe(12);
    });

  it('beats the usual colors for the eyes it is for', () => {
    const least = (hex: readonly string[], k: 'rg' | 'by') => Math.min(...hex.slice(0, 6).flatMap((a, i, all) => all.slice(0, i).map((b) => apartFor(a, b, SIGHTS_OF[k]))));
    for (const k of ['rg', 'by'] as const) expect(least(SETS[k].map((c) => c[0]), k)).toBeGreaterThan(2 * least(USUAL, k));
    // and so do the sides, which were already clear for red-green
    const trio = () => Math.min(...[[SIDE_HEX.you, SIDE_HEX.ally], [SIDE_HEX.you, SIDE_HEX.enemy], [SIDE_HEX.ally, SIDE_HEX.enemy]].map(([a, b]) => apartFor(a, b, SIGHTS_OF[k])));
    let k: 'rg' | 'by' = 'rg';
    expect(trio()).toBeGreaterThan(22);
    k = 'by';
    setColorBlind(k);
    expect(trio()).toBeGreaterThan(30);
  });

  it('is off until picked, changes every color table at once, and goes back', () => {
    const mem = stubStorage();
    expect(colorBlind()).toBe('off');
    expect(groundPatterns()).toBe(false);
    const rgb = MATCH_RGB[0], v = colorsVersion;
    setColorBlind('rg');
    expect(colorsVersion).toBeGreaterThan(v);
    expect(mem.get('swarm.colorBlind')).toBe('rg');
    paintPlayers();
    expect([FACTION_HEX[0], MATCH_HEX[0], MATCH_NAMES[0]]).toEqual(['#a5e1a5', '#a5e1a5', 'Mint']);
    expect(FACTION_RGB[0]).toEqual([0xa5, 0xe1, 0xa5]);
    // changed in place: whoever holds the table sees it
    expect(MATCH_RGB[0]).toBe(rgb);
    expect(FACTION_HEX[NEUTRAL]).toBe(USUAL[NEUTRAL]);
    // what a room calls a seat is the same on every peer
    expect(SEAT_NAMES[0]).toBe('Cyan');
    for (const k of COLOR_BLIND) setColorBlind(k);
    setColorBlind('off');
    paintPlayers();
    expect(FACTION_HEX).toEqual(USUAL);
    expect(MATCH_HEX).toEqual(USUAL);
    expect(SIDE_HEX).toEqual(USUAL_SIDES);
  });

  it('takes a color of your own, names it, warns about it, and keeps it per kind', () => {
    const mem = stubStorage();
    setColorBlind('rg');
    pickColor(2, ['#ffee30', nameFor('#ffee30', SETS.rg.filter((_, f) => f !== 2).map((c) => c[1]))]);
    expect(FACTION_HEX[2]).toBe('#ffee30');
    // yellow is taken, so not that
    expect(FACTION_NAMES[2]).not.toBe('Yellow');
    expect(new Set(FACTION_NAMES).size).toBe(FACTION_NAMES.length);
    expect(troubles(FACTION_HEX.slice(0, 6), SIGHTS_OF.rg)).toEqual([{ a: '#ffff28', b: '#ffee30' }]);
    expect(troubles(['#300008'], SIGHTS_OF.by)[0]).toEqual({ a: '#300008', b: null });
    expect(JSON.parse(mem.get('swarm.colorBlindPicks')!)).toEqual({ rg: { 2: ['#ffee30', FACTION_NAMES[2]] } });
    setColorBlind('by');
    expect(FACTION_HEX[2]).toBe(SETS.by[2][0]);
    setColorBlind('rg');
    expect(FACTION_HEX[2]).toBe('#ffee30');
    pickColor(2, null);
    expect(colorSet()).toEqual(SETS.rg);
    expect(CLOSE).toBeLessThan(17);
  });

  it('reads what an earlier visit saved, and nothing else', async () => {
    const mem = stubStorage();
    mem.set('swarm.colorBlind', 'by');
    mem.set('swarm.colorBlindPicks', JSON.stringify({ by: { 1: ['#123456', 'Navy'], 2: ['red', 'Red'], 3: ['#aabbcc', '<b>'], 9: ['#aabbcc', 'Late'] }, off: { 0: ['#000000', 'Black'] } }));
    vi.resetModules();
    const again = await import('../../src/game/colorBlind'), { FACTION_HEX: hex } = await import('../../src/content/factions');
    expect(hex[1]).toBe('#123456');
    expect(hex.slice(2, 12)).toEqual(SETS.by.slice(2).map((c) => c[0]));
    mem.set('swarm.colorBlindPicks', '{broken');
    vi.resetModules();
    expect((await import('../../src/game/colorBlind')).colorSet()).toEqual(SETS.by);
    expect(again.colorBlind()).toBe('by');
    vi.resetModules();
  });

  it('gives up to six players the six colors, whatever they picked in the lobby', () => {
    expect(spread([0, 7, 9])).toBeNull();
    setColorBlind('rg');
    expect(spread([0, 3, 5])).toBeNull();
    expect(spread(twelve)).toBeNull();
    const w = createWorld(match([7, 0, 9, 2, 11, 10])), s = new SideColours();
    s.sync(w, 7);
    const six = SETS.rg.slice(0, 6).map((c) => c[0]), shown = [7, 0, 9, 2, 11, 10].map((f) => MATCH_HEX[f]);
    expect([...shown].sort()).toEqual([...six].sort());
    expect(MATCH_HEX[0]).toBe(six[0]);
    expect(new Set(MATCH_HEX).size).toBe(NEUTRAL + 1);
    // the kind can change in the middle of a match
    setColorBlind('by');
    s.sync(w, 7);
    expect(MATCH_HEX[0]).toBe(SETS.by[0][0]);
    setColorBlind('off');
    s.sync(w, 7);
    expect(MATCH_HEX).toEqual(USUAL);
  });

  it('offers side colors in a free-for-all of any size, only with color blindness set', () => {
    const big = createWorld(match(twelve)), small = createWorld(match([0, 1, 2, 3, 4, 5]));
    const s = new SideColours(), t = new SideColours();
    setSideColors(true);
    s.sync(big, 0);
    expect(s.on).toBe(false);
    setColorBlind('by');
    s.sync(big, 0);
    expect(MATCH_HEX.slice(0, 12)).toEqual([SIDE_HEX.you, ...Array<string>(11).fill(SIDE_HEX.enemy)]);
    expect(new Set(MATCH_NAMES).size).toBe(MATCH_NAMES.length);
    t.sync(small, 0);
    expect(MATCH_HEX.slice(0, 6)).toEqual([SIDE_HEX.you, ...Array<string>(5).fill(SIDE_HEX.enemy)]);
    // Y goes back to the players' own colors, and says so
    const said: string[] = [];
    t.toggle(small, 0, (msg) => said.push(msg));
    expect(MATCH_HEX.slice(0, 6)).toEqual(SETS.by.slice(0, 6).map((c) => c[0]));
    expect(said).toEqual(['Player colours']);
    setColorBlind('off');
    expect(t.allowed(small, 0)).toBe(false);
    expect(new SideColours().allowed(big, -1)).toBe(false);
  });

  it('repeats a pattern only between colors that look far apart, past six players', () => {
    for (const k of ['rg', 'by'] as const) {
      const hex = SETS[k].map((c) => c[0]), eyes = SIGHTS_OF[k];
      /** the closest two colors in one pattern */
      const shared = (kinds: readonly number[]) => Math.min(...kinds.flatMap((a, i) => kinds.slice(0, i).flatMap((b, j) => (a === b ? [apartFor(hex[i], hex[j], eyes)] : []))));
      const kinds = dealWeaves(hex, eyes);
      expect(shared(kinds)).toBeGreaterThan(25);
      // dealt in seat order, two that look much the same would
      expect(shared(twelve.map((f) => f % 6))).toBeLessThan(16);
      expect([0, 1, 2, 3, 4, 5].map((p) => kinds.filter((q) => q === p).length)).toEqual([2, 2, 2, 2, 2, 2]);
      // seven: one repeat, and none for six
      expect(new Set(dealWeaves(hex.slice(0, 7), eyes)).size).toBe(6);
      expect(new Set(dealWeaves(hex.slice(0, 6), eyes)).size).toBe(6);
    }
    // colors of your own that look the same never share one, nor the two kinds of stripes
    const twins = dealWeaves(['#ffff28', '#c300e1', '#5050ff', '#c3a500', '#a5694b', '#a5e1a5', '#fffa30', '#c3c3ff'], SIGHTS_OF.rg);
    expect(new Set([`${twins[0]}`, `${twins[6]}`]).size).toBe(2);
    expect([twins[0], twins[6]].sort()).not.toEqual([1, 3]);
  });

  it('gives six players six patterns once asked, or one a side', () => {
    const w = createWorld(match([0, 1, 2, 3, 7, 9]));
    expect([...weaves(w, groundPatterns())].some((k) => k)).toBe(false);
    setGroundColors(false);
    setGroundPatterns(true);
    // patterns need the ground colored
    expect(groundColors()).toBe(true);
    expect([0, 1, 2, 3, 7, 9].map((f) => weaves(w, groundPatterns())[f]).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(weaves(w, true)[NEUTRAL]).toBe(0);
    const team = createWorld(match([0, 1, 2, 3], 2));
    setSideColors(true);
    new SideColours().sync(team, 0);
    expect([0, 1, 2, 3].map((f) => weaves(team, true)[f])).toEqual([1, 3, 2, 3]);
  });
});
