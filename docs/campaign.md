# Procedural campaign: design

Status: design agreed, not built yet. Tracking issue: #18 (part of #16). The build phases are listed at the end, one issue and PR each.

## The pitch
Each run is a new map of territories that a living blight, **the Bloom**, is steadily consuming. You fight your way across it with a few persistent **broods**, past rival **warlords** who hold their own domains, toward the **Bloom's heart**. You can't fight everywhere. Every territory you skip is eaten, and everything the Bloom eats makes the final battle harder.

Inspiration: *Bad North*. Its runs are about 2–3 hours of 2–3 minute island fights; the map closes behind you, there are checkpoint islands, gold from saved houses buys upgrades, and commanders are found and lost. Slay the Spire and FTL inspired the reward picks and route choices. SWARM's own additions:
- **The Bloom:** a PvE blight that consumes the map and hurts everyone.
- **Warlord domains:** you route through them or around them.
- **Broods as strains:** their upgrades change every unit of that kind in a battle.
- **Mixed battle types.**

**Target length:** 8–10 battles of 4–7 minutes each, about 45–60 minutes, with a mid-run checkpoint and save/resume.

## Words
Player-facing text uses one name for each thing (#298). The code and this doc still say *node* for a territory. Text helpers live in `src/campaign/` (`text.ts` for the run screens), and `tests/ui/campaigntext.test.ts` checks them for retired words and length.

| Thing | Say | Don't say |
|---|---|---|
| A point on the run map | **territory** | node, place, hop |
| What happens there | **battle** (verb: fight) | |
| Your force and its marker on the map | **swarm** | |
| One of your persistent groups of one kind | **brood** | squad, unit |
| Fielded strength in one battle | **army** (the brood pick's meter) | army for the roster |
| What the Bloom sends at you | **waves** | swarms |
| The ⛺ screen where biomass is spent | **camp** | camp for the start territory (it's **Start**) |
| A way across the map | **route** | road, way on |
| A battle's dots | **dots** | units |
| Other sides in a battle | **enemies** | rivals |
| A campaign leader with a domain | **warlord** | rival |
| A warlord's home territory / its walled capital | **stronghold** / **citadel** | fortress |

Keep prompts short: about 25 words for body text, 12 for hints, labels and buttons.

## Run map
One seed generates everything: map, battles and reward offers. The run is deterministic and shareable.

- **Organic layout:**
  - 24–31 territory nodes scattered with Poisson-disk sampling over a wide, irregular region.
  - Each node links to its natural neighbours (a Gabriel graph), so routes branch and rejoin. It is not a grid.
  - You start at the left edge; the Bloom's heart (★) is the furthest node across the map.
  - A new battle must lie ahead of you, within 70° of the line to the heart (#128). You can march back onto nodes you took.
  - So every node can be reached (#273):
    - nodes are only placed where the start sees them ahead;
    - every node has a link out toward the heart (#128) and a link in from a node it lies ahead of;
    - a node that could only get its way in by a crossing link is moved instead. A crossing link is the last resort, after 24 moves; it didn't happen in 2000 test seeds.
- **A turn:**
  1. Move to an adjacent node and fight its battle.
  2. The Bloom advances.
- **The Bloom follows you** (#88):
  - It waits in a band off the edge behind your start. Every node you leave starts it growing there, a turn later and a set distance each turn. So it spreads from where you came, whichever direction you went: an up-or-down route is as safe as one heading straight for the heart.
  - It's one body, not a cluster of circles: its parts fuse together, and its whole edge swells toward your trail, less the further away it is.
  - It swallows every node it reaches, so in time it eats the nodes you skipped.
  - Winning keeps you ahead. A lost battle leaves you in place while it closes in. On Gentle it advances only half a turn after a loss (#253).
  - The map shows a dashed outline of where it will reach next turn.
  - Swallowed nodes become Bloom territory and add to its strength.
  - Its speed is set per run: the fastest Bloom the shortest route survives when every hop takes 1 / pace turns, so the easier the run, the more room for lost battles.
- **Checkpoint:** one node per run. If you lose everything after reaching it, you restart from it once.
- **Node previews** show a few icons and one line, not a stats dump:
  - battle type;
  - the enemy (warlord colour and trait, or plain rivals);
  - Bloom pressure;
  - the map (size, caves or open);
  - the reward (biomass, a brood to rescue, a perk).

## Two systems: the Bloom and the warlords
They are deliberately separate, and each has one job.

| | The Bloom | Warlords |
|---|---|---|
| **Pressure** | Time: a clock that pushes you forward | Space: obstacles that shape your route |
| **Who it hurts** | Everyone, PvE: you and the warlords | You |
| **Where it shows** | Bloom pressure in battles near the front, and the finale | Their domain battles along the way |
| **Rule** | What you skip, it eats, and that's what makes the finale harder | Harder battles, richer rewards; fight through, go around, or let the Bloom take them |

**The Bloom in battle** (#65). It reuses the wild-swarm faction (`src/sim/events.ts`), and every faction is fair game for it.
- **Pressure:** the closer the Bloom is to a node (0 far, 1 when it falls next turn), the sooner and more often its swarms come (`bloomEvents` in `src/campaign/battle.ts`). Past 0.2 they're the Bloom's swarms, with their own cue. Far from the front they're the calm preset's wild swarms.
- **Strength:** every node the Bloom swallowed makes its swarms 6% bigger, up to double.
- **Previews:** the node card shows how near it is and how big its swarms are.
- The run-map music darkens with the pressure on the nodes you can move to, and Bloom battles keep it dark.

**Warlords.**
- **Who:** 2–4 named rival colours per run, each with one **trait**: a small, clear buff such as *Ironhide* (Shields +50% HP), *Swarmlord* (faster spawning, no powers) or *Raider-king* (Raiders capture even faster). Traits are the first slice of the champion modifiers planned for later.
- **Domain:** each warlord holds a cluster of 2–4 nodes around a **stronghold**. Domain battles have that warlord as the main rival, with its trait. They are harder, and they pay more: bigger biomass, rarer reward offers, rescuable broods.
- **Taking the stronghold** breaks the domain: its other nodes become ordinary, and you earn a big reward.
- **The Bloom erodes domains:** each swallowed domain node weakens the warlord, and if the stronghold is swallowed, the warlord is gone. "Let the Bloom deal with that warlord" is a real choice, at the price of a stronger finale.
- **Warlords don't move.** There is no map AI.

**Warlords as built** (#66, `src/campaign/warlords.ts`). Every number is provisional until #68.
- **Placement:**
  - 2–4 strongholds, at least 3 hops apart, in the middle of the map (never the start, the finale or the checkpoint).
  - Each has 1–3 linked neighbours as its domain.
  - Placement uses its own seeded stream, so the rest of the map is the same as without warlords.
- **Domain battles:** the warlord takes the first rival slot and fights with its trait and a fixed personality. The other rivals stay plain bots.
- **Strongholds and rewards:**
  - Strongholds keep the node's bot level but have at most two rivals (the warlord and one more): the fortress is what makes them harder (#100).
  - Biomass: ×1.3 in a domain, ×2 at the stronghold.
  - Rescue odds rise to 50% in a domain.
  - Offers after a win weigh rares 20% in a domain and 40% at the stronghold (10% elsewhere).
- **Erosion:** each domain node the Bloom swallows costs the warlord 10% of its production, down to 50%. If the Bloom swallows the stronghold, the warlord is gone.
- **Breaking:** taking the stronghold breaks the domain, and its other nodes become ordinary. You also get the warlord's **trophy**, a run perk worth about half its trait.
- **Finale:** living warlords with a domain node next to the heart take the finale's rival slots.
- **Readability:**
  - On the map, domains are washed in the warlord's colour and strongholds are crowned. A broken domain's wash turns grey; an eaten one loses its wash (#287).
  - The node card names the warlord, its trait and its erosion.
  - In battle, a sting and a toast play, and a HUD chip shows the warlord until it's eliminated.

| Trait | In battle | Trophy |
|---|---|---|
| Ironhide | Shields +50% HP | Shields +25% HP |
| Swarmlord | spawns 25% faster, no powers | +1 supply per nest |
| Raider-king | Raiders capture +50%, run +15% | Raiders capture +25% |
| Longspine | Spears reach +20% | Spears reach +10% |
| Stormcaller | energy +40% | energy +20% |
| Broodmother | capital +1 level, +2 supply per nest | capital +1 level |

**Fortress styles** (#67): every fortress (strongholds, and yours when holding the line) rolls its own style.

| Style | Shape |
|---|---|
| Ring | lobed, never a perfect circle |
| Horseshoe | open front behind barricade lanes |
| Keep | a second inner line |
| Bastioned | spurs funnel you into each gate |
| Broken walls | gaps, with cover outside |

Each also rolls its radius (±15%), 2–3 gates (one always facing the middle), the gate width and some cover. Everyone who has to must still be able to walk in, or the gates widen, then fall back to a plain ring. Review them with `?fortress`.

**Stronghold battles** (#100, `src/sim/modes/fortify.ts`).
- **The map:** the usual generated map, then fortified on its own seeded stream.
  - The warlord's capital becomes the **citadel**, a normal level-1 capital, inside a ring of walls.
  - The ring has three gates that face the middle of the map.
  - Two more of the warlord's nests sit inside: a Bastion and a Forge or Spire. Its starting army is spread over the three (10 + 7 + 7) so a rush can't take the citadel. Those garrisons grow with the army you bring (×1 up to 32 units, then in proportion).
  - In its stronghold, the warlord turtles: it values nests more than 520 px from the citadel at a third, and spawns at 70% (it starts with three nests).
  - In the first playtest, a level-3 citadel, 30% kept home and the whole army defending made it near impossible. Neutral inner nests then made it rushable in 30 s.
  - Anything else in the way is cleared, and there are no caves.
  - Every other capital must be able to walk in, or the gates widen.
- **The win:** a human who takes the citadel wins, even with rivals left. A rival taking it wins nothing, and the usual win rules still apply too.
- **The defence:** the warlord keeps 15% of its army at the citadel, and defends it first, from up to 700 px away.
- **Shares:** a stronghold always uses the conquest share (80%), even on a domination node. The warlord starts beside its inner nests, so half the map would be a head start.
- **Readability:**
  - The citadel is crowned, with an edge marker when it's off screen.
  - The HUD chip shows "Take the citadel" with a capture bar.
  - A horn sounds when you reach it, and a fanfare when it falls.
- **In every domain battle,** the warlord's units have a dark rim plus their trait's look:

| Trait | Look |
|---|---|
| Ironhide | plated Shields |
| Swarmlord | Swarmers pulsing together |
| Raider-king | long Raider streaks |
| Longspine | spiked Spears |
| Stormcaller | sparks |
| Broodmother | a throbbing capital |

  The warlord's capital wears a crown.

## Battles
Each node turns into a `MatchSetup` (`src/sim/setup.ts`) plus an objective. Objectives are checked inside the sim, so battles stay deterministic and testable headless.

- **Conquest:** eliminate the rivals, or hold 80% of the nests for 30 seconds, so two turtling rivals can't stall it.
- **Domination:** hold the share of nests (`domShare`) for the countdown. Shorter and racier.
- **Hold the line** (#67, `src/sim/modes/siege.ts`):
  - **Placement:** at most one per depth, past the first, never in a domain. You start dug in behind your own fortress: the same procedural walls as a stronghold, around you.
  - **The waves:** the Bloom comes in waves on a schedule rolled up front.
    - Each wave hunts your capital; Raiders go for your outer nests first.
    - In a siege only, the Bloom's waves tear your nests down to neutral, though they never take them.
    - **No rival.** In the first playtest, a rival took the whole field while you held the walls.
    - **Bloom nests:** the field's neutral nests are the Bloom's (ringed red). Waves emerge from them (from the map edge once you've taken them all), and each one it still holds makes every wave 14% bigger, so sallying out between waves to take them thins the waves. A nest left unowned goes back to the Bloom.
    - **Boons:** every other wave, pick 1 of 3 within 10 s, or the first is taken for you:
      - Reinforcements: a fresh brood now;
      - Hatcheries: +20% production;
      - Surge of power: full energy;
      - Raise the walls: your capital and inner nests go up a level.
  - **Win:** your capital is yours when the clock runs out (3–5 minutes by depth). If it falls you have 20 s to retake it; nothing else ends the battle.
  - **Wave kinds:**

    | Kind | Units | Joins at depth |
    |---|---|---|
    | Swarm | Swarmers with a few Raiders | from the start |
    | Brutes | Shields | from the start |
    | Raiders | Raiders only | from the start |
    | Spears | Spears | 0.35 of the way |
    | Pincer | two half-size swarms from opposite sides | 0.35 of the way |
    | Colossus | a Colossus with an escort | 0.65 of the way |

    The first wave is always a swarm, and no kind comes twice running. A wave is a quarter to a half again bigger each time.
  - **HUD:** a walking timeline at the top. Each upcoming wave is an icon (by kind, sized by strength) sliding toward the arrival line. The clock sits at the end, with a red "Retake your capital" countdown if it falls.
  - **Sounds:** the wave horn, ticks for the final 10 s, a capital alarm, and line held.
  - **Probe:** `scripts/siege-probe.ts`, with `IDLE=1` to give no orders at all. Over 10 seeds, doing nothing holds 0 and the proxy holds 6. Tune by playtest (#68).
- **Difficulty** rises with the distance travelled: bot difficulty, rival count, production (`PlayerSetup.prod`) and Bloom pressure.
- **Ruleset** (#520): a run picks Rush or Tactical in the starter pick, next to its difficulty, and every battle of the run plays it (`runRules`, `battleRules` in `src/campaign/run/types.ts`).
  - Tactical is the default. The difficulties were tuned with it (#519), when it still had Spear siege (#468).
  - Campaign battles never have the start picker: the run's broods decide the starting army.
  - The run stores its ruleset (`RunState.rules`). A run saved before rulesets has none and plays Tactical, as it was played.
  - Rush difficulty isn't calibrated yet: its runs use Tactical's numbers.
- **Later:** team battles (2v2 with an ally) and champion modifiers on any rival.

## Broods
Persistent named squads, each of one unit kind: Swarmers, Shields, Spears or Raiders.
- **Choose before a battle:** you pick up to 3 broods to field. They become your starting army, which replaces `START_UNITS` with a per-player starting army in `MatchSetup`.
- **Size sets production (#276):** your nests spawn faster the bigger the army you field: ×(1 + 0.01 per dot above 32), up to ×1.5 (`BROOD_PROD` in `src/campaign/battle.ts`). Smaller armies and the militia spawn at the usual speed.
  - Without it, a brood's 18–56 starting dots were a few percent of the 800–1800 units a battle spawns, and a bigger army barely moved the odds, so growing broods wasn't worth the biomass.
  - It's measured from a typical army, not from zero, so most battles get only a little easier. A slowdown below 32 was tried and dropped: new runs start at 24 dots and lost more of their first battles. `scripts/army-probe.ts` has the numbers; the other ideas it tried (all-veteran broods, slower production for everyone) didn't help.
- **A brood is a strain:** its mutations apply to every unit of its kind you spawn that battle, not just the starting dots.
  - A match spawns hundreds of units from nests, so upgrades that only touched the opening army would fade within a minute or two.
  - Strains also tie into routing: Spears need a Spire on the map, and previews show each map's nest mix.
- **Size from survivors:** after a battle, a brood's size is set by how many of its dots survived, up to a cap. Veterancy rises with wins.
- **Losing a battle** wounds the fielded broods (they sit out one battle). A brood that ends a battle with almost no survivors dies.
- **Fighting a lost battle again** (#253): a lost battle is a whole turn (wounds, salvage, the Bloom), and it seals its node: a padlock on the map, amber with its shackle lifted while a retry could reopen it, grey and shut once it can't (#287). Only biomass opens it again, from the node's card while you stand next to it. A run has a few retries by difficulty (Gentle 3, Standard 2, Hard 1, Brutal 0). A retry costs half the node's reward (at least 10), and half again for each retry of the same battle, however long ago. The finale pays no reward, so its retry is priced off the map's richest node. A campaign battle has no Restart in the pause menu: retreating is a loss like any other. Closing or reloading the page mid-battle is a retreat too (#266): the run saves the battle as it starts, and resuming the run settles it as a loss before the map opens. The page keeps the finale's heart damage on the save whenever it is hidden, so a closed finale wounds the heart as Retreat would. A battle already decided when the page closed (during the pause before the debrief) counts as it ended. With the run open in two tabs, the first tab to settle a battle wins; the other's result is dropped. A checkpoint restore doesn't give retries back.
- **New broods** come from rescue rewards, often in warlord domains.
- **The run ends** when you have no broods left to field, or no way on: the heart is out of reach, and no sealed node in reach can be reopened, with the biomass you have or could still earn in a battle in reach (#253). The map checks this too, and so does closing the camp, since spending can leave you short of a retry's price. The camp warns you first. The checkpoint saves you once.
- **The debrief** (#272): after a battle the run goes on from, a card says what changed (`src/ui/campaign/debrief.ts`).
  - Lines come in order of importance (`src/campaign/debrief.ts`): warlords broken or eaten, broods wiped out, wounded, rescued, made veteran, then the biomass gained or salvaged, a sealed node's retry note and a checkpoint reached. Broods that grew, shrank, held or recovered come last, in a quieter list.
  - The lines show one at a time, each with its sound, and the biomass counts up. A tap or a key shows the rest at once. With reduced motion, everything shows at once, with only the top line's sound.
- **Transitions** (#299): the campaign fades through black between the run map, a battle, the debrief, the picks and the hub (`src/ui/common/fade.ts`). The veil takes taps while it shows, so a button can't fire twice. A turn's Bloom advance waits for the map to fade in. The node card and the camp rise in; on an upright phone the card slides up as a sheet. With reduced motion there are no fades, and the run map skips the march, camera flights and the Bloom's advance, showing where they end.
- **The node card** (#272): first what the node means for you (what losing costs, or why you can't go there), then the battle's details, then the buttons, always in view. Its text comes from `src/ui/campaign/nodestatus.ts`. On an upright phone the card is a sheet over the lower part of the map, and the map glides the chosen node into view above it.
- **The brood pick** (#295): Fight on the node card opens it (`src/ui/campaign/broodpick.ts`, numbers from `src/ui/campaign/fielding.ts`). It shows the stakes on the broods rather than explaining rules above them:
  - **Army meter:** the dots the pick starts with, and the spawn bonus they give (#276). A mark shows where the bonus starts, so picking more broods visibly fills it.
  - **Brood tiles:** portrait, size bar, strains, and an "if lost" chip with the size a loss would leave, or ☠ when it would die. "★ next win" marks a brood one win from veteran. A win's size isn't shown, because it depends on survivors.
  - **Picking:** tap to toggle. When the pick is full, tapping another brood swaps out the latest pick. Under Lone wolf it works like a radio button, and each tile shows the size it fights at.
  - **Wounded broods** sit in a short list below, with the battles they rest and a Heal button when you can pay. Healing never spends what a sealed node's retry needs.
  - With every brood wounded, a Militia tile takes the place of the broods. The rules are three short lines behind ⓘ. One line under the buttons gives what a loss costs, in amber only when retries are nearly gone.
- **The camp** opens from ⛺ in the top bar, which also shows your biomass, or by tapping your swarm.
- **The defeat screen** (#271): a lost run gets a full screen (`src/ui/campaign/defeat.ts`), not a debrief card.
  - The run map fills it: the Bloom rolls over your camp and your swarm dims out. With reduced motion, only the last frame.
  - It says why the run ended (your last brood, or the Bloom closing the way on), what the last battle did to your broods and warlords, and any biomass it salvaged.
  - The run in numbers (`src/campaign/defeat.ts`): difficulty, seed, turns, battles won and lost, biomass gathered, the broods lost by name, warlords broken, and how many hops from the heart you got.
  - **New run** (a new seed) and **Same seed again** open the starter pick ("Choose your broods") with the run's difficulty already chosen. **Campaign** goes back to the hub. A playtest run only goes back.

## Biomass and the camp
Biomass is earned per battle: nests held at the end, survivors, and speed. You spend it at a short camp screen between turns:
- heal a wounded brood;
- grow a brood's size cap;
- unlock a nest type or a power for the run (you start with Hive, plus Surge);
- reroll a reward offer;
- fight a lost battle again (see Broods).

## Rewards
After every won node, **pick 1 of 3** offers.
- **Rarity tiers:** common, uncommon and rare.
- **Where rares come from:** warlord domains and strongholds weight the offers toward rare.

**The full pool is 43 items.** v1 shipped the 25 numeric ones. The other 18 add rules to the sim (#60). They're built in three parts: strains, then power variants, then perks and pacts. Items marked *(built)* are in the pool.

| Family | **v1 (25)** | **Behaviour (18)**, #60 |
|---|---|---|
| **Swarmer strain** | *Frenzy* (bigger pack bonus); *Lean* (+speed, −HP); *Thick hide* (+25% HP, −speed) | *Swarm-call* (built: a dying Swarmer rouses Swarmers within 70 px, +25% damage and +20% speed for 2 s) |
| **Shield strain** | *Plated* (+HP); *Bulwark* (draws fire from further away) | *Spikes* (built: a quarter of each blow comes back at the attacker); *Phalanx* (built: −8% damage taken per Shield beside it, up to 3) |
| **Spear strain** | *Barbed* (wider splash); *Longshot* (+range, −dps); *Quickdraw* (faster shots) | *Piercing* (built: shots run on 90 px past the target, hitting up to 3 more along the line) |
| **Raider strain** | *Saboteur* (even faster capture); *Fleet* (+speed) | *Skirmish* (built: below 35% HP a Raider falls back to its nearest nest, heals there, and returns at 90%; new orders don't call it back); *Arsonist* (built: enemy nests with your Raiders on them drain 60% faster) |
| **Power variants** (one per power at a time) | Barrage *Heavy shell* (bigger damage budget); Nova *Wide* (wider, weaker); Surge *Overdrive* (longer, cheaper); Blink *Long jump* (+range); Fortify *Root* (can't move, much tougher); Lockdown *Long* (longer duration) | Barrage *Cluster* (built: three smaller shells in a triangle round the target, landing one after another) and *Scorch* (built: a weaker blast, then the ground burns for 6 s); Nova *Implode* (built: pulls enemies in, −25% damage); Surge *Mend* (built: heals 35% of HP over the Surge instead of the speed boost); Blink *Echo* (built: see-through ghosts stay behind for 4 s and draw fire like Shields; they never fight, capture or count toward the army); Fortify *Thorns* (built: fortified units send 30% of each blow back); Lockdown *Siphon* (built: 20% shorter, drains 1.2 energy/s from the nest's owner to you) |
| **Nest and economy perks** | capitals start at level 2; Bastion turret +range; +1 supply per nest; crystals charge 25% faster; +15% energy income; faster capture at every nest | *Kind skies* (built: supply drops land near you instead of the weakest player, and you take them 50% faster); *Old blood* (built: level-2 nests spawn veterans too) |
| **Pacts** (strong, with a drawback) | *Glass swarm* (+30% damage, −20% HP); *Hunger* (double biomass, but the Bloom advances faster); *Lone wolf* (field 1 brood only, but it's huge) | *Blood price* (built: powers cost one unit per 6 energy instead of energy: a group power pays from its group, others from your units nearest the target); *Scorched earth* (built: captured nests start half-held and must recover before they spawn, but you spawn 20% faster); *Feral* (built: no powers, +25% production; it shuts out power variants and Blood price) |

- **Builds emerge:** a Spear strain plus Heavy-shell Barrage plays very differently from Lean Swarmers plus Overdrive Surge. With 25 items and 3 offers per pick, a run of 8–10 picks sees most of the v1 pool. The later items are what keep runs varied over many plays.
- **Rarity comes from measurements, not guesses.**
  - A headless reward-impact probe plays the same seeded battles with and without each item, the same A/B method as `scripts/choke-probe.ts`, and reports the win-rate and margin change per item.
  - The most impactful items become rare; the weakest get buffed or made common. Pacts are judged on net impact after their drawback.
  - The probe is `scripts/reward-probe.ts`: the human proxy against a Brutal rival, with and without each item, and a suggested tier from the thirds. The sweep that sets the tiers is part of #68; until then the tiers are provisional, marked as such in the code.
- **In the sim:** a deterministic per-faction modifier table (`FactionMods` in `mods.ts`), read where stats are used (`combat.ts`, `movement.ts`, `nests.ts`, and the power code in `commands.ts` and `step.ts`). The v1 items are all numeric multipliers; the behaviour items switch on rules in the same places. Champion modifiers on enemies will reuse the same table.

## Finale: the Bloom's heart
- **Map:** a large map overrun by the Bloom, with its swarms at full pressure. The heart, a rooted boss (`src/sim/modes/heart.ts`), sits near the centre.
- **Bloom nests:** the 2–4 neutral nests nearest the heart that can be walked to from it. While the Bloom holds them, they release swarms and **shield** the heart: while any one of them stands, it takes no damage at all (#252). Take them all, then strike. Units don't fire at a shielded heart on their own, so they pass it by on the way to the wards. A ward once taken stays down, even if it goes wild again.
- **The heart fights back:**
  - a **pulse:** a telegraphed shockwave (pull back during the wind-up);
  - **spore lobs** at the thickest crowd;
  - **defenders** called up when it's pressed;
  - at **66% and 33%** health, it rages: a burst of defenders, every Bloom nest releases, and its swarms rally home.
  - Left alone it regrows, but never past a phase it has lost.
- **Strength:** the nodes the Bloom ate add health to the heart (6% each), more Bloom nests, and bigger swarms.
- **Winning:** on Gentle, Standard and Hard, your killing blow wins. If a rival lands it, the battle goes on as a normal one. On Brutal, the heart's death only opens the fight: the rivals must be beaten too. Losing all your units and nests still loses.
- The `?heart=N` dev link jumps straight into a finale, with the Bloom fed by N nodes.
- **Rivals:** one bot level above the run's hardest regular node, at most Brutal (#252). Every difficulty's finale fields two Brutal bots, so it's the hardest battle of the run. Runs saved by older builds get these rivals when they load.
- **Warlords:** any still alive whose domain borders the heart join as rivals. They suffer the Bloom too.

## Sound and music
Every new sound is procedural WebAudio in `src/audio/sfx/` (the run map's in `runmap.ts`, the Bloom's in `bloom.ts`), called through `AudioEngine`, on the score's scale so nothing clashes, and gathered into one named catalog so each can be tuned by hand. Each build phase adds the sounds for what it ships.

| Where | Sounds |
|---|---|
| **Run map** | node hover and select; the move along a path; an ordinary **battle fading in** (a low swell and a drum hit); the **Bloom advancing** (a low swell at the end of each turn); a **node swallowed** (a wet crunch); entering a **warlord domain** (that warlord's sting); checkpoint reached |
| **Rewards and camp** | cards revealed; a pick, with chimes by rarity; reroll; biomass spent; brood healed; brood grown; pact taken (a darker tone) |
| **Broods** | brood wounded; **brood lost** (a toll); brood rescued (a fanfare); brood made veteran (two rising notes) |
| **Battles** | warlord trait announced at the start; Bloom swarm arrival (a variant of the wild-swarm cue); **Hold the line**: wave horn, final-10-second ticks, line held; the **Bloom's heart** pulse and its death |
| **Run results** | run won (its own cadence, after the battle's victory); a warlord's stronghold eaten by the Bloom (a node swallowed); run lost (with the music darkened under the defeat screen, and a node swallowed as the Bloom covers your swarm); checkpoint restart |
| **Hub** | resume, new run, delete (with a weightier confirm) |

- **Run-map music:** a calmer variant of the score that darkens as the Bloom gets closer. It uses the music themes from #57 if they exist by then.
- **Finale:** gets its own theme.

## Saves and the hub
- **Storage:** run state lives in localStorage and is saved after every step.
- **Several active runs at once:**
  - The hub lists them with seed, depth, broods, last played, and a small map thumbnail.
  - You can **load** (resume), **delete** (with a confirm) or **start a new one**.
- **History:** past runs (won or lost) are listed with their seeds, plus a seed field to replay a run.
- **Run history on the run** (#271): `gathered` (biomass earned from battles, spending aside) and `fallen` (broods that died). Both start with the run: a run from an older build doesn't start them partway, and its defeat screen shows dashes. A checkpoint restore keeps `gathered`, and takes the broods it brings back off `fallen`.
- **Robustness:** each run lives under its own versioned storage key, so one bad save can't break the others.

## Testing
- **Run probe:** plays whole runs headlessly, with a bot in the human seat and a simple routing policy. It checks:
  - the difficulty curve and run length;
  - how often runs die;
  - how often warlords get fought, avoided, or eaten by the Bloom;
  - whether any reward is a must-pick.
- **Reward-impact probe:** an A/B for each item, which sets the rarity tiers.
- **Beatable tests:** every battle type gets one, the same pattern as `tests/tutorial/tutorial.test.ts`.
- **Map tests:** every generated run map is connected, every node can be reached from the start, and the heart is reachable before the Bloom closes the route.

## Build phases
Each phase ships something playable and includes its own sounds.

1. **Run skeleton:**
   - run-map generation (`src/campaign/run/`, pure and seeded) and the run-map screen;
   - the Bloom front advancing and swallowing nodes;
   - Conquest and Domination nodes scaled by distance;
   - a plain finale battle, with a fixed starting army;
   - save/load/delete for multiple active runs, with the hub in the Campaign menu.
2. **Broods and biomass:**
   - per-player starting army;
   - brood choice before a battle;
   - survivors become size, plus wounds and death;
   - the camp screen;
   - the checkpoint, and the run ending when no broods are left.
3. **Rewards:**
   - the `FactionMods` table;
   - the pick-1-of-3 screen with rarity;
   - the v1 pool of 25 items, with provisional tiers.
4. **The Bloom as PvE:**
   - Bloom pressure via wild swarms;
   - Bloom strength from swallowed nodes;
   - the Bloom's-heart finale.
5. **Warlords:**
   - domains and strongholds;
   - traits;
   - domain battles and rewards;
   - breaking a domain;
   - the Bloom eroding domains;
   - previews.
6. **Hold the line:**
   - the sim objective and timer;
   - waves;
   - a HUD countdown;
   - a beatable test.
7. **Balance:**
   - the run probe;
   - the reward-impact probe, which sets the rarity tiers;
   - tuning the curve, rewards and run length.

**Later:**
- the other 18 rewards;
- champion modifiers on any rival;
- team battles;
- warlord memory (nemesis);
- meta progression between runs.
