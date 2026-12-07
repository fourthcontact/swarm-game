import { describe, expect, it } from 'vitest';
import { teamsLine, teamsList } from '../../src/ui/hud/teams';
import { arena } from '../helpers';

/** You (0) with 2, against 1 and 3. */
function teamWorld() {
  const w = arena(1, 800, 800);
  for (const f of [2, 3]) w.factions[f].active = true;
  w.setTeam(2, 0);
  w.setTeam(3, 1);
  return w;
}

describe('team list and banner names (#410)', () => {
  it('uses the colour names when there are no player names', () => {
    const w = teamWorld();
    expect(teamsLine(w, 0)).toContain('Cyan (you)');
    expect(teamsList(w, 0)).toContain('Lime ◆');
  });

  it('shows the players’ names, and escapes them', () => {
    const w = teamWorld();
    const names = (f: number) => ['Murktide', 'Gloamfang', '<b>Ash</b>', 'Rotmaw'][f];
    const line = teamsLine(w, 0, names);
    expect(line).toContain('Murktide (you)');
    expect(line).toContain('Gloamfang');
    expect(line).not.toContain('Magenta');
    const list = teamsList(w, 0, names);
    expect(list).toContain('&#60;b&#62;Ash&#60;/b&#62; ◆');
    expect(list).not.toContain('<b>Ash');
  });
});
