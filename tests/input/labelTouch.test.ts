import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameView } from '../../src/game/view';
import { InputController } from '../../src/input/controller';
import { Selection } from '../../src/input/selection';
import { Camera } from '../../src/render/camera';
import type { Renderer } from '../../src/render/renderer';
import { Kind } from '../../src/sim/constants';
import { spawnUnit } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Fingers on group labels (?groups, #456): what an ally's flag, a long press and a nest take first.

/** The controller over a 1000 x 800 map at 1 px a unit, with a label everywhere, and what reached the game. */
function rig(flag = false) {
  const on: Record<string, (e: object) => void> = {};
  const listen = (from: string) => ({ addEventListener: (t: string, fn: (e: object) => void) => void (on[from + t] ??= fn) });
  const el = (): object => new Proxy({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => el()) });
  vi.stubGlobal('document', { createElement: el, createElementNS: el, body: el() });
  vi.stubGlobal('window', listen(''));
  vi.stubGlobal('innerWidth', 1000);
  vi.stubGlobal('innerHeight', 800);
  const camera = new Camera();
  camera.setMap(1000, 800);
  camera.setView(1000, 800);
  camera.focus(500, 400, 1);
  const gone: number[] = [];
  const got: string[] = [], w = arena(1, 1000, 800), selection = new Selection();
  const say = (s: string, r?: unknown) => () => (got.push(s), r);
  const groups = { press: say('press', true), move: () => true, up: say('label', true), drop() {}, letGo: say('letGo'), release: () => (gone.push(...selection.units), selection.clear()), regrab: () => gone.length > 0 && (selection.set(gone.splice(0), [], false), true), onNest: (x: number, y: number, reach: number) => Math.hypot(x - 300, y - 300) <= Math.max(26, reach) };
  const game = {
    world: w, selection, human: 0, groups, canPing: true, canAnswer: true, aim: null, warp: { active: false, click: () => false }, walls: { armed: false, ring: () => false, guardAt: () => false }, convert: null,
    pings: { answerableAt: () => (flag ? 3 : -1), pointer: null },
    ackFlag: say('ack', true), ping: say('ping'), hasOwnUnitsNear: () => true, nestAt: () => null,
    commandAt: (x: number, y: number, loose: boolean) => void got.push(`${loose ? 'loose' : 'order'} ${x},${y} x${selection.units.size}`),
    selectAt: (x: number, y: number) => void got.push(`select ${x},${y}`),
  };
  const canvas = { ...listen('canvas:'), style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) };
  const c = new InputController(canvas as unknown as HTMLCanvasElement, camera, { dpr: 1 } as Renderer);
  Object.assign(c, { game: game as unknown as GameView, enabled: true });
  const at = (x: number, y: number) => {
    const [sx, sy] = camera.toScreen(x, y);
    return { pointerId: 1, pointerType: 'touch', button: 0, buttons: 1, clientX: sx, clientY: sy, preventDefault() {} };
  };
  return { c, w, got, selection, groups, down: (x: number, y: number) => on['canvas:pointerdown'](at(x, y)), up: (x: number, y: number) => on.pointerup(at(x, y)) };
}

describe('a finger on a group label (#456)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("answers an ally's flag lying over it", () => {
    const { got, groups, down, up } = rig(true);
    groups.up = () => false;
    down(500, 400);
    up(500, 400);
    expect(got).toEqual(['ack']);
  });

  it('opens the flag wheel when held still, and then selects nothing', () => {
    const { c, got, down, up } = rig();
    const t = performance.now(), now = vi.spyOn(performance, 'now').mockReturnValue(t);
    down(500, 400);
    now.mockReturnValue(t + 1000);
    c.update(0.016);
    up(500, 400);
    expect(got).toEqual(['press', 'letGo', 'ping']);
  });

  it('selects the nest when tapped on it, and the dots beside it when tapped on those', () => {
    const { w, got, groups, down, up } = rig();
    groups.press = groups.up = () => false;
    nest(w, 0, 300, 300);
    spawnUnit(w, 0, Kind.Dot, 345, 300, 345, 300, 0);
    down(310, 300);
    up(310, 300);
    down(345, 300);
    up(345, 300);
    expect(got).toEqual(['select 300,300', 'select 345,300']);
  });

  it('orders with a tap, lets go, and still re-sends loose on a double tap', () => {
    const { got, groups, selection, down, up } = rig();
    groups.press = groups.up = () => false;
    selection.set([1, 2, 3], [], false);
    down(500, 400);
    up(500, 400);
    expect(selection.empty).toBe(true);
    down(500, 400);
    up(500, 400);
    expect(got).toEqual(['order 500,400 x3', 'loose 500,400 x3']);
    expect(selection.empty).toBe(true);
  });
});
