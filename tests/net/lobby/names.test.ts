import { describe, expect, it } from 'vitest';
import { playerCharacter } from '../../../src/game/character';
import { cleanName, isRoomName, MAX_PLAYER_NAME, parseLobby, playerName, uniqueName, type LobbyState } from '../../../src/net/lobby';
import { Rng } from '../../../src/sim/rng';
import { room } from '../../rig';

/** what each listed human shows as, by peer, in a room's state */
const shown = (s: LobbyState) => Object.fromEntries(s.rows.flatMap((r) => (r.k === 'human' ? [[r.peer, playerName(s, r)]] : [])));

// Players' own names in a room (#405).
describe('custom player names (#405)', () => {
  it('cleans a name: no control, format or zero-width characters, one space at a time, trimmed, capped', () => {
    expect(cleanName('  Dot   Queen  ')).toBe('Dot Queen');
    expect(cleanName('A\u0000B\u0007C\nD\tE')).toBe('ABC D E');
    // zero-width space, joiner, BOM, and a right-to-left override that would flip the text after it
    expect(cleanName('Z\u200bE\u200dR\ufeffO\u202eX')).toBe('ZEROX');
    expect(cleanName('\u200b \u200b')).toBe('');
    expect(Array.from(cleanName('x'.repeat(40)))).toHaveLength(MAX_PLAYER_NAME);
    // an emoji counts as one character, and is never cut in half
    expect(cleanName('🐜'.repeat(20))).toBe('🐜'.repeat(MAX_PLAYER_NAME));
    // decomposed letters come out composed; a tower of combining marks is cut to two
    expect(cleanName('Zoe\u0308')).toBe('Zoë');
    expect(cleanName('a\u0301\u0302\u0303\u0304\u0305')).toBe('a\u0301\u0302'.normalize('NFC'));
  });

  it('cleans to a fixed point: what the host sends, a guest takes as clean', () => {
    const rng = new Rng(405);
    const pool = ['a', 'Z', ' ', '\t', '​', '‮', '́', '̈', 'e', 'é', '\u{1f41c}', '\ud800', '\u0000', 'ß', 'ﬁ', '　', '한', 'ᄀ', 'ᅡ'];
    for (let n = 0; n < 2000; n++) {
      const raw = Array.from({ length: rng.int(30) }, () => pool[rng.int(pool.length)]).join('');
      const once = cleanName(raw);
      expect(cleanName(once)).toBe(once);
      if (once) expect(isRoomName(once)).toBe(true);
    }
  });

  it('makes a name unique with a number, ignoring case and accents, and stays within the limit', () => {
    expect(uniqueName('Ant', ['Bee'])).toBe('Ant');
    expect(uniqueName('Ant', ['ant'])).toBe('Ant 2');
    expect(uniqueName('Zoe', ['Zoë', 'zoe 2'])).toBe('Zoe 3');
    const long = 'L'.repeat(MAX_PLAYER_NAME);
    const out = uniqueName(long, [long]);
    expect(out).toBe(`${'L'.repeat(MAX_PLAYER_NAME - 2)} 2`);
    expect(cleanName(out)).toBe(out);
  });

  it('shows the name each player typed, cleaned and unique, to everyone in the room', () => {
    const rm = room();
    const h = rm.host({ name: '  Hive Mother ' });
    const a = rm.guest('A', { name: 'Skitter\u200b' });
    // B asks for A's name: the host adds a number
    const b = rm.guest('B', { name: 'skitter' });
    const c = rm.guest('C');
    const want = { H: 'Hive Mother', A: 'Skitter', B: 'skitter 2', C: playerCharacter((h.lobby.state.rows[c.lobby.mySeat] as { char: number }).char).name };
    expect(shown(h.lobby.state)).toEqual(want);
    expect(shown(a.lobby.state!)).toEqual(want);
    expect(shown(c.lobby.state!)).toEqual(want);
    // a new name, then none: back to the character's
    b.lobby.rename('  Brood   Mind ');
    expect(shown(a.lobby.state!).B).toBe('Brood Mind');
    b.lobby.rename('');
    const brow = h.lobby.state.rows[b.lobby.mySeat] as { char: number; name?: string };
    expect(brow.name).toBeUndefined();
    expect(shown(a.lobby.state!).B).toBe(playerCharacter(brow.char).name);
    // the host renames itself
    h.lobby.nameOwn('Queen');
    expect(shown(b.lobby.state!).H).toBe('Queen');
  });

  it('won’t let a typed name pass for another player’s character', () => {
    const rm = room();
    const h = rm.host();
    const hostChar = playerCharacter((h.lobby.state.rows[h.lobby.mySeat] as { char: number }).char).name;
    const a = rm.guest('A', { name: hostChar });
    expect(shown(h.lobby.state).A).toBe(`${hostChar} 2`);
    // and a character pick that reads like someone's typed name is refused
    a.lobby.rename('Gloam');
    const aRow = () => h.lobby.state.rows[a.lobby.mySeat] as { char: number };
    const before = aRow().char;
    let clash = 0;
    while (playerCharacter(clash).name === 'Gloam' || clash === before) clash++;
    h.lobby.nameOwn(playerCharacter(clash).name);
    a.lobby.pick(a.lobby.mySeat, 0, clash);
    expect(aRow().char).toBe(before);
  });

  it('gives a newcomer another character when theirs is someone’s, even behind a typed name, so names off never doubles one', () => {
    const rm = room();
    const h = rm.host({ char: 77, name: 'Hive' });
    // A comes in as the host's character: the host shows as Hive, but could show as that character any moment
    const a = rm.guest('A', { char: 77 });
    const charOf = (seat: number) => (h.lobby.state.rows[seat] as { char: number }).char;
    expect(playerCharacter(charOf(a.lobby.mySeat)).name).not.toBe(playerCharacter(77).name);
    h.lobby.setCustomNames(false);
    const names = Object.values(shown(h.lobby.state));
    expect(new Set(names).size).toBe(names.length);
  });

  it('reads names alike by case and accent for characters too, and keeps the colours for bots', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    const b = rm.guest('B');
    const aChar = () => (h.lobby.state.rows[a.lobby.mySeat] as { char: number }).char;
    let other = 0;
    while (playerCharacter(other).name === playerCharacter(aChar()).name) other++;
    // B types A's next character's name in lower case: A can't take that character now
    b.lobby.rename(playerCharacter(other).name.toLowerCase());
    const before = aChar();
    a.lobby.pick(a.lobby.mySeat, 0, other);
    expect(aChar()).toBe(before);
    // a colour is a bot's name in a match: nobody passes for one
    b.lobby.rename('crimson');
    expect(shown(h.lobby.state).B).toBe('crimson 2');
  });

  it('hears a rename lost while the host’s link was down, with the next hello', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    rm.drop('A', 'H');
    a.lobby.rename('Ant');
    expect(shown(h.lobby.state).A).not.toBe('Ant');
    rm.reconnect('A', 'H');
    expect(shown(h.lobby.state).A).toBe('Ant');
  });

  it('a guest takes a name with a character its browser may not know yet', () => {
    // a code point Unicode may assign later: the host's newer browser keeps it, an older guest must not refuse the room
    expect(isRoomName('Ant \u{1FAE9}')).toBe(true);
    expect(isRoomName('Ant \u{E0001}')).toBe(false);
    expect(isRoomName('A  nt')).toBe(false);
  });

  it('the host turns custom names off: everyone shows as their character, typed names are gone, and none can be set', () => {
    const rm = room();
    const h = rm.host({ name: 'Hive' });
    const a = rm.guest('A', { name: 'Ant' });
    expect(h.lobby.state.names).toBe(true);
    h.lobby.setCustomNames(false);
    const st = a.lobby.state!;
    expect(st.names).toBeUndefined();
    expect(st.rows.some((r) => r.k === 'human' && r.name !== undefined)).toBe(false);
    for (const r of st.rows) if (r.k === 'human') expect(playerName(st, r)).toBe(playerCharacter(r.char).name);
    // while off, a new name is ignored, and a newcomer's too
    a.lobby.rename('Sneaky');
    const b = rm.guest('B', { name: 'Also sneaky' });
    expect(h.lobby.state.rows.some((r) => r.k === 'human' && r.name !== undefined)).toBe(false);
    // on again: nothing comes back by itself, and names can be set again
    h.lobby.setCustomNames(true);
    expect(shown(b.lobby.state!).A).toBe(playerCharacter((h.lobby.state.rows[a.lobby.mySeat] as { char: number }).char).name);
    a.lobby.rename('Ant');
    expect(shown(b.lobby.state!).A).toBe('Ant');
  });

  it('keeps names out of a match under way: renames wait for the lobby', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A', { name: 'Ant' });
    rm.startNow(h);
    a.lobby.rename('Mid Match');
    expect(shown(h.lobby.state).A).toBe('Ant');
  });

  it('a guest refuses a room whose name the host didn’t clean, and takes one from before #405', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A', { name: 'Ant' });
    const st = structuredClone(h.lobby.state);
    expect(parseLobby(JSON.stringify(st))).not.toBeNull();
    const seat = st.rows.findIndex((r) => r.k === 'human' && r.peer === 'A');
    for (const bad of ['', ' Ant', 'A\u200bnt', 'x'.repeat(MAX_PLAYER_NAME + 1), 7]) {
      const s = structuredClone(st);
      (s.rows[seat] as { name?: unknown }).name = bad;
      expect(parseLobby(JSON.stringify(s))).toBeNull();
    }
    expect(parseLobby(JSON.stringify({ ...st, names: 'yes' }))).toBeNull();
    // a room from an older build: no setting, no names; it reads as names off
    const old = structuredClone(st) as Partial<LobbyState>;
    delete old.names;
    old.rows = old.rows!.map((r) => (r.k === 'human' ? (({ name: _, ...rest }) => rest)(r) : r));
    const parsed = parseLobby(JSON.stringify(old))!;
    expect(parsed.names).toBeUndefined();
  });
});
