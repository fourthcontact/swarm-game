import type { AudioEngine, VolumeKind } from '../../audio/engine';
import { THEMES } from '../../audio/music/themes';
import { clearRecordings, countRecordings, downloadRecordings, recordingEnabled, setRecordingEnabled } from '../../game/replay/store';
import { relayOnly, setRelayOnly, TURN_URL } from '../../net/transport/ice';
import { isMobile, setUiMode, UI_MODES, uiMode, type UiMode } from '../common/mobile';
import { RIFT_STYLES, riftStyle, ROCK_STYLES, rockStyle, setRiftStyle, setRockStyle, type RiftStyle, type RockStyle } from '../../render/rockStyle';
import { RESOLUTIONS, resolution, setResolution, type Resolution } from '../../render/resolution';
import { AUDIO_QUALITIES, type AudioQuality } from '../../audio/quality';
import { el } from '../common/dom';
import { setSideColors, sideColors } from '../../game/sideColors';
import { ownerNames, setOwnerNames } from '../../game/ownerNames';
import { setWeakSpots, weakSpots } from '../../game/weakSpots';
import { sideSwatches } from '../hud/sides';

const MODE_LABEL: Record<UiMode, string> = { auto: 'Auto', mobile: 'Mobile', desktop: 'Desktop' };
const RES_LABEL: Record<Resolution, string> = { sharp: 'Sharp', balanced: 'Balanced', fast: 'Fast' };
const ROCK_LABEL: Record<RockStyle, string> = { ledges: 'Ledges', facets: 'Facets', plain: 'Plain' };
const RIFT_LABEL: Record<RiftStyle, string> = { lava: 'Lava', classic: 'Classic' };
const AQ_LABEL: Record<AudioQuality, string> = { auto: 'Auto', high: 'High', low: 'Low' };

/** Interface mode + volume controls, shared by the Settings screen and the pause menu. */
export function settingsFields(audio: AudioEngine, onMode: () => void): HTMLDivElement {
  const vol = (k: VolumeKind, label: string) =>
    `<label class="vol"><span>${label}</span><input type="range" min="0" max="100" value="${Math.round(audio.volumes[k] * 100)}" data-vol="${k}"></label>`;
  const m = el(`
    <div class="settings">
      <h3>Interface</h3>
      <div class="seg" data-a="mode">${UI_MODES.map((v) => `<button data-v="${v}">${MODE_LABEL[v]}</button>`).join('')}</div>
      <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
      <h3>Who's who</h3>
      <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${sideSwatches()}Sides</button></div>
      <p class="hint">Side colours: team matches only. ${isMobile() ? 'Tap the team strip to switch' : 'Y switches'} in a match.</p>
      <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
      <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>
      <h3>Resolution</h3>
      <div class="seg" data-a="res">${RESOLUTIONS.map((v) => `<button data-v="${v}">${RES_LABEL[v]}</button>`).join('')}</div>
      <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
      <h3>Rock</h3>
      <div class="seg" data-a="rock">${ROCK_STYLES.map((v) => `<button data-v="${v}">${ROCK_LABEL[v]}</button>`).join('')}</div>
      <h3>Rifts</h3>
      <div class="seg" data-a="rift">${RIFT_STYLES.map((v) => `<button data-v="${v}">${RIFT_LABEL[v]}</button>`).join('')}</div>
      <h3>Sound</h3>
      <div class="vols">
        ${vol('master', 'Master')}${vol('sfx', 'Effects')}${vol('ambience', 'Ambience')}${vol('music', 'Music')}
      </div>
      <label class="vol"><span>Theme</span><select data-a="theme">
        <option value="auto">Varied (one per match)</option>
        ${THEMES.map((t) => `<option value="${t.id}">${t.name}</option>`).join('')}
      </select></label>
      <h3>Audio quality</h3>
      <div class="seg" data-a="aq">${AUDIO_QUALITIES.map((v) => `<button data-v="${v}">${AQ_LABEL[v]}</button>`).join('')}</div>
      <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>
      <h3>Recording</h3>
      <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
      <div class="row rec-actions">
        <span class="rec-count hint"></span>
        <button class="small" data-a="rec-dl">Download</button>
        <button class="small" data-a="rec-clear">Clear</button>
      </div>
      <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    </div>`);
  const modes = [...m.querySelectorAll<HTMLButtonElement>('[data-a=mode] button')];
  const mark = () => modes.forEach((b) => b.classList.toggle('on', b.dataset.v === uiMode()));
  modes.forEach((b) =>
    b.addEventListener('click', () => {
      setUiMode(b.dataset.v as UiMode);
      mark();
      onMode();
    }),
  );
  mark();
  const sides = [...m.querySelectorAll<HTMLButtonElement>('[data-a=sides] button')];
  const markSides = () => sides.forEach((b) => b.classList.toggle('on', b.dataset.v === (sideColors() ? '1' : '0')));
  sides.forEach((b) =>
    b.addEventListener('click', () => {
      setSideColors(b.dataset.v === '1');
      markSides();
    }),
  );
  markSides();
  const owners = m.querySelector('[data-a=owners]') as HTMLInputElement;
  owners.checked = ownerNames();
  owners.addEventListener('change', () => setOwnerNames(owners.checked));
  const weak = m.querySelector('[data-a=weak]') as HTMLInputElement;
  weak.checked = weakSpots();
  weak.addEventListener('change', () => setWeakSpots(weak.checked));
  const res = [...m.querySelectorAll<HTMLButtonElement>('[data-a=res] button')];
  const markRes = () => res.forEach((b) => b.classList.toggle('on', b.dataset.v === resolution()));
  res.forEach((b) =>
    b.addEventListener('click', () => {
      setResolution(b.dataset.v as Resolution);
      markRes();
    }),
  );
  markRes();
  const rocks = [...m.querySelectorAll<HTMLButtonElement>('[data-a=rock] button')];
  const markRocks = () => rocks.forEach((b) => b.classList.toggle('on', b.dataset.v === rockStyle()));
  rocks.forEach((b) =>
    b.addEventListener('click', () => {
      setRockStyle(b.dataset.v as RockStyle);
      markRocks();
    }),
  );
  markRocks();
  const rifts = [...m.querySelectorAll<HTMLButtonElement>('[data-a=rift] button')];
  const markRifts = () => rifts.forEach((b) => b.classList.toggle('on', b.dataset.v === riftStyle()));
  rifts.forEach((b) =>
    b.addEventListener('click', () => {
      setRiftStyle(b.dataset.v as RiftStyle);
      markRifts();
    }),
  );
  markRifts();
  const aq = [...m.querySelectorAll<HTMLButtonElement>('[data-a=aq] button')];
  const markAq = () => aq.forEach((b) => b.classList.toggle('on', b.dataset.v === audio.quality));
  aq.forEach((b) =>
    b.addEventListener('click', () => {
      audio.setQuality(b.dataset.v as AudioQuality);
      markAq();
    }),
  );
  markAq();
  m.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((inp) =>
    inp.addEventListener('input', () => audio.setVolume(inp.dataset.vol as VolumeKind, Number(inp.value) / 100)),
  );
  const theme = m.querySelector('[data-a=theme]') as HTMLSelectElement;
  theme.value = audio.themePin;
  theme.addEventListener('change', () => audio.setTheme(theme.value));
  const rec = m.querySelector('[data-a=rec]') as HTMLInputElement;
  const count = m.querySelector('.rec-count') as HTMLSpanElement;
  const dl = m.querySelector('[data-a=rec-dl]') as HTMLButtonElement;
  const clear = m.querySelector('[data-a=rec-clear]') as HTMLButtonElement;
  const refresh = () =>
    countRecordings().then((n) => {
      count.textContent = `${n} game${n === 1 ? '' : 's'} saved`;
      dl.disabled = clear.disabled = n === 0;
    });
  rec.checked = recordingEnabled();
  rec.addEventListener('change', () => setRecordingEnabled(rec.checked));
  dl.addEventListener('click', () => void downloadRecordings());
  clear.addEventListener('click', () => {
    if (confirm('Delete every saved recording on this device?')) void clearRecordings().then(refresh);
  });
  void refresh();
  return m;
}

export function settingsScreen(audio: AudioEngine, onBack: () => void): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="fields"></div>
        <div class="relay-field"></div>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);
  m.querySelector('.fields')!.replaceWith(settingsFields(audio, () => {}));
  m.querySelector('.relay-field')!.replaceWith(relayField());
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
