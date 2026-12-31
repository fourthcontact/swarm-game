import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchRules } from '../../src/game/matchSetup';
import { setGroupLabels } from '../../src/game/groups/setting';
import { FORMATION } from '../../src/sim/constants';
import { ruleset } from '../../src/sim/rules';

// The controls help names the plain-move inputs while formation moves are on (#505).
let mobile = false;
vi.mock('../../src/ui/common/mobile', () => ({ isMobile: () => mobile }));
const { controlsHtml } = await import('../../src/ui/menu/controls');

const ON = FORMATION.on;
afterEach(() => {
  FORMATION.on = ON;
  mobile = false;
});

describe('controls help (#505)', () => {
  it('says nothing about formations while they are off', () => {
    FORMATION.on = false;
    expect(controlsHtml()).not.toMatch(/formation/);
    mobile = true;
    expect(controlsHtml()).not.toMatch(/formation/);
  });

  it('desktop: Ctrl / Alt + right-click; touch: double tap', () => {
    FORMATION.on = true;
    expect(controlsHtml()).toMatch(/Ctrl \/ Alt \+ right-click<\/dt><dd>Send dots in a plain move/);
    mobile = true;
    const touch = controlsHtml();
    expect(touch).toMatch(/Double tap<\/dt>/);
    expect(touch).not.toMatch(/right-click<\/dt><dd>Send dots in a plain/);
  });

  it('follows the match (#520): a Rush match has no formations to skip', () => {
    FORMATION.on = true;
    expect(controlsHtml(false)).not.toMatch(/formation/);
    expect(controlsHtml(true)).toMatch(/plain move/);
  });

  it('explains group labels where they are on, and their controls in both games (#456)', () => {
    const [tactical, rush] = (['tactical', 'rush'] as const).map((m) => ruleset(m));
    for (mobile of [false, true]) {
      for (const r of [tactical, rush]) {
        expect(controlsHtml(true, r)).toMatch(/Group labels/);
        expect(controlsHtml(true, r)).toMatch(/moves only the dots/);
        expect(controlsHtml(true, r)).not.toMatch(/empty ground/);
      }
      setGroupLabels('rush', false);
      expect(controlsHtml(true, rush)).not.toMatch(/Group labels/);
      expect(controlsHtml(true, rush)).toMatch(/moves only the dots/);
      expect(controlsHtml(true, tactical)).toMatch(/Group labels/);
      setGroupLabels('rush', true);
      // a tutorial mission has neither
      expect(controlsHtml(true, tactical, true)).not.toMatch(/Group labels|moves only the dots/);
    }
  });

  it('names walls, retype and Convert in a match that has them, and from the menu (#456)', () => {
    for (mobile of [false, true]) {
      for (const html of [controlsHtml(), controlsHtml(true, matchRules('tactical', 'hold'))]) for (const word of [/Walls/, /Retype/, /Convert/]) expect(html).toMatch(word);
      // Rush, and the campaign's Tactical
      for (const name of ['rush', 'tactical'] as const) expect(controlsHtml(true, ruleset(name))).not.toMatch(/Walls|Retype|Convert/);
    }
  });
});
