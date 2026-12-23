import { afterEach, describe, expect, it } from 'vitest';
import type { GameView } from '../../src/game/view';
import { attuneChanges, attuneTargets } from '../../src/game/attuneTargets';
import { ATTUNE, NestType } from '../../src/sim/constants';
import type { World } from '../../src/sim/world';
import { attuneTarget } from '../../src/ui/hud/attune';
import { arena, nest } from '../helpers';

// The attune buttons (#461) show for the selection's nests of yours that can
// be retyped, with dots selected too: a box drag over your dots catches the
// nest under them (#534).

const was = { ...ATTUNE };
afterEach(() => void Object.assign(ATTUNE, was));

function view(w: World, nests: number[], units: number[] = [], spectating = false): GameView {
  return { world: w, human: 0, spectating, selection: { units: new Set(units), nests: new Set(nests) } } as unknown as GameView;
}

describe('attune buttons (#461, #534)', () => {
  const w = arena(1, 800, 400);
  const mine = nest(w, 0, 100, 100, { type: NestType.Forge });
  const other = nest(w, 0, 200, 100);
  const cap = nest(w, 0, 300, 100, { capital: true });
  const bastion = nest(w, 0, 400, 100, { type: NestType.Bastion });
  const theirs = nest(w, 1, 500, 100);

  it('show for one of your nests while attune is on, or the retype rule', () => {
    ATTUNE.on = true;
    expect(attuneTarget(view(w, [mine.id]))).toEqual([mine]);
    ATTUNE.on = false;
    expect(attuneTarget(view(w, [mine.id]))).toEqual([]);
    w.rules.retype = true;
    expect(attuneTarget(view(w, [mine.id]))).toEqual([mine]);
    delete w.rules.retype;
  });

  it('show for a box of dots and a nest, without a separate click on the nest', () => {
    ATTUNE.on = true;
    expect(attuneTarget(view(w, [mine.id], [3, 4, 5]))).toEqual([mine]);
  });

  it('take every retypable nest of yours in the box, and leave out capitals, Bastions and other players', () => {
    ATTUNE.on = true;
    expect(attuneTarget(view(w, [theirs.id, cap.id, other.id, bastion.id, mine.id], [3]))).toEqual([mine, other]);
    expect(attuneTarget(view(w, [cap.id, bastion.id, theirs.id]))).toEqual([]);
    expect(attuneTarget(view(w, [mine.id], [], true))).toEqual([]);
  });

  it('a button changes only the nests not already that type', () => {
    ATTUNE.on = true;
    const ts = attuneTargets(w, 0, [mine.id, other.id]);
    expect(attuneChanges(w, 0, ts, NestType.Forge)).toEqual([other]);
    expect(attuneChanges(w, 0, ts, NestType.Spire)).toEqual([mine, other]);
  });
});
