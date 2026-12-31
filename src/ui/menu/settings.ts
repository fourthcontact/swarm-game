import type { AudioEngine, VolumeKind } from '../../audio/engine';
import { THEMES } from '../../audio/music/themes';
import { clearRecordings, countRecordings, downloadRecordings, recordingEnabled, setRecordingEnabled } from '../../game/replay/store';
import { relayOnly, setRelayOnly, TURN_URL } from '../../net/transport/ice';
import { isMobile, setUiMode, UI_MODES, uiMode, type UiMode } from '../common/mobile';
import { RIFT_STYLES, riftStyle, ROCK_STYLES, rockStyle, setRiftStyle, setRockStyle, type RiftStyle, type RockStyle } from '../../render/rockStyle';
import { groundColors, offered, setGroundColors } from '../../render/groundColors';
import { RESOLUTIONS, resolution, setResolution, type Resolution } from '../../render/resolution';
import { AUDIO_QUALITIES, type AudioQuality } from '../../audio/quality';
import { el, onDispose } from '../common/dom';
import { CLOUD_LEVELS, cloudLevel, setCloudLevel, type CloudLevel } from '../../game/clouds';
import { EFFECTS, effectsPick, setEffects, type EffectsPick } from '../../game/battleEffects';
import { setSideColors, sideColors } from '../../game/sideColors';
import { ownerNames, setOwnerNames } from '../../game/ownerNames';
import { setWeakSpots, weakSpots } from '../../game/weakSpots';
import { groupLabels, setGroupLabels } from '../../game/groups/setting';
import { RULESET_NAMES } from '../../sim/rules';
import { RULESET_LABEL, rulesGlyph } from '../common/rulesSeg';
import { KIND_ICON } from '../hud/cards';
import { colorsHtml, wireColors } from './colorsPage';
import { sideSwatches } from '../hud/sides';

const MODE_LABEL: Record<UiMode, string> = { auto: 'Auto', mobile: 'Mobile', desktop: 'Desktop' };
const RES_LABEL: Record<Resolution, string> = { sharp: 'Sharp', balanced: 'Balanced', fast: 'Fast' };
const ROCK_LABEL: Record<RockStyle, string> = { ledges: 'Ledges', facets: 'Facets', plain: 'Plain' };
const RIFT_LABEL: Record<RiftStyle, string> = { lava: 'Lava', classic: 'Classic' };
const CLOUD_LABEL: Record<CloudLevel, string> = { off: 'Off', thin: 'Thin', full: 'Full' };
const FX_LABEL: Record<EffectsPick, string> = { auto: 'Auto', full: 'Full', low: 'Low' };
const AQ_LABEL: Record<AudioQuality, string> = { auto: 'Auto', high: 'High', low: 'Low' };

/** The pages of Settings (#456). Controls is the pause menu's only: the main menu has How to play. */
export type SettingsPage = 'Game' | 'Colors' | 'Display' | 'Sound' | 'Advanced' | 'Controls';
export const PAGES: readonly SettingsPage[] = ['Game', 'Colors', 'Display', 'Sound', 'Advanced'];

const ICON: Record<SettingsPage, string> = {
  Game: '<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',
  Colors: '<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  Display: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  Sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',
  Advanced: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  Controls: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>',
};

const seg = <T extends string>(a: string, all: readonly T[], label: Record<T, string>): string =>
  `<div class="seg" data-a="${a}">${all.map((v) => `<button data-v="${v}">${label[v]}</button>`).join('')}</div>`;

const vol = (k: VolumeKind, label: string): string => `<label class="vol"><span>${label}</span><input type="range" min="0" max="100" data-vol="${k}"></label>`;

/** What each page says. Controls comes from the match. */
export const PAGE_HTML: Record<Exclude<SettingsPage, 'Controls'>, () => string> = {
  Game: () => `
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${KIND_ICON[0]}24 ${KIND_ICON[1]}8</span></h3>
    <div class="row">${RULESET_NAMES.map((r) => `<label class="check"><input type="checkbox" data-a="labels-${r}"> ${rulesGlyph(r)} ${RULESET_LABEL[r]}</label>`).join('')}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${sideSwatches()}Sides</button></div>
    <p class="hint">Side colours: team matches, or any match with color blindness set. ${isMobile() ? 'Tap the team strip to switch' : 'Y switches'} in a match.</p>
    ${offered.groundColors ? '<label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>' : ''}
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,
  Colors: colorsHtml,
  Display: () => `
    <h3>Interface</h3>
    ${seg('mode', UI_MODES, MODE_LABEL)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${seg('res', RESOLUTIONS, RES_LABEL)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${seg('rock', ROCK_STYLES, ROCK_LABEL)}
    <h3>Rifts</h3>
    ${seg('rift', RIFT_STYLES, RIFT_LABEL)}
    ${offered.groundColors ? `<h3>Battle effects</h3>${seg('fx', EFFECTS, FX_LABEL)}<p class="hint">Low is lighter on the graphics chip and looks nearly the same. Auto picks it on phones and tablets.</p><h3>Clouds</h3>${seg('clouds', CLOUD_LEVELS, CLOUD_LABEL)}` : ''}`,
  Sound: () => `
    <h3>Volume</h3>
    <div class="vols">
      ${vol('master', 'Master')}${vol('sfx', 'Effects')}${vol('ambience', 'Ambience')}${vol('music', 'Music')}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${THEMES.map((t) => `<option value="${t.id}">${t.name}</option>`).join('')}
    </select></label>
    <h3>Audio quality</h3>
    ${seg('aq', AUDIO_QUALITIES, AQ_LABEL)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,
  Advanced: () => `
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`,
};

/** A `.seg` that shows `get()` and calls `set` with the button clicked. */
function wireSeg(m: HTMLElement, a: string, get: () => string, set: (v: string) => void): void {
  const all = [...m.querySelectorAll<HTMLButtonElement>(`[data-a=${a}] button`)];
  const mark = () => all.forEach((b) => b.classList.toggle('on', b.dataset.v === get()));
  all.forEach((b) =>
    b.addEventListener('click', () => {
      set(b.dataset.v!);
      mark();
    }),
  );
  mark();
}

function wireCheck(m: HTMLElement, a: string, on: boolean, set: (on: boolean) => void): void {
  const box = m.querySelector(`[data-a=${a}]`) as HTMLInputElement;
  box.checked = on;
  box.addEventListener('change', () => set(box.checked));
}

const WIRE: Record<Exclude<SettingsPage, 'Controls'>, (m: HTMLElement, audio: AudioEngine) => void> = {
  Game: (m) => {
    for (const r of RULESET_NAMES) wireCheck(m, `labels-${r}`, groupLabels(r), (on) => setGroupLabels(r, on));
    wireSeg(m, 'sides', () => (sideColors() ? '1' : '0'), (v) => setSideColors(v === '1'));
    if (offered.groundColors) wireCheck(m, 'ground', groundColors(), setGroundColors);
    wireCheck(m, 'owners', ownerNames(), setOwnerNames);
    wireCheck(m, 'weak', weakSpots(), setWeakSpots);
  },
  Colors: wireColors,
  Display: (m) => {
    wireSeg(m, 'mode', uiMode, (v) => setUiMode(v as UiMode));
    wireSeg(m, 'res', resolution, (v) => setResolution(v as Resolution));
    wireSeg(m, 'rock', rockStyle, (v) => setRockStyle(v as RockStyle));
    wireSeg(m, 'rift', riftStyle, (v) => setRiftStyle(v as RiftStyle));
    if (offered.groundColors) {
      wireSeg(m, 'fx', effectsPick, (v) => setEffects(v as EffectsPick));
      wireSeg(m, 'clouds', cloudLevel, (v) => setCloudLevel(v as CloudLevel));
    }
  },
  Sound: (m, audio) => {
    m.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((inp) => {
      const k = inp.dataset.vol as VolumeKind;
      inp.value = String(Math.round(audio.volumes[k] * 100));
      inp.addEventListener('input', () => audio.setVolume(k, Number(inp.value) / 100));
    });
    const theme = m.querySelector('[data-a=theme]') as HTMLSelectElement;
    theme.value = audio.themePin;
    theme.addEventListener('change', () => audio.setTheme(theme.value));
    wireSeg(m, 'aq', () => audio.quality, (v) => audio.setQuality(v as AudioQuality));
  },
  Advanced: (m) => {
    wireCheck(m, 'rec', recordingEnabled(), setRecordingEnabled);
    const count = m.querySelector('.rec-count') as HTMLSpanElement;
    const dl = m.querySelector('[data-a=rec-dl]') as HTMLButtonElement;
    const clear = m.querySelector('[data-a=rec-clear]') as HTMLButtonElement;
    const refresh = () =>
      countRecordings().then((n) => {
        count.textContent = `${n} game${n === 1 ? '' : 's'} saved`;
        dl.disabled = clear.disabled = n === 0;
      });
    dl.addEventListener('click', () => void downloadRecordings());
    clear.addEventListener('click', () => {
      if (confirm('Delete every saved recording on this device?')) void clearRecordings().then(refresh);
    });
    void refresh();
    m.querySelector('.relay-field')!.replaceWith(relayField());
  },
};

/**
 * Escape runs `fn`, ahead of the match's own Escape (which closes the pause
 * menu). Returns what stops it.
 */
export function onEscape(fn: () => void): () => void {
  const key = (e: Event) => {
    if ((e as KeyboardEvent).key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
  };
  addEventListener('keydown', key, true);
  return () => removeEventListener('keydown', key, true);
}

/**
 * The tiles that open the pages (#456), for the Settings screen and the pause
 * menu `m`. A page takes the place of what's on `m`'s card, which stays
 * underneath (a room's pause menu keeps updating its own), and ‹ or Escape
 * brings it back. `controls`: the match's controls list, for a tile of its own.
 */
export function settingsTiles(m: HTMLElement, audio: AudioEngine, controls?: (() => string) | null): HTMLDivElement {
  const card = m.querySelector('.card') as HTMLElement;
  const pages = controls ? [...PAGES, 'Controls' as const] : PAGES;
  const tiles = el(`<div class="tiles">${pages.map((p) => `<button data-page="${p}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[p]}</svg>${p}</button>`).join('')}</div>`);
  const open = (p: SettingsPage, from: HTMLElement) => {
    const page = el(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${p}</h2></div>
        ${p === 'Controls' ? controls!() : PAGE_HTML[p]()}
      </div>`);
    if (p !== 'Controls') WIRE[p](page, audio);
    // a room's pause note counts down to the match going on: it comes along, and stays in sight
    const note = card.querySelector(':scope > .note');
    if (note) page.querySelector('.page-head')!.append(note);
    const top = card.scrollTop;
    const close = () => {
      off();
      if (note) card.querySelector(':scope > h2')!.after(note);
      page.remove();
      card.classList.remove('paged');
      card.scrollTop = top;
      from.focus({ preventScroll: true });
    };
    const off = onEscape(close);
    onDispose(m, off);
    const back = page.querySelector<HTMLElement>('[data-a=page-back]')!;
    back.addEventListener('click', close);
    card.classList.add('paged');
    card.append(page);
    card.scrollTop = 0;
    back.focus({ preventScroll: true });
  };
  tiles.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => open(b.dataset.page as SettingsPage, b)));
  return tiles;
}

export function settingsScreen(audio: AudioEngine, onBack: () => void): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);
  // this hears Escape before an open page's own listener, which was added later: it steps back from the page first
  onDispose(m, onEscape(() => (m.querySelector<HTMLElement>('[data-a=page-back]') ?? m.querySelector<HTMLElement>('[data-a=back]'))!.click()));
  m.querySelector('h2')!.after(settingsTiles(m, audio));
  m.querySelector('[data-a=back]')!.addEventListener('click', onBack);
  return m;
}

/**
 * Multiplayer's "Hide my IP" (#163): connect only through the relay, so other
 * players never see your address. Off when this build has no relay.
 */
export function relayField(): HTMLDivElement {
  const f = el(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`);
  const box = f.querySelector('[data-a=relay]') as HTMLInputElement;
  const hint = f.querySelector('.hint') as HTMLParagraphElement;
  box.checked = relayOnly();
  box.disabled = !TURN_URL;
  hint.textContent = TURN_URL
    ? 'Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.'
    : 'This version of the game has no relay, so players connect directly.';
  box.addEventListener('change', () => setRelayOnly(box.checked));
  return f;
}
