/**
 * `?debug`: tools for looking at battle effects (#456). Prepared fights, the
 * last 20 s on a loop, the light held still, color-blind eyes, what a frame costs.
 *
 *   &fight=<id>      open a prepared fight (fights.ts)
 *   &low, &full      hold the battle effects at that level
 */
import './looks.css';
import type { AppContext } from '../app/context';
import { effectsLevel, effectsTrial, setEffects } from '../game/battleEffects';
import { groundPatterns, setGroundPatterns } from '../game/colorBlind';
import { CLOUD_LEVELS, cloudLevel, setCloudLevel, type CloudLevel } from '../game/clouds';
import { groundColors, setGroundColors } from '../render/groundColors';
import { el } from '../ui/common/dom';
import { battleMix, inHeadphones, MIXES, setBattleMix, setHeadphones } from './battle';
import { seeAs, SIGHTS } from './eyes';
import { FIGHTS, startFight } from './fights';
import type { Glow } from './index';
import { Replay } from './replay';
import { setSky, SKIES, sky } from './sky';
import { showTiming, Timing } from './timing';

/** CSS px per map unit for the distance buttons; 0: the whole map */
const DISTANCES: [string, number][] = [['Ground', 5], ['Near', 2.6], ['Play', 1.35], ['High', 0.9], ['Map', 0]];
const LEVELS = ['full', 'low', 'off'] as const;

export function startPanel(app: AppContext, glow: Glow, q: URLSearchParams): void {
  if (q.has('low') || q.has('full')) effectsTrial.level = q.has('low') ? 'low' : 'full';
  const r = app.renderer, { mem } = glow;
  const timing = new Timing(app), replay = new Replay(app, mem, () => glow.look?.reset());
  let eye = '';
  glow.before = () => void (glow.busy || replay.frame());
  glow.round = (draw) => timing.frame(draw);

  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  const panel = el(`<div class="looks">
    <div class="looks-row"><b>View</b>${DISTANCES.map(([n], i) => `<button data-z="${i}">${n}</button>`).join('')}</div>
    <div class="looks-row"><b>Fight</b><button data-a="loop">Loop last 20 s</button>${FIGHTS.map((f) => `<button data-fight="${f.id}">${f.name.split(':')[0]}</button>`).join('')}</div>
    <div class="looks-row"><b>Light</b>${SKIES.map((s) => `<button data-sky="${s.id}">${s.name}</button>`).join('')}</div>
    <div class="looks-row"><b>Clouds</b>${CLOUD_LEVELS.map((c) => `<button data-cloud="${c}">${cap(c)}</button>`).join('')}<button data-a="dye">Colored ground</button></div>
    <div class="looks-row"><b>Eyes</b>${SIGHTS.map((s) => `<button data-eye="${s.id}">${s.name}</button>`).join('')}<button data-a="patterns">Ground patterns</button></div>
    <div class="looks-row"><b>Sound</b><button data-a="sound">On</button>${MIXES.map((m) => `<button data-battle="${m.id}" title="${m.say}">${m.name}</button>`).join('')}<button data-a="phones" title="Places sounds in front and behind as well. For headphones only.">Headphones</button></div>
    <div class="looks-row"><b>Cost</b>${LEVELS.map((l) => `<button data-level="${l}">${cap(l)}</button>`).join('')}<button data-a="time">Time it</button><button data-a="hide">Hide</button></div>
    <p class="looks-say"></p></div>`);
  const tab = el('<button class="looks looks-tab">Effects</button>');
  const say = panel.querySelector<HTMLElement>('.looks-say')!;
  const sync = () => {
    const mark = (key: string, on: string) => panel.querySelectorAll<HTMLElement>(`[data-${key}]`).forEach((b) => b.classList.toggle('on', b.dataset[key] === on));
    const flag = (a: string, on: boolean) => panel.querySelector(`[data-a=${a}]`)!.classList.toggle('on', on);
    mark('sky', sky());
    mark('eye', eye);
    mark('cloud', cloudLevel());
    mark('battle', battleMix().id);
    mark('level', effectsLevel());
    flag('dye', groundColors());
    flag('patterns', groundPatterns());
    flag('sound', glow.sound);
    flag('phones', inHeadphones());
    flag('loop', replay.looping);
    say.textContent = '';
  };
  const fight = (id: string | null) => {
    const f = FIGHTS.find((x) => x.id === id);
    if (!f) return;
    replay.stop();
    glow.busy = true;
    void startFight(app, f, mem, (k) => (say.textContent = `Running the match up to the fight: ${Math.round(k * 100)}%`)).finally(() => {
      glow.busy = false;
      replay.seen();
      glow.look?.reset();
      sync();
    });
  };
  const timeAll = async () => {
    const held = effectsTrial.level;
    if (timing.running || glow.busy) return;
    if (!app.state.game || app.state.game.session.net) return void (say.textContent = 'Open a fight first: Tactical or Rush, above.');
    const again = () => (replay.stop(), replay.start()), note = el('<div class="looks looks-tab">Timing</div>');
    panel.remove(); // it would cost something itself
    document.body.append(note);
    try {
      const text = await timing.run((l) => void (effectsTrial.level = l), again, (s) => (note.textContent = s));
      if (text) showTiming(text);
    } finally {
      note.remove();
      document.body.append(panel);
      replay.stop();
      effectsTrial.level = held;
      sync();
    }
  };
  panel.addEventListener('click', (e) => {
    const d = (e.target as HTMLElement).dataset;
    // the space bar and Enter stay the game's
    (e.target as HTMLElement).blur();
    if (d.a === 'time') return void timeAll();
    if (d.fight) return fight(d.fight);
    if (d.a === 'hide') return panel.remove(), document.body.append(tab);
    if (d.a === 'loop' && !replay.looping && !replay.start()) return void (say.textContent = 'Play a few seconds of a match first.');
    else if (d.a === 'loop' && panel.querySelector('[data-a=loop].on')) replay.stop();
    else if (d.sky) setSky(d.sky);
    else if (d.cloud) setCloudLevel(d.cloud as CloudLevel);
    else if (d.eye !== undefined) seeAs(r.gl.canvas as HTMLCanvasElement, (eye = d.eye));
    else if (d.level) setEffects(d.level as (typeof LEVELS)[number]);
    else if (d.battle) setBattleMix(d.battle);
    else if (d.a === 'dye') setGroundColors(!groundColors());
    else if (d.a === 'patterns') setGroundPatterns(!groundPatterns());
    else if (d.a === 'phones') setHeadphones(!inHeadphones());
    else if (d.a === 'sound') glow.look?.setSound((glow.sound = !glow.sound));
    else if (d.z) {
      const z = DISTANCES[Number(d.z)][1], cam = app.camera;
      // past the match's own zoom limits too: this is for looking
      cam.range = null;
      cam.closest = 7 * r.dpr;
      if (z) cam.focus(...cam.middle([0, 0]) as [number, number], z * r.dpr);
      else cam.fit();
    }
    sync();
  });
  tab.addEventListener('click', () => (tab.remove(), document.body.append(panel), sync()));
  document.body.append(q.has('fight') ? panel : tab);
  sync();
  fight(q.get('fight'));
}
