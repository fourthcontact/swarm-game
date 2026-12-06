import { describe, expect, it } from 'vitest';
import { newRun } from '../../src/campaign/run';
import { CARD_MAPS, artFor } from '../../src/ui/campaign/fx/art';
import { cardMap } from '../../src/ui/campaign/fx/battleMap';
import { DEFAULT_ICONS, iconStyle, nodeRadius } from '../../src/ui/campaign/fx/icons';

const run = newRun('fx-split', 0, 'swarm', 0, 'hard');
const battle = run.nodes.find((n) => n.kind === 'conquest')!;

describe('run map art (#335)', () => {
  it('draws sigils unless ?runicons= picks another style', () => {
    expect(DEFAULT_ICONS).toBe('sigil');
    expect(iconStyle()).toBe(DEFAULT_ICONS);
  });

  it('gives map-art styles a bigger disc, and the finale the biggest', () => {
    expect(nodeRadius(battle, 'minimap')).toBeGreaterThan(nodeRadius(battle, 'sigil'));
    expect(nodeRadius(battle, 'sigil')).toBeGreaterThan(nodeRadius(battle, 'glyph'));
    expect(nodeRadius(run.nodes[run.heart], 'sigil')).toBe(17);
  });

  it('caches rival colours and card maps per battle seed', () => {
    const a = artFor(run, battle);
    expect(artFor(run, battle)).toBe(a);
    const m = cardMap(run, battle);
    expect(CARD_MAPS.get(`${battle.seed}`)).toBe(m);
    expect(cardMap(run, battle)).toBe(m);
  });
});
