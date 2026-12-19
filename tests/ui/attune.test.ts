import { afterEach, describe, expect, it } from 'vitest';
import type { GameView } from '../../src/game/view';
import { ATTUNE, NestType } from '../../src/sim/constants';
import type { World } from '../../src/sim/world';
import { attuneTarget } from '../../src/ui/hud/attune';
import { arena, nest } from '../helpers';

// The attune buttons (#461) show for exactly one of your nests, selected alone.

const was = { ...ATTUNE };
afterEach(() => void Object.assign(ATTUNE, was));

function view(w: World, nests: number[], units: number[] = [], spectating = false): GameView {
  return { world: w, human: 0, spectating, selection: { units: new Set(units), nests: new Set(nests) } } as unknown as GameView;
}

describe('attune buttons (#461)', () => {
  const w = arena(1, 800, 400);
  const mine = nest(w, 0, 100, 100, { type: NestType.Forge });
  const other = nest(w, 0, 200, 100);
  const cap = nest(w, 0, 300, 100, { capital: true });
  const bastion = nest(w, 0, 400, 100, { type: NestType.Bastion });
  const theirs = nest(w, 1, 500, 100);

  it('show for one of your nests, selected alone, while attune is on', () => {
    ATTUNE.on = true;
    expect(attuneTarget(view(w, [mine.id]))).toBe(mine);
    ATTUNE.on = false;
    expect(attuneTarget(view(w, [mine.id]))).toBeNull();
  });

  it('hide for two nests, nests with dots, a capital, a Bastion, an enemy nest, and a spectator', () => {
    ATTUNE.on = true;
    expect(attuneTarget(view(w, [mine.id, other.id]))).toBeNull();
    expect(attuneTarget(view(w, [mine.id], [3]))).toBeNull();
    expect(attuneTarget(view(w, [cap.id]))).toBeNull();
    expect(attuneTarget(view(w, [bastion.id]))).toBeNull();
    expect(attuneTarget(view(w, [theirs.id]))).toBeNull();
    expect(attuneTarget(view(w, [mine.id], [], true))).toBeNull();
  });
});
