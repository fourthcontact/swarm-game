import { afterEach, expect, it, vi } from 'vitest';
import { InputController } from '../../src/input/controller';
import { Camera } from '../../src/render/camera';
import type { Renderer } from '../../src/render/renderer';

afterEach(() => vi.unstubAllGlobals());

it('Shift+Z splits once, and letting go of Shift first does not select everything (#456)', () => {
  const on: Record<string, (e: object) => void> = {};
  const listen = { addEventListener: (t: string, fn: (e: object) => void) => void (on[t] ??= fn) };
  const el = (): object => new Proxy({ style: {} } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => el()) });
  vi.stubGlobal('document', { createElement: el, createElementNS: el, body: el() });
  vi.stubGlobal('window', listen);
  const c = new InputController({ ...listen, style: {} } as unknown as HTMLCanvasElement, new Camera(), { dpr: 1 } as Renderer), got: string[] = [];
  Object.assign(c, { game: { selectHalf: () => got.push('half'), selectAll: () => got.push('all') } });
  const key = (shiftKey: boolean, repeat: boolean) => on.keydown({ key: shiftKey ? 'Z' : 'z', code: 'KeyZ', shiftKey, repeat, preventDefault() {} });
  key(true, false);
  key(true, true);
  key(false, true);
  expect(got).toEqual(['half']);
  key(false, false);
  expect(got).toEqual(['half', 'all']);
});
