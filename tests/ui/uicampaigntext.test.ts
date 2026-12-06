import { describe, expect, it } from 'vitest';
import { REWARDS } from '../../src/campaign/rewards';
import { newRun } from '../../src/campaign/run';
import { TRAITS } from '../../src/campaign/warlords';
import { Kind } from '../../src/sim/constants';
import { esc } from '../../src/ui/common/dom';
import { KIND_GLYPH, broods, lordItem, lordText, strainText } from '../../src/ui/campaign/text';

describe('campaign screen text (#333)', () => {
  it('has a glyph for each brood kind', () => {
    for (const k of [Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift]) expect(KIND_GLYPH[k]).toBeTruthy();
  });

  it('names strains after the separator, or gives nothing', () => {
    const run = newRun('text', 0, 'swarm', 0);
    const b = { ...run.broods[0], strains: [] as string[] };
    expect(strainText(b, ', ')).toBe('');
    b.strains = [REWARDS[0].id, 'gone'];
    expect(strainText(b, ' · ')).toBe(` · ${REWARDS[0].name} + gone`);
  });

  it('draws one chip per brood, marking wounded ones', () => {
    const run = newRun('text', 0, 'swarm', 0);
    run.broods[0] = { ...run.broods[0], wounded: 2 };
    const html = broods(run);
    expect(html.match(/class="brood-chip/g)!.length).toBe(run.broods.length);
    expect(html.match(/brood-chip hurt/g)!.length).toBe(1);
  });

  it("tells a warlord's fate, and nothing when none changed", () => {
    const run = newRun('text', 0, 'swarm', 0);
    const w = run.warlords![0];
    expect(lordItem(run, { id: 0, what: 'broken' })).toContain(`Trophy: <b>${esc(TRAITS[w.trait].trophy.name)}</b>`);
    expect(lordItem(run, { id: 0, what: 'eaten' })).toContain('stronghold');
    expect(lordText(run, { fresh: [], events: [], biomass: 0, warlords: [] })).toBe('');
    expect(lordText(run, { fresh: [], events: [], biomass: 0, warlords: [{ id: 0, what: 'eaten' }] })).toMatch(/^<ul class="brood-events warlord-events"><li>/);
  });
});
