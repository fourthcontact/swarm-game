import { describe, expect, it } from 'vitest';

// The folder regroup (#341): src/ui/ holds only folders, so each screen sits with the
// screens it belongs to. Lazy globs list the files without loading them.
describe('src/ui layout (#341)', () => {
  it('has no loose files at the top level', () => {
    expect(Object.keys(import.meta.glob('../../src/ui/*.{ts,css}'))).toEqual([]);
  });

  it('keeps campaign screens, shared helpers and dev scenes in their folders', () => {
    const at = (dir: string) => Object.keys(import.meta.glob('../../src/ui/*/*.ts')).filter((p) => p.startsWith(`../../src/ui/${dir}/`));
    expect(at('campaign')).toEqual(expect.arrayContaining(['../../src/ui/campaign/rewardpick.ts', '../../src/ui/campaign/mapcam.ts']));
    expect(at('common')).toEqual(expect.arrayContaining(['../../src/ui/common/cover.ts', '../../src/ui/common/nesticon.ts']));
    expect(at('dev')).toEqual(expect.arrayContaining(['../../src/ui/dev/playtest.ts', '../../src/ui/dev/mapGrid.ts']));
  });
});
