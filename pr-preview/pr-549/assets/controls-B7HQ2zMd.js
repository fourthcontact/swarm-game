import{ad as l,i as h,c,A as e,ae as o,l as g}from"./index-CzLAKBn8.js";const b=`
  <dl class="controls">
    <dt>Drag</dt><dd>Box-select dots (and your nests)</dd>
    <dt>Hold Space + move</dt><dd>Paint-select dots under the cursor (great on trackpads)</dd>
    <dt>Click</dt><dd>Select a blob of dots · click a nest's center to select the nest</dd>
    <dt>Double-click / Z</dt><dd>Double-click a unit: all of that type on screen · empty ground or Z: all your dots</dd>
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
  </dl>`,m=`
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
  </dl>`,y="<dt>Ctrl / Alt + right-click</dt><dd>Send dots in a plain move, without the formation (Shields ahead, Spears behind) a mixed group takes. Cmd works too on a Mac</dd>",f="<dt>Double tap</dt><dd>Send the selected dots in a plain move, without the formation a mixed group takes</dd>";function p(t,s){const a=t?m:b;return s?t?a.replace("<dt>Tap a nest</dt>",`${f}
    <dt>Tap a nest</dt>`):a.replace("<dt>Q / E</dt>",`${y}
    <dt>Q / E</dt>`):a}const w=`<dt>K</dt><dd>Walls (Tactical): with Shields selected, press K or the Wall button, then drag a line for them to hold, or click one of your nests to ring it. A click elsewhere, K or Esc cancels</dd>
    <dt>Type buttons</dt><dd>Retype (Tactical): with your nests in the selection, box-dragged with dots or not, the four type buttons change what they make</dd>`,k=`<dt>Wall</dt><dd>Walls (Tactical): with Shields selected, tap Wall, then drag a line for them to hold, or tap one of your nests to ring it. A tap elsewhere cancels</dd>
    <dt>Type buttons</dt><dd>Retype (Tactical): with your nests in the selection, the four type buttons change what they make</dd>`,v=t=>`<dt>${t?"Ring button":"J"}</dt><dd>Convert (Tactical): selected dots walk into a Hive, Forge, Spire or Den of yours that you ${t?"tap":"click"} next, and come out as its kind</dd>`,S="<dt>Hold ` or 0</dt><dd>Tactical: see the whole map. Let go to return, or click a spot to go there</dd>",T="<dt>Pinch far out</dt><dd>Tactical: see the whole map. Tap a spot to go there; with dots selected, a tap sends them and returns</dd>",$=`<dt>Group labels</dt><dd>Tactical: click a label to select that group, or one shape in it for that type (Shift adds). Drag from a selected group's label to send it; Esc cancels</dd>
    <dt>Click a nest</dt><dd>Tactical: select nests alone to set their rally point. A box over dots and nests moves only the dots</dd>`,P=`<dt>Group labels</dt><dd>Tactical: tap a label's total to select that group, or one shape in it for that type, then tap where to send it or drag from the label. Tap it again to keep half of them, and again for all. An order lets go of the group</dd>
    <dt>Tap a nest</dt><dd>Tactical: select nests alone to set their rally point. A drag over dots and nests moves only the dots</dd>`,A={walls:!0,convert:!0,positioning:!0,small:!0};function R(t=l.on,s=A){const a=h();let r=p(a,t);s.positioning&&(r=r.replace("empty ground or Z: all","Z: all"));const i=(s.walls?a?k:w:"")+(s.convert?v(a):"")+(s.positioning?a?P:$:"")+(s.small?a?T:S:"");return i?r.replace("</dl>",`  ${i}
  </dl>`):r}const d=t=>Math.round(t/g),n=(t,s,a)=>`${t} more per dot${s!==t?` (${s} per ${a})`:""}`,u=`
  <p>Powers spend <b>energy</b>, which builds up over time and faster from kills and captures. Surge and Nova are always yours; each other power comes with holding a nest of its type, and a <b>level 3</b> nest makes its power last longer or reach farther.</p>
  <dl class="powers">
    <div><dt><b>Surge</b> <kbd>Q</kbd><span class="cost">${e.surgeCost}+</span><span class="from">always</span></dt>
    <dd>Your selected dots move ${e.surgeSpeed}× faster, hit ${e.surgeDmg}× harder and take ${Math.round((1-e.surgeArmor)*100)}% less damage for ${d(e.surgeTicks)} seconds. It costs ${n(e.surgePerDot,e.surgePerOwn,"Swarmer or Raider")}; short of energy, it surges the dots it can pay for.
      <i>Tip:</i> fire it as a fight starts, to catch a retreating group, or to dash across a rift.</dd></div>
    <div><dt><b>Nova</b> <kbd>E</kbd><span class="cost">${e.novaCost}</span><span class="from">always</span></dt>
    <dd>Sacrifices a fifth of your selected dots (at least 2; it needs 4) to blast every enemy around them and knock them back. Bigger groups blast wider, and tough units take extra damage.
      <i>Tip:</i> walk a big group into a packed enemy army or onto a nest's guards, then fire. A small group's Nova costs more than it kills.</dd></div>
    <div><dt><b>Fortify</b> <kbd>R</kbd><span class="cost">${e.fortifyCost}+</span><span class="from"><i class="n-sq"></i>Forge</span></dt>
    <dd>Your selected dots take half damage but move at ${Math.round(e.fortifySlow*100)}% speed for ${d(e.fortifyTicks)} seconds.${` A fortified Shield also takes ${Math.round(e.fortifyCover*100)}% of the damage to your dots around it.`}${` It costs ${n(e.fortifyPerDot,e.fortifyPerOwn,"Shield")}; short of energy, it fortifies the dots it can pay for.`}
      <i>Tip:</i> hold a nest against a wave, or push into turret fire. Don't use it to chase.</dd></div>
    <div><dt><b>Barrage</b> <kbd>F</kbd><span class="cost">${e.barrageCost}</span><span class="from"><i class="n-dia"></i>Spire</span></dt>
    <dd>Your nearest nest fires a shell that lands where you aim, inside the rings that show round your nests, and hurts only enemies. It flies for a moment first, and one shell has a damage limit, so it wipes out a small group but only dents a big one.
      <i>Tip:</i> clear a neutral nest's guards before you capture it, or break a group sitting on your nest. Aim at dots that are standing still.</dd></div>
    <div><dt><b>Blink</b> <kbd>G</kbd><span class="cost">${e.blinkCost}+</span><span class="from"><i class="n-tri"></i>Den</span></dt>
    <dd>Your selected dots jump a short way toward where you aim, even over walls.${` It costs ${n(e.blinkPerDot,e.blinkPerOwn,"Raider")}.`}
      <i>Tip:</i> get inside a fortress, take a nest from behind its defenders, or pull a losing group out of a fight.</dd></div>
    <div><dt><b>Lockdown</b> <kbd>T</kbd><span class="cost">${e.lockdownCost}</span><span class="from"><i class="n-oct"></i>Bastion</span></dt>
    <dd>A rival's nest stops spawning and can't repair itself for ${d(e.lockdownTicks)} seconds.
      <i>Tip:</i> lock the nest you're about to attack so no fresh dots defend it, or lock a rival's best nest before a big fight.</dd></div>
    <div><dt><b>Warp</b> <kbd>X</kbd><span class="cost">${o.cost}</span><span class="from">Large and Giant maps</span></dt>
    <dd>Opens a gate between two nests your team holds, at least ${o.apart} px of walking apart. After ${d(o.windup)} seconds it stays open for ${d(o.open)}, carrying up to ${o.capacity} of your team's dots in a quick burst. Your team's orders go through it whenever that's shorter; enemies only by ordering onto its ring. It closes early if either nest is lost or locked down, and you can open the next ${d(o.cooldown)} seconds after it closes.
      <i>Tip:</i> send help to a teammate across the map, or bring your army home to a far nest under attack.</dd></div>
  </dl>`;function C(t){const s=c(`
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
          ${u}
        </details>
        <h3>The map</h3>
        <p>Rock blocks paths (cave maps are mostly rock, with tunnels between chambers), purple nebula slows, red rifts burn the longer you stand in them. Hold a crystal or a supply drop alone for energy. Wild swarms and the Colossus fight everyone.</p>
        <h3>The campaign</h3>
        <p>The procedural campaign has its own How to play: Campaign, then Procedural campaign, then How to play, or tap <b>?</b> on a run's map.</p>
        <div class="row end"><button class="primary" data-a="back">Got it</button></div>
      </div>
    </div>`);return s.querySelector("[data-a=back]").addEventListener("click",t),s}function D(t){if(h())return C(t);const s=c(`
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
        ${u}
        <p class="hint">The procedural campaign has its own How to play, with a tour of its map: open it from the campaign's run list, or with <b>?</b> on a run's map.</p>
        <h3>Controls</h3>
        ${p(!1,l.on)}
        <div class="row end"><button class="primary" data-a="back">Got it</button></div>
      </div>
    </div>`);return s.querySelector("[data-a=back]").addEventListener("click",t),s}export{R as controlsHtml,D as howToPlay};
