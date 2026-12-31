import { afterEach, describe, expect, it, vi } from 'vitest';

// Settings in pages (#456): nothing gets lost, and Escape goes back one step.
let mobile = false;
vi.mock('../../src/ui/common/mobile', () => ({ isMobile: () => mobile, UI_MODES: ['auto', 'mobile', 'desktop'], uiMode: () => 'auto', setUiMode: () => {} }));
const { onEscape, PAGE_HTML, PAGES } = await import('../../src/ui/menu/settings');

afterEach(() => {
  mobile = false;
  vi.unstubAllGlobals();
});

describe('settings pages (#456)', () => {
  it('has every setting, once', () => {
    for (mobile of [false, true]) {
      const all = PAGES.map((p) => PAGE_HTML[p as keyof typeof PAGE_HTML]()).join('');
      const found = [...all.matchAll(/data-(?:a|vol)="([\w-]+)"/g)].map((m) => m[1]).sort();
      expect(found).toEqual(['ambience', 'aq', 'cb', 'cb-owners', 'cb-reset', 'cb-sides', 'clouds', 'fx', 'ground', 'labels-rush', 'labels-tactical', 'master', 'mode', 'music', 'owners', 'patterns', 'rec', 'rec-clear', 'rec-dl', 'res', 'rift', 'rock', 'sfx', 'sides', 'theme', 'weak']);
      expect(all).toMatch(/class="relay-field"/);
    }
  });

  it('recommends names on hover for color blindness, with a mouse only', () => {
    expect(PAGE_HTML.Colors()).toMatch(/class="check mouse-only"><input type="checkbox" data-a="cb-owners"> Names on hover <span class="cb-rec">Recommended/);
  });

  it('says what a recording holds and that it stays here', () => {
    expect(PAGE_HTML.Advanced()).toMatch(/stays on this device[\s\S]*Nothing is uploaded/);
  });

  it('takes Escape before the match does, until it is let go', () => {
    // Node's EventTarget runs a target's listeners in the order they were added, so split them by phase as a page does.
    const capture = new EventTarget(), bubble = new EventTarget();
    const on = (c?: boolean) => (c ? capture : bubble);
    vi.stubGlobal('addEventListener', (t: string, f: () => void, c?: boolean) => on(c).addEventListener(t, f));
    vi.stubGlobal('removeEventListener', (t: string, f: () => void, c?: boolean) => on(c).removeEventListener(t, f));
    const heard: string[] = [];
    addEventListener('keydown', () => heard.push('match'));
    const key = (k: string) => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key: k });
      let stopped = false;
      e.stopImmediatePropagation = () => void (stopped = true);
      capture.dispatchEvent(e);
      if (!stopped) bubble.dispatchEvent(e);
    };
    const off = onEscape(() => heard.push('page'));
    key('Escape');
    key('a');
    expect(heard).toEqual(['page', 'match']);
    off();
    key('Escape');
    expect(heard).toEqual(['page', 'match', 'match']);
  });
});
