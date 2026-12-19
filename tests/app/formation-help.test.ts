import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORMATION } from '../../src/sim/constants';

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
});
