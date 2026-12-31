/**
 * `?look` (#456): flip between prototype looks and today's during a match.
 * A lazy chunk: without the flag none of this loads, and nothing in the game
 * is changed. With it, two methods are wrapped, `Renderer.draw` and
 * `Feedback.drain`, and "Today" passes straight through both.
 *
 *   ?look            today's look, with the panel
 *   ?look=<id>       that look
 *   &fight=<id>      open a prepared fight (fights.ts)
 */
import './looks.css';
import type { AppContext } from '../app/context';
import { effectsLevel, effectsTrial, setEffects } from '../game/battleEffects';
import { groundPatterns, setGroundPatterns } from '../game/colorBlind';
import { CLOUD_LEVELS, cloudLevel, setCloudLevel, type CloudLevel } from '../game/clouds';
import { Feedback } from '../game/view/feedback';
import { groundColors, offered, setGroundColors } from '../render/groundColors';
import { el } from '../ui/common/dom';
import { battleRow } from './battle';
import { seeAs, SIGHTS } from './eyes';
import { FIGHTS, startFight } from './fights';
import type { Look, MakeLook } from './look';
import { Memory } from './memory';
import { showTiming, Timing } from './timing';
import { SKIES, setSky, sky } from './sky';
import { Replay } from './replay';

/** id, name, and its code */
const LOOKS: { id: string; name: string; load: () => Promise<MakeLook> }[] = [
  { id: 'mix', name: 'Glow', load: () => import('./mix').then((m) => m.default) },
  { id: 'undertakers', name: 'Undertakers', load: () => import('./undertakers').then((m) => m.default) },
  { id: 'morning', name: "Someone Else's Morning", load: () => import('./morning').then((m) => m.default) },
  { id: 'dye', name: 'Dye', load: () => import('./dye').then((m) => m.default) },
];

/** CSS px per map unit for the panel's distance buttons; 0: the whole map */
const DISTANCES: [string, number][] = [['Ground', 5], ['Near', 2.6], ['Play', 1.35], ['High', 0.9], ['Map', 0]];

export function startLooks(app: AppContext, q: URLSearchParams): void {
  offered.groundColors = true;
  let look: Look | null = null;
  if (q.has('low') || q.has('full')) effectsTrial.level = q.has('low') ? 'low' : 'full';
  let level = effectsLevel();
  let sound = true;
  let last = 0;
  let eye = '', ground = groundColors(), clouds = cloudLevel(), patterns = groundPatterns();
  /** a prepared fight is running up to its start */
  let fighting = false;
  const mem = new Memory();
  const timing = new Timing(app);
  const replay = new Replay(app, mem, () => look?.reset());

  const r = app.renderer, draw = r.draw.bind(r);
  r.draw = (cam, time) => {
    const dt = Math.min(0.1, Math.max(0, time - last));
    last = time;
    // (Settings has these too)
    if (ground !== groundColors() || patterns !== groundPatterns() || clouds !== cloudLevel() || level !== effectsLevel()) sync();
    if (!fighting) replay.frame();
    const w = app.state.game?.world;
    if (w && !fighting) mem.step(w);
    timing.frame(() => (look && app.state.game ? look.draw(() => draw(cam, time), time, dt) : draw(cam, time)));
  };
  const drain = Feedback.prototype.drain;
  Feedback.prototype.drain = function (w, ...rest) {
    mem.note(w);
    look?.tap(w);
    drain.call(this, w, ...rest);
  };

  const panel = el(`<div class="looks">
    <div class="looks-row" data-r="look"><b>Look</b><button data-look="">Today</button>${LOOKS.map((l) => `<button data-look="${l.id}">${l.name}</button>`).join('')}</div>
    <div class="looks-row"><b>View</b>${DISTANCES.map(([n], i) => `<button data-z="${i}">${n}</button>`).join('')}</div>
    <div class="looks-row"><b>Fight</b><button data-a="loop">Loop last 20 s</button>${FIGHTS.map((f) => `<button data-fight="${f.id}">${f.name.split(':')[0]}</button>`).join('')}</div>
    <div class="looks-row"><b>Light</b>${SKIES.map((s) => `<button data-sky="${s.id}">${s.name}</button>`).join('')}</div>
    <div class="looks-row"><b>Clouds</b>${CLOUD_LEVELS.map((c) => `<button data-cloud="${c}">${c[0].toUpperCase()}${c.slice(1)}</button>`).join('')}<button data-a="dye">Colored ground</button></div>
    <div class="looks-row"><b>Eyes</b>${SIGHTS.map((s) => `<button data-eye="${s.id}">${s.name}</button>`).join('')}<button data-a="patterns">Ground patterns</button></div>
    <div class="looks-row"><b>Cost</b><button data-a="level">Full</button><button data-a="sound">Its sound: on</button><button data-a="time">Time it</button><button data-a="hide">Hide</button></div>
    <p class="looks-say"></p></div>`);
  panel.querySelector('.looks-say')!.before(battleRow());
  const tab = el('<button class="looks looks-tab">Looks</button>');
  const say = panel.querySelector<HTMLElement>('.looks-say')!;
  const btn = (a: string) => panel.querySelector<HTMLElement>(`[data-a=${a}]`)!;
  const sync = () => {
    ground = groundColors();
    clouds = cloudLevel();
    patterns = groundPatterns();
    if (level !== effectsLevel()) look?.setLevel((level = effectsLevel()));
    panel.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => b.classList.toggle('on', b.dataset.look === (look?.id ?? '')));
    panel.querySelectorAll<HTMLElement>('[data-sky]').forEach((b) => b.classList.toggle('on', b.dataset.sky === sky()));
    panel.querySelectorAll<HTMLElement>('[data-eye]').forEach((b) => b.classList.toggle('on', b.dataset.eye === eye));
    panel.querySelectorAll<HTMLElement>('[data-cloud]').forEach((b) => b.classList.toggle('on', b.dataset.cloud === cloudLevel()));
    btn('dye').classList.toggle('on', groundColors());
    btn('patterns').classList.toggle('on', groundPatterns());
    btn('level').textContent = level === 'full' ? 'Full' : 'Low';
    btn('sound').textContent = `Its sound: ${sound ? 'on' : 'off'}`;
    btn('loop').textContent = replay.looping ? 'Back to the match' : 'Loop last 20 s';
    btn('loop').classList.toggle('on', replay.looping);
    say.textContent = look?.blurb ?? "Today's look and sound.";
  };
  let picks = 0;
  const pick = async (id: string) => {
    const l = LOOKS.find((x) => x.id === id);
    const mine = ++picks, make = l ? await l.load() : null;
    if (mine !== picks) return; // another was picked while this one loaded
    look?.stop();
    look = make ? make(app, mem, level, sound) : null;
    sync();
  };
  const fight = (id: string | null) => {
    const f = FIGHTS.find((x) => x.id === id);
    if (!f) return;
    replay.stop();
    fighting = true;
    void startFight(app, f, mem, (k) => (say.textContent = `Running the match up to the fight: ${Math.round(k * 100)}%`)).then(() => {
      fighting = false;
      replay.seen();
      look?.reset();
      sync();
    });
  };
  const timeAll = async () => {
    const was = look?.id ?? '', held = effectsTrial.level;
    if (timing.running || fighting) return;
    if (!app.state.game || app.state.game.session.net) return void (say.textContent = 'Open a fight first: Tactical or Rush, above.');
    const again = () => (replay.stop(), replay.start()), note = el('<div class="looks looks-tab">Timing</div>');
    panel.remove(); // it would cost something itself
    document.body.append(note);
    try {
      const text = await timing.run(async (id, l) => ((effectsTrial.level = l), sync(), pick(id)), again, (s) => (note.textContent = s));
      if (text) showTiming(text);
    } finally {
      note.remove();
      document.body.append(panel);
      replay.stop();
      effectsTrial.level = held;
      sync();
      await pick(was);
    }
  };
  panel.addEventListener('click', (e) => {
    const d = (e.target as HTMLElement).dataset;
    if (d.look !== undefined) void pick(d.look);
    else if (d.sky) setSky(d.sky), sync();
    else if (d.cloud) setCloudLevel(d.cloud as CloudLevel), sync();
    else if (d.a === 'dye') setGroundColors(!groundColors()), sync();
    else if (d.eye !== undefined) seeAs(r.gl.canvas as HTMLCanvasElement, (eye = d.eye)), sync();
    else if (d.a === 'patterns') setGroundPatterns(!groundPatterns()), sync();
    else if (d.fight) fight(d.fight);
    else if (d.z) {
      const z = DISTANCES[Number(d.z)][1], cam = app.camera;
      // past the match's own zoom limits too: this is for looking
      cam.range = null;
      cam.closest = 7 * r.dpr;
      if (z) cam.focus(...cam.middle([0, 0]) as [number, number], z * r.dpr);
      else cam.fit();
    } else if (d.a === 'loop') {
      if (replay.looping) replay.stop();
      else if (!replay.start()) say.textContent = 'Play a few seconds of a match first.';
      if (say.textContent !== 'Play a few seconds of a match first.') sync();
    } else if (d.a === 'level') setEffects(level === 'full' ? 'low' : 'full'), sync();
    else if (d.a === 'sound') (sound = !sound), look?.setSound(sound), sync();
    else if (d.a === 'time') void timeAll();
    else if (d.a === 'hide') panel.remove(), document.body.append(tab);
    // the space bar and Enter stay the game's
    (e.target as HTMLElement).blur();
  });
  tab.addEventListener('click', () => (tab.remove(), document.body.append(panel)));
  document.body.append(panel);
  sync();
  void pick(q.get('look') ?? '');
  fight(q.get('fight'));
}
