# Design review: speed, the deathball, and other ways to win

December 2026, against `main` at 867f6e0. Four reviewers, each playing a player population: a competitive ladder player, a casual low-APM player, a 4X/deckbuilder strategist, and a party/team player. Claims below were checked against the code.

## Verdict

The playtest reading is right, and it's a design result, not only a skill gap. In the current rules, almost every system pays out for one thing: taking nests first, then moving one big blob. Speed matters in every RTS. Here it buys only one job (expansion order), so there is little to counter and little for a slower, thinking player to do instead.

Don't accept it as is. But the fix is not more randomness. Keep the speed, and make it spread over several jobs (harass, splitting, aiming powers, timing). Give the slower plans real payoffs: building up nests, choosing a unit doctrine, holding a region.

## Why wide plus one blob wins

### Expanding beats every alternative

| Spend | What you get |
|---|---|
| Capture a neutral (4 to 8 guards, `layout.ts:289`) | +1 production slot, +16 supply, +15 energy, map share toward the win, possibly a new power |
| Upgrade L1 to L2 (12 dots) | +0.5 production on one nest, +3 supply, a 5 dps one-target turret |
| Upgrade L2 to L3 (24 more dots) | +0.5 production, +3 supply, veterans (+35% HP) |

- Per dot spent, expanding is roughly 4 to 6 times better than upgrading.
- Supply settles it. 8 level-1 nests cap at 132. 5 nests all at level 3 cap at 130, after about 144 dots spent on upgrades (`SUPPLY.perLevel = 3`).
- Upgraded nests keep their level when captured, so a tall player is building prizes for the wide one.
- The width tax is small. At nests^0.9, ten nests produce like 7.9, and the exponent relaxes to 1.0 during escalation (`nests.ts:252`).

### Unit choice and powers also come from width

- Nest types are random, at most one Bastion and two of any other type per sector (`layout.ts:222`). You can't commit to a unit doctrine. You get counter units by owning more nests.
- Powers unlock by holding a nest of the matching type (`POWER_NEST`), so more nests means more powers.

### Nothing punishes a dense blob, and several things reward it

- Spear splash stops at 2 extra targets (`TRAITS.pierce.extra`, `combat.ts:174`), so a denser blob takes no extra splash.
- Barrage spreads a fixed 250 damage over everything it hits, "so a packed blob isn't wiped" (`POWER.barrageBudget`).
- Nova's radius grows with the caster's own selection: `min(140, 70 + 5√n)` (`novaRadius`, `commands.ts:138`).
- Surge has a flat cost whatever the selection size (`surgeCost`), so every power is worth more on a bigger blob.
- Swarmers get up to +70% damage when packed (`TRAITS.pack`).
- Capture speed rises with dot count up to 24 (`captureRate`, `nests.ts:31`), so the blob also takes nests fastest.
- With Lanchester's square law on top, splitting your army means losing two fights.

### The comeback rules are invisible and fade out

- `homeArmor`, `underdogEnergy` and nests^0.9 are real, but no player can see them, and they fade out between minutes 5 and 8 (`ESCALATION`).
- The player who is behind charges energy faster, but spends it on flat-cost powers over a smaller army.
- Only bots gang up on a runaway leader (`RUNAWAY`, `ai/bot/config.ts:230`). In an all-human room nobody gets a signal to do it.

### Thin expansions carry little risk

- The level-2 turret is a speed bump (5 dps, one target).
- Losing one of ten nests costs about 9% of production.
- A player at the supply cap barely notices lost production, because their nests aren't producing anyway.

## The balance tools can't see this

`personality-probe`, Normal bots, medium map, 40 games:

| | Rusher | Turtler | Expander | Opportunist |
|---|---|---|---|---|
| 1v1 win rate (fair: 50%) | 65% | 60% | 40% | 35% |
| 4 players win rate (fair: 25%) | 18% | 35% | 25% | 23% |

Among bots, Expander is not dominant. Bots don't play the human archetype: they split armies, garrison, and think on a timer. The human proxy (`src/proxy/proxy.ts`) does play it ("Expand fast, moving one big blob"), because it was built from the owner's recordings (#29).

So the first job is to measure the problem where it lives. Pit the blob proxy against proxy variants and bots, and sweep its action rate (`every`), before tuning anything. Every recommendation below should be judged against that baseline.

## Where the reviewers agree and disagree

| Idea | Ladder | Casual | Strategist | Party | Read |
|---|---|---|---|---|---|
| Area damage that scales with density | Top pick | n/a | n/a | n/a | Cheapest direct counter to the blob |
| Levels worth more; drop a level on capture | Yes | (Turtle play) | Top pick | n/a | Makes "tall" a real plan |
| Nest conversion (attunement) | Strong yes | Yes, if one slow decision | Top pick | Yes, for roles | Strongest consensus |
| Pre-match draft / doctrines (#108) | Yes if visible, new rules not bigger numbers | Yes, before the match only | Yes, as doctrines | Mid-match catch-up pick | Pre-match, shaped as doctrines |
| Power loadout trades | Yes, pre-match | Yes: fewer hotkeys | Yes, inside the draft | Yes, one swap | Fold into the draft |
| Clustered maps | Mildly positive | Yes | Secondary | Yes | `clusters` layout exists; use it more |
| Same-type nest grouping | No | Neutral | No: seed decides your doctrine | Fine | Skip; conversion does it better |
| More dramatic random events | No | No | No | Only if "earned" | Don't add coin flips |
| Accept speed dominance | No | No | No | No | Unanimous |

The party reviewer's test for an "earned" swing is worth adopting as a rule for any new event:
1. It's announced before it happens.
2. Everyone can see who it targets and why.
3. Someone has to act to collect it.

By that test the supply drop is good. The Colossus is not: the killing blow takes the whole reward, and the deathball usually lands it.

## Recommendations

Ordered by agreement, cost and risk. Items that change `src/sim/constants.ts` or bot knobs need probe numbers and an OK before they go in (CLAUDE.md).

### 0. Measure first

- Add proxy knobs: split into two groups vs one; a Raider detachment; an action-rate sweep.
- Record today's baseline: blob proxy vs each variant, and win rate against APM.
- Target after changes: no single plan above about 60%, and median match length within 10% of today's.

### 1. Cheap, high agreement

1. **Single-player game speed (0.5 / 0.75 / 1×).** `Session.speed` already exists (`src/game/session.ts:46`) and is used only by the menu demo. Presentation only: no sim change, off in rooms. Helps the overwhelmed half right away.
2. **Area damage that scales with density.** Let Barrage's budget grow with the number of units it hits, lift or raise the pierce `extra` cap, and price Surge per selected dot (for example 30 + 0.15 per dot) or cap Nova's radius growth. Enables split armies and a Spire/Barrage counter to the blob. Risk: Spears and Spires become must-picks; Swarmer packs need retuning. Measure with `power-value-probe` at army 40 vs 160, `matchup-probe`, and the split-vs-blob proxy duel.
3. **Make levels worth building and not worth stealing.** Raise `SUPPLY.perLevel` from 3 to about 8. Drop a nest one level when it changes hands. Optionally let level 2+ nests keep some home armor through escalation. Enables Tall, which counters raids. Risk: turtle stalemates; escalation and the 30-second hold push against that. Measure with `upgrade-probe` (target 45 to 55% for the upgrader), and Turtler vs Expander in `personality-probe`.

### 2. New systems, bigger payoff

4. **Nest attunement (conversion).** A new command: spend energy to retype an owned nest. It channels for about 10 seconds, stops spawning while it channels, can be contested, and resets the nest to level 1, so conversion competes with Tall instead of feeding Wide. Holding 2 or more nests of one type grants that kind a strain from `mods.ts` (2 Forges: Phalanx; 2 Spires: Barbed). Enables a unit doctrine that counters the opponent's mix, and makes scouting matter. Costs: a new `Command`, a `PROTOCOL_VERSION` bump, a bot heuristic, and UI on desktop and mobile. Measure with a new "specialist" bot personality: over 55% against Expander, under 45% against Rusher.
5. **Doctrine drafts: #108, reshaped.** Before the match, pick one of three combos, each shaped as a plan (Fortress, Raider, Specialist), not a random bundle. Opponents can see your pick. Power trades ("lose Blink, gain a stronger Fortify") live inside the doctrines. This trims the hotkey list for casual players. Measure with `reward-probe` per doctrine and a round robin of archetype bots.

### 3. Harass, comebacks and team roles

6. **Make harass hit the supply cap.** A drained or contested nest stops counting toward its owner's supply. Small groups drain control faster than today, relative to their size. Neutralizing an enemy nest pays capture energy ("pillage"). This is where speed should go: multi-pronged play, and Raider and Blink drops. Risk: more multitasking for the overwhelmed half, so pair it with clear alerts and bot-ally Defend flags. Measure with a Raider-detachment proxy (target 55 to 60% against the pure blob, not 90%), and `collapse-probe`.
7. **A visible bounty on the leader.** Past a nest share (reuse `RUNAWAY.share`), the leader's nests show a crown. Taking a crowned nest pays like a supply drop. Gives human players the gang-up signal only bots get today. Measure with `takeoff-probe`, `ffa-probe` and `dogpile-probe`.
8. **Fix the Colossus reward.** Announce its path toward the nest leader. Split the reward by damage dealt instead of the last hit, and give the leader energy only, like drops. Measure with `event-probe` at `EVENTS=normal` and `wild`.

### Maps

- Raise the odds of the `clusters` layout, or put it in a "Tactical" preset. Clusters turn "touch every neutral first" into "win a region".
- Don't group same-type nests. It lets the seed choose your doctrine; attunement lets the player choose it.

### A "Tactical" preset (optional)

One ruleset with a room and skirmish preset instead of split designs: the clustered layout, a longer opening (about 10 s instead of 3), capture at about 0.6× (`mods.captureRate` already exists, `nests.ts:190`), and a pre-match doctrine. Ranked or fast rooms keep the defaults. Measure the "overwhelmed" rating by APM bracket in playtests.

## Unit types barely matter

A later playtest finding: none of the 6 testers feel any reason to select a type group (1 to 4, Tab, double-click) and move it on its own. Winners move everything together. The numbers say they are reading the rules correctly.

### What the probes show

`matchup-probe` (pure armies, equal production time) shows a hard rock-paper-scissors: every pairing is 100/0. Real armies are never pure, so a new probe, `scripts/probes/mix-probe.ts`, fights mixed armies against a typical blob (40% Swarmer, 20% each of the rest, by production time). 10 trials each, at about 75 and 190 dots:

| Row army vs the typical blob | Win rate (75 / 190 dots) | Value margin |
|---|---|---|
| Pure Shield | 0% / 0% | −0.55 |
| Pure Spear | 0% / 0% | −0.55 |
| Pure Raider | 10% / 30% | −0.25 |
| Shield 60 / Spear 40 | 80% / 90% | +0.33 |
| Shield 50 / Spear 50 | 90% / 100% | +0.40 |
| Shield 40 / Swarmer 30 / Spear 30 | 70% / 70% | +0.40 |
| Typical blob, 35% bigger | 90% / 80% | +0.46 |
| Typical blob, Shields 50 px forward and Spears 50 px back | 50% / 50% | ~0 |

Value margin: the share of its starting value the row army keeps, minus the share its opponent keeps. +1 is a clean win.

Three findings:

1. **A pure counter army loses to any mix.** The rock-paper-scissors only works when one side has a single type, which never happens in play.
2. **Composition is worth a lot: about as much as a 35% bigger army.** But players can't choose it. It is set by which nests they hold, and the capital, the naturals and Bastions all make Swarmers. Bots counter-pick nests (`ai/bot/targeting.ts:171`). Humans just capture everything, which is the better play anyway, because each nest is worth more than its type.
3. **Nothing pays off for moving types separately.**
   - Formation adds nothing. Taunt makes enemies treat a Shield as if it were at 0.45 of its real distance, anywhere within their notice range (`TRAITS.taunt`, `combat.ts:72`). Shields soak fire wherever they stand.
   - Every unit shoots the nearest enemy, with taunt weighting (`scanTarget`, `combat.ts:34`). You can't send Swarmers to dive Spears, because they hit whatever is closest.
   - Spears get no payoff for range. They keep full damage up close, so holding them back gains nothing.
   - Powers cost the same however many dots are selected, so casting on a subgroup is worth less per energy point.
   - Splitting the army loses to Lanchester's square law.

So unit types matter in a decision players can't make (production), and they don't matter in the action the UI offers (selecting types in a fight).

### What the reviewers want

They agree on the diagnosis and split on where the skill should go.

- **Ladder player: in the fight.**
  - Taunt works only within about 40 px of the Shield.
  - Target choice prefers what a unit counters: divide the distance score by `DAMAGE_VS[attacker][target]`.
  - Spears get a payoff for range: less damage inside about 30 px, or more near their 52 px maximum.
  - Type-specific powers: Fortify only on Shields, and Surge's damage bonus only on Swarmers and Raiders. Or Surge priced per dot.
  - Then a Shield screen, kiting Spears and flanking Swarmers are each worth building, and 1 to 4 becomes the efficient way to cast.
- **Casual player: at a slower pace.** Mid-fight type micro is the hardest thing to ask of a trackpad or phone player, and making it pay widens the APM gap.
  - Let players set what a level-2 nest produces, with a short switch time while it doesn't spawn.
  - Counter-aware rally: fresh spawns join the front where they counter.
  - Show counters without text:
    - a distinct spark when a counter hit lands;
    - a small composition ring on each army;
    - a green or red edge on the target while dragging an order.
- **Strategist: give each kind its own job, not just a ratio.** Converting nests only to fix a ratio is bookkeeping, not a plan. A doctrine becomes a plan when each kind has a job somewhere else on the map:
  - Shields hold ground (with local taunt).
  - Spears siege, with bonus damage against nest control and turrets.
  - Swarmers win the open field.
  - Raiders stop fighting and become logistics: capture, pillage and scouting.
  - Set bonuses from attunement then reward building toward a job.
- **Party player: roles for teams.** Raiders already make a working teammate role: fast capture, triple count on supply drops, and Blink. A Shield and Spear "anchor" needs local taunt. Ally bonuses by type would help too: Swarmer pack bonus counting allied Swarmers, Bastion shields covering allied dots. Supporting a teammate's army then beats copying it. Risk: hard counters punish the friend who doesn't read the matchup, so keep them soft enough that a beginner's blob still works.

### Recommendations

These fold into the list above. Attunement (4) becomes a way to choose your mix, and is now backed by numbers: composition is worth about 35% army size.

9. **Make positioning matter in the fight.** Local taunt (a radius on `TRAITS.taunt`), plus a mild counter preference in `scanTarget`, plus a payoff for Spear range. Start soft. Measure with `mix-probe`:
   - the formation row should go from about 0 to a clear gain;
   - add a flank case (Swarmers coming in from the side);
   - the 50/50 Shield/Spear margin should fall below about +0.25, so composition no longer outweighs everything else.
10. **Give each kind a job beyond fighting.** Spears get a multiplier against nest control and turrets (siege). Raiders lean further into capture and pillage. A split army then has two tasks in two places, which is where speed should go. Measure with a split-vs-blob probe: a Shield screen holds while a Spear group breaks a nest, against the same budget moving together. Target: the split wins 60% or more.
11. **Type-specific powers.** Fortify only on Shields, and Surge strongest on Swarmers and Raiders, or Surge priced per dot (overlaps with 1.2). Selecting a type becomes how you cast well. Measure with `power-value-probe`, casting on the whole army vs on the right type.
12. **Show counters without text** (#295 style): counter-hit sparks, an army composition ring, and an advantage tint on order targets. Presentation only. Do this with 9, or the change stays invisible.

For players who don't want to micro, set what nests produce (4), counter-aware rally, and readable counters (12) carry the same idea at a slower pace. 9 to 11 serve the fast players. Both groups get a reason to care about type.

## Suggested order

1. Proxy knobs and the baseline (0).
2. Game speed (1.1): no sim change, so it can ship on its own.
3. Density-scaling area damage and level value (1.2, 1.3): small constant changes, proposed with probe numbers.
4. Attunement and doctrine drafts (4, 5): their own issues and design notes.
5. Unit roles: positioning (9) and readable counters (12) first, then jobs (10) and type-specific powers (11). Re-run `mix-probe` after each.
6. Harass, bounty and Colossus (6 to 8) once the core loop is retested.

Each sim item changes outcomes. Old replays stop reproducing, and peers on another build are refused, so each PR should say that.
