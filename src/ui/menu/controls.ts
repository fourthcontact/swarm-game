import { FORMATION, POWER, TICK_HZ, WARP } from '../../sim/constants';
import type { Rules } from '../../sim/rules';
import { groupLabels, labelMode } from '../../game/groups/setting';
import { isMobile } from '../common/mobile';
import { el } from '../common/dom';

const CONTROLS_HTML = `
  <dl class="controls">
    <dt>Drag</dt><dd>Box-select dots (and your nests)</dd>
    <dt>Hold Space + move</dt><dd>Paint-select dots under the cursor (great on trackpads)</dd>
    <dt>Click</dt><dd>Select a blob of dots · click a nest to select it</dd>
    <dt>Double-click / Z</dt><dd>Double-click a unit: all of that type on screen · Z: all your dots</dd>
    <dt>1 / 2 / 3 / 4</dt><dd>Keep only Swarmers / Shields / Spears / Raiders from your group (or grab that type on screen). Shift+number drops the type. The type chips do the same; Tab cycles</dd>
    <dt>Shift+Z</dt><dd>Split: keep the half of the selected dots nearer the cursor, some of each type. Again: a quarter</dd>
    <dt>Right-click</dt><dd>Send dots / set the rally point of selected nests</dd>
    <dt>Q / E</dt><dd>Surge / Nova on the selected dots</dd>
    <dt>R / F / G / T</dt><dd>Nest powers: Fortify, Barrage, Blink, Lockdown, at the cursor; G aims Blink first, showing its reach (click, or G again). They appear when you hold a Forge, Spire, Den or Bastion</dd>
    <dt>X</dt><dd>Warp (Large and Giant maps): click near one of your team's nests for a gate's entry, then near another for its exit. With dots selected, the entry starts at the team nest nearest them. Esc or right-click cancels</dd>
    <dt>U</dt><dd>Upgrade the selected nest (feeds it nearby dots)</dd>
    <dt>N</dt><dd>Send the selected dots to your nearest nest (double-tap to look there)</dd>
    <dt>L</dt><dd>Send every rally point back to its nest, so new dots stay home</dd>
    <dt>Ctrl+5–9, 5–9</dt><dd>Save / recall control groups</dd>
    <dt>V</dt><dd>Ping the map for your allies · hold V and move the mouse, or hold the right button and click one, to pick a flag: Attack, Going, Danger, Defend, Help</dd>
    <dt>B / Shift+B</dt><dd>Look at the latest attack on your nests (again: the next one) · send your nearest idle dots to the one in view. The red marker and the blue shield beside it do the same</dd>
    <dt>Y</dt><dd>Side colours in team matches: you, your allies and your enemies in three colours. Settings also has names on hover</dd>
    <dt>WASD / arrows</dt><dd>Pan · wheel zooms · middle-drag pans · 0 fits the map · C centers on selection · H goes home</dd>
    <dt>Touch</dt><dd>Drag selects, tap sends, two fingers pan and zoom, long-press flags the map for your allies</dd>
  </dl>`;

const TOUCH_CONTROLS_HTML = `
  <dl class="controls">
    <dt>Drag</dt><dd>Select your dots</dd>
    <dt>Tap</dt><dd>Send the selected dots there · tap a nest to send them onto it</dd>
    <dt>Tap a nest</dt><dd>With nothing selected: select your nest. Then tap the map to set its rally point</dd>
    <dt>Two fingers</dt><dd>Pan and pinch to zoom</dd>
    <dt>Long-press</dt><dd>Flag the map for your allies: slide to a flag and lift, or lift at once to ping</dd>
    <dt>⌂</dt><dd>Send the selected dots to your nearest nest</dd>
    <dt>⟲</dt><dd>Send every rally point back to its nest, so new dots stay home</dd>
    <dt>✕</dt><dd>Clear the selection</dd>
    <dt>Type chips</dt><dd>Keep only that type from your group</dd>
    <dt>Powers</dt><dd>Surge and Nova fire at once · nest powers: tap the button, then tap the target</dd>
    <dt>Warp</dt><dd>Large and Giant maps: tap Warp, then near a team nest for the entry, then near another for the exit</dd>
    <dt>Upgrade</dt><dd>Select one of your nests, then tap Upgrade to feed it nearby dots</dd>
    <dt>Red marker</dt><dd>One of your nests is under attack: tap it to look there · tap the blue shield beside it to send your nearest idle dots</dd>
    <dt>Side colours</dt><dd>Team matches: you, your allies and your enemies in three colours. Tap the team strip, or see Settings</dd>
  </dl>`;

/** Formation moves (#505), in a match that has them (Tactical, #520): how to send a plain move instead. */
const FORMATION_KEY = '<dt>Ctrl / Alt + right-click</dt><dd>Send dots in a plain move, without the formation (Shields ahead, Spears behind) a mixed group takes. Cmd works too on a Mac</dd>';
const FORMATION_TAP = '<dt>Double tap</dt><dd>Send the selected dots in a plain move, without the formation a mixed group takes</dd>';

/** A controls list, with the plain-move input when formation moves are on. */
function withFormation(touch: boolean, on: boolean): string {
  const html = touch ? TOUCH_CONTROLS_HTML : CONTROLS_HTML;
  if (!on) return html;
  return touch
    ? html.replace('<dt>Tap a nest</dt>', `${FORMATION_TAP}\n    <dt>Tap a nest</dt>`)
    : html.replace('<dt>Q / E</dt>', `${FORMATION_KEY}\n    <dt>Q / E</dt>`);
}

/** Drawn walls and retyping nests (#534), left button or touch only. */
const WALLS_KEYS = `<dt>K</dt><dd>Walls (Tactical): with Shields selected, press K or the Wall button, then drag a line for them to hold, or click one of your nests to ring it. A click elsewhere, K or Esc cancels</dd>
    <dt>Type buttons</dt><dd>Retype (Tactical): with your nests in the selection, box-dragged with dots or not, the four type buttons change what they make</dd>`;
const WALLS_TAP = `<dt>Wall</dt><dd>Walls (Tactical): with Shields selected, tap Wall, then drag a line for them to hold, or tap one of your nests to ring it. A tap elsewhere cancels</dd>
    <dt>Type buttons</dt><dd>Retype (Tactical): with your nests in the selection, the four type buttons change what they make</dd>`;

/** Convert: dots into a nest, out as its kind. */
const convertHelp = (touch: boolean): string => `<dt>${touch ? 'Ring button' : 'J'}</dt><dd>Convert (Tactical): selected dots walk into a Hive, Forge, Spire or Den of yours that you ${touch ? 'tap' : 'click'} next, and come out as its kind</dd>`;

/** The whole map at a glance, where the camera stays close (#456, game/scale/peek.ts). */
const PEEK_KEYS = `<dt>Hold \` or 0</dt><dd>Tactical: see the whole map. Let go to return, or click a spot to go there</dd>`;
const PEEK_TAP = `<dt>Pinch far out</dt><dd>Tactical: see the whole map. Tap a spot to go there; with dots selected, a tap sends them and returns</dd>`;

/** Group labels (#456), where they are switched on. */
const LABELS_KEYS = `<dt>Group labels</dt><dd>Click a label to select that group, or one shape in it for that type (Shift adds). Drag from a selected group's label to send it; Esc cancels</dd>`;
const LABELS_TAP = `<dt>Group labels</dt><dd>Tap a label's total to select that group, or one shape in it for that type, then tap where to send it or drag from the label. Tap it again to keep half of them, and again for all</dd>`;
/** The controls that came with them, everywhere but in the tutorial: box drags leave rally points alone, a finger's order lets go. */
const GROUPS_KEYS = `<dt>Rally points</dt><dd>Select nests alone to set their rally point. A box over dots and nests moves only the dots</dd>`;
const GROUPS_TAP = `<dt>Orders</dt><dd>An order lets go of the dots it sends</dd>
    <dt>Rally points</dt><dd>Select nests alone to set their rally point. A drag over dots and nests moves only the dots</dd>`;

/** What the list says with no match to follow, from the main menu: all of Tactical's. */
const ALL: Partial<Rules> = { walls: true, convert: true, positioning: true, small: true };

/** Controls list for the current interface mode; `formation`: the match has formation moves (#520), as Tactical does; `rules`: the match's; `tutorial`: a mission, which has no group labels or their controls. */
export function controlsHtml(formation = FORMATION.on, rules: Partial<Rules> = ALL, tutorial = false): string {
  const touch = isMobile();
  const html = withFormation(touch, formation);
  const groups = tutorial ? '' : (groupLabels(labelMode(rules)) ? (touch ? LABELS_TAP : LABELS_KEYS) : '') + (touch ? GROUPS_TAP : GROUPS_KEYS);
  const play = (rules.walls ? (touch ? WALLS_TAP : WALLS_KEYS) : '') + (rules.convert ? convertHelp(touch) : '') + groups + (rules.small ? (touch ? PEEK_TAP : PEEK_KEYS) : '');
  return play ? html.replace('</dl>', `  ${play}\n  </dl>`) : html;
}

const secs = (ticks: number) => Math.round(ticks / TICK_HZ);
/** A power's per-dot price (#469), and its own kinds' price when that differs. */
const perDot = (per: number, own: number, kinds: string) => `${per} more per dot${own !== per ? ` (${own} per ${kinds})` : ''}`;

/** Every power: what it does and when to use it (#206). Shared by both How to play layouts; key hints hide on mobile. */
const POWERS_HTML = `
  <p>Powers spend <b>energy</b>, which builds up over time and faster from kills and captures. Surge and Nova are always yours; each other power comes with holding a nest of its type, and a <b>level 3</b> nest makes its power last longer or reach farther.</p>
  <dl class="powers">
    <div><dt><b>Surge</b> <kbd>Q</kbd><span class="cost">${POWER.surgeCost}+</span><span class="from">always</span></dt>
    <dd>Your selected dots move ${POWER.surgeSpeed}× faster, hit ${POWER.surgeDmg}× harder and take ${Math.round((1 - POWER.surgeArmor) * 100)}% less damage for ${secs(POWER.surgeTicks)} seconds. It costs ${perDot(POWER.surgePerDot, POWER.surgePerOwn, 'Swarmer or Raider')}; short of energy, it surges the dots it can pay for.
      <i>Tip:</i> fire it as a fight starts, to catch a retreating group, or to dash across a rift.</dd></div>
    <div><dt><b>Nova</b> <kbd>E</kbd><span class="cost">${POWER.novaCost}</span><span class="from">always</span></dt>
    <dd>Sacrifices a fifth of your selected dots (at least 2; it needs 4) to blast every enemy around them and knock them back. Bigger groups blast wider, and tough units take extra damage.
      <i>Tip:</i> walk a big group into a packed enemy army or onto a nest's guards, then fire. A small group's Nova costs more than it kills.</dd></div>
    <div><dt><b>Fortify</b> <kbd>R</kbd><span class="cost">${POWER.fortifyCost}${POWER.fortifyPerDot || POWER.fortifyPerOwn ? '+' : ''}</span><span class="from"><i class="n-sq"></i>Forge</span></dt>
    <dd>Your selected dots take half damage but move at ${Math.round(POWER.fortifySlow * 100)}% speed for ${secs(POWER.fortifyTicks)} seconds.${POWER.fortifyCover > 0 ? ` A fortified Shield also takes ${Math.round(POWER.fortifyCover * 100)}% of the damage to your dots around it.` : ''}${POWER.fortifyPerDot || POWER.fortifyPerOwn ? ` It costs ${perDot(POWER.fortifyPerDot, POWER.fortifyPerOwn, 'Shield')}; short of energy, it fortifies the dots it can pay for.` : ''}
      <i>Tip:</i> hold a nest against a wave, or push into turret fire. Don't use it to chase.</dd></div>
    <div><dt><b>Barrage</b> <kbd>F</kbd><span class="cost">${POWER.barrageCost}</span><span class="from"><i class="n-dia"></i>Spire</span></dt>
    <dd>Your nearest nest fires a shell that lands where you aim, inside the rings that show round your nests, and hurts only enemies. It flies for a moment first, and one shell has a damage limit, so it wipes out a small group but only dents a big one.
      <i>Tip:</i> clear a neutral nest's guards before you capture it, or break a group sitting on your nest. Aim at dots that are standing still.</dd></div>
    <div><dt><b>Blink</b> <kbd>G</kbd><span class="cost">${POWER.blinkCost}${POWER.blinkPerDot || POWER.blinkPerOwn ? '+' : ''}</span><span class="from"><i class="n-tri"></i>Den</span></dt>
    <dd>Your selected dots jump a short way toward where you aim, even over walls.${POWER.blinkPerDot || POWER.blinkPerOwn ? ` It costs ${perDot(POWER.blinkPerDot, POWER.blinkPerOwn, 'Raider')}.` : ''}
      <i>Tip:</i> get inside a fortress, take a nest from behind its defenders, or pull a losing group out of a fight.</dd></div>
    <div><dt><b>Lockdown</b> <kbd>T</kbd><span class="cost">${POWER.lockdownCost}</span><span class="from"><i class="n-oct"></i>Bastion</span></dt>
    <dd>A rival's nest stops spawning and can't repair itself for ${secs(POWER.lockdownTicks)} seconds.
      <i>Tip:</i> lock the nest you're about to attack so no fresh dots defend it, or lock a rival's best nest before a big fight.</dd></div>
    <div><dt><b>Warp</b> <kbd>X</kbd><span class="cost">${WARP.cost}</span><span class="from">Large and Giant maps</span></dt>
    <dd>Opens a gate between two nests your team holds, at least ${WARP.apart} px of walking apart. After ${secs(WARP.windup)} seconds it stays open for ${secs(WARP.open)}, carrying up to ${WARP.capacity} of your team's dots in a quick burst. Your team's orders go through it whenever that's shorter; enemies only by ordering onto its ring. It closes early if either nest is lost or locked down, and you can open the next ${secs(WARP.cooldown)} seconds after it closes.
      <i>Tip:</i> send help to a teammate across the map, or bring your army home to a far nest under attack.</dd></div>
  </dl>`;

/** Shorter, touch-first How to play for mobile mode. */
function howToPlayMobile(onBack: () => void): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card wide howto-mobile">
        <h2>How to play</h2>
        <h3>The goal</h3>
        <p>Capture <b>nests</b>: they're the only way to make more dots, and each one raises how big your army can get (shown at the top as army / cap). Win by wiping out every rival, or by holding most of the nests for 30 seconds.</p>
        <h3>Play</h3>
        <ul class="steps">
          <li><b>Drag</b> across your dots to select them.</li>
          <li><b>Tap</b> where they should go. They fight on their own.</li>
          <li><b>Park</b> dots on a nest with no enemies to capture it.</li>
          <li><b>Pinch</b> to zoom, <b>two fingers</b> to pan.</li>
          <li><b>✕</b> clears your selection.</li>
        </ul>
        <h3>Nests</h3>
        <ul class="nests">
          <li><i class="n-hex"></i><b>Hive</b> Swarmers</li>
          <li><i class="n-sq"></i><b>Forge</b> Shields · Fortify</li>
          <li><i class="n-dia"></i><b>Spire</b> Spears · Barrage</li>
          <li><i class="n-tri"></i><b>Den</b> Raiders · Blink</li>
          <li><i class="n-oct"></i><b>Bastion</b> turret · Lockdown</li>
        </ul>
        <p><b>Spears beat Shields, Shields beat Swarmers, Swarmers beat Spears.</b></p>
        <h3>Powers and upgrades</h3>
        <p><b>Surge</b> and <b>Nova</b> fire on your selected dots. Nest powers: tap the button, then tap the target. Tap one of your nests, then <b>Upgrade</b> to feed it dots for faster spawns and a turret.</p>
        <details class="powers-more">
          <summary>What each power does</summary>
          ${POWERS_HTML}
        </details>
        <h3>The map</h3>
        <p>Rock blocks paths (cave maps are mostly rock, with tunnels between chambers), purple nebula slows, red rifts burn the longer you stand in them. Hold a crystal or a supply drop alone for energy. Wild swarms and the Colossus fight everyone.</p>
        <h3>The campaign</h3>
        <p>The procedural campaign has its own How to play: Campaign, then Procedural campaign, then How to play, or tap <b>?</b> on a run's map.</p>
        <div class="row end"><button class="primary" data-a="back">Got it</button></div>
      </div>
    </div>`);
  m.querySelector('[data-a=back]')!.addEventListener('click', onBack);
  return m;
}

export function howToPlay(onBack: () => void): HTMLDivElement {
  if (isMobile()) return howToPlayMobile(onBack);
  const m = el(`
    <div class="screen modal">
      <div class="card wide">
        <h2>How to play</h2>
        <div class="howto-grid">
          <div>
            <h3>The goal</h3>
            <p>Every color wants the map. <b>Nests</b> are the only way to make more dots, so capture them. Win by wiping out every rival, or by holding <b>70% of the nests for 30 seconds</b> (60% on large maps). In a team match the bar is higher, and higher still for the bigger team, since a team starts with more of the map.</p>
            <h3>Fighting</h3>
            <p>Dots fight automatically. Any dot near an enemy locks on and shoots. The thin lines are the shots. Your job is to decide where your dots go and when they go there.</p>
            <h3>Capturing</h3>
            <p>Park dots on a nest while no enemies are on it, and the ring fills. Neutral nests have gray guards, so clear them out first. A nest that's under attack stops spawning. Your dots take less damage near your own nests, so a comeback is always possible. From minute 5 those comeback bonuses fade out (<b>escalation</b>), so every match reaches an endgame.</p>
            <h3>Supply</h3>
            <p>Your army can only grow so big: <b>20 + 16 per nest you hold</b> (half that for each nest past six), plus a little for each upgrade level. Your count at the top shows army / cap. Nests slow down as you near the cap and stop at it (nothing dies), so to grow, take more nests. Escalation lifts the cap and the slowdown late in the match.</p>
          </div>
          <div>
            <h3>Nests</h3>
            <ul class="nests">
              <li><i class="n-hex"></i><b>Hive</b> Swarmers: stronger in packs</li>
              <li><i class="n-sq"></i><b>Forge</b> Shields: draw enemy fire · power <b>Fortify</b></li>
              <li><i class="n-dia"></i><b>Spire</b> Spears: long range, splash · power <b>Barrage</b></li>
              <li><i class="n-tri"></i><b>Den</b> Raiders: capture 3× faster · power <b>Blink</b></li>
              <li><i class="n-oct"></i><b>Bastion</b> turret, shields allies · power <b>Lockdown</b></li>
            </ul>
            <p><b>Spears pierce Shields. Shields stop Swarmers. Swarmers overrun Spears.</b> Mix your army, and take the nests that counter what you're facing. The counter wheel in the corner reminds you when you select dots.</p>
            <p><b>Upgrade</b> a nest by feeding it dots (U). Level 2 spawns faster and adds a turret; level 3 spawns tougher veterans and strengthens the nest's power. Levels survive capture, so upgraded nests are worth taking. Feeding a damaged nest repairs it first.</p>
            <h3>Terrain</h3>
            <ul class="terrain">
              <li><i class="t-wall"></i><b>Rock</b> blocks movement and shots. Gaps make chokepoints. On cave layouts, nests sit in chambers joined by tunnels</li>
              <li><i class="t-neb"></i><b>Nebula</b> slows everything inside: ambush ground</li>
              <li><i class="t-rift"></i><b>Rift</b> burns hotter the longer you stay: dash across, don't fight in it</li>
              <li><i class="t-crys"></i><b>Crystal</b> charges energy for whoever holds it alone</li>
            </ul>
            <h3>Map events</h3>
            <p>A <b>wild swarm</b> (red-gray) hunts the biggest army nearby, so lead it into a rival. <b>Supply drops</b> pay energy and a free nest upgrade to whoever holds them alone (the biggest army only gets the energy). The <b>Colossus</b> wanders across the map: whoever lands the killing blow gets full energy and an upgrade. Neutral nests regrow their guards, and nests nobody holds go wild again.</p>
          </div>
        </div>
        <h3>Powers</h3>
        ${POWERS_HTML}
        <p class="hint">The procedural campaign has its own How to play, with a tour of its map: open it from the campaign's run list, or with <b>?</b> on a run's map.</p>
        <h3>Controls</h3>
        ${withFormation(false, FORMATION.on)}
        <div class="row end"><button class="primary" data-a="back">Got it</button></div>
      </div>
    </div>`);
  m.querySelector('[data-a=back]')!.addEventListener('click', onBack);
  return m;
}
