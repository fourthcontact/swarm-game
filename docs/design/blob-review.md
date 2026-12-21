# Blob review: why one big mixed army wins, and what other games do about it (#456)

20 December 2026, at 224411d. A design memo: no mechanic is built and no number is changed. New measurements come from `plan-probe` with env overrides only (section 3). They are diagnostics, not proposals.

## Summary

- **The root cause is about place, not about units.** In Conquest there is no reason to be in two places at once. A nest is cheap to lose, quick to retake, and pays the taker at once. So the best plan is to put everything in one place, and every unit rule we add is used best by whoever has the most dots there.
- **Every other RTS that limits the deathball does it with at least one of three things:** income that is spread out and fragile, damage that grows with how tightly the enemy is packed, or a real advantage for a small force that holds ground. SWARM has weak versions of all three, and each one is capped or fades out.
- **The evidence agrees across four sessions of probes.** The only things that have ever lowered the blob's win rate are things that make it pay for being in one place: raids, outriders, Domination. The things that raised it were free defence (hunters, Doorstop).
- **A large map is not a fix.** The single blob does worse there, but playtesters answer by running two or three mixed blobs of 150 or more dots each. That is the same strategy, copied. It only works where the unit cap is high enough, on Large and Giant.
- **A focused, single-type strategy can't beat the blob today because it can't exist.** The map picks your unit mix. The one time a type choice was offered with a job attached (a Spire start, with siege), it won 46% of four-way bot matches and was removed for being too strong.
- **Best bet: make absence cost (direction 1).** Losing a nest should hurt at once, a small party should take an unguarded nest nearly as fast as a blob, and a nest taken from a player should not feed the taker straight away. Then give players the choice of type through capturing (direction 2), so the focused strategies have something to be.

## 1. What other games do

Sources are linked. Where a claim is common knowledge that the research pass could not open a source for, it says so.

### Classic RTS

- **StarCraft: Brood War.**
  - Splash that grows with density: siege tanks, psionic storm, lurkers, reavers. A packed army loses many units to one shot (common knowledge, no source opened).
  - High ground: units shooting uphill miss part of the time, so a small force on a ramp holds a larger one ([Blizzard guide](https://classic.battle.net/scc/GS/hc.shtml)).
  - Control friction: 12 units per selection and rough pathing mean a big army arrives in pieces ([tl.net](https://tl.net/blogs/226031-bw-selection-cap-in-sc2)).
  - Income needs several bases, and each base saturates. More bases are more places to defend ([Wayward Strategy](https://waywardstrategy.com/2020/07/06/anti-snowball-design/)).
  - The 200 supply cap is the same for both sides, whatever they hold.
- **StarCraft II.** It is the best-known deathball case. Unlimited selection and smooth pathing made clumping free ([tl.net thread](https://tl.net/forum/starcraft-2/349486-hots-breaking-up-the-death-ball)). Blizzard's answer in Legacy of the Void was not a unit counter. They cut the minerals per base so players must hold more bases, and added harass tools (ranged Warp Prism pickup, liftable sieged tanks) ([beta post](https://news.blizzard.com/en-us/article/18291111/beta)). The fix was about the economy and the map.
- **Age of Empires II.** Hard counters with large bonus damage (Halberdier +32 against cavalry) that a cheap unit carries ([forum](https://forums.ageofempires.com/t/how-does-countering-a-unit-work/84015)). Onagers are "strong vs. tight groups" ([Liquipedia](https://liquipedia.net/ageofempires/Onager)). The player picks what to train, so a counter is a decision.
- **Warcraft III.** Upkeep: above 50 food you keep 70% of mined gold, above 80 you keep 40% ([Blizzard](https://classic.battle.net/war3/basics/upkeep.shtml)). A maxed army taxes its own economy.
- **Company of Heroes.** "Blobbing" is a named problem there too.
  - Machine guns suppress grouped infantry, and the answer is to flank from two sides ([coh2.org](https://www.coh2.org/topic/55569/title/post/560572)).
  - Territory must connect back to the HQ. One cut-off point severs the income of everything behind it ([glossary](https://www.coh2.org/guides/5732/company-of-heroes-2-basic-concepts-and-glossary)).
  - Victory Points: the match is won by holding spread-out points over time, not by killing the army.
  - The defender reinforces at home, and the attacker walks.
- **Supreme Commander, Planetary Annihilation, Zero-K.**
  - Income is dozens of small extractors across the map, and raiding them is a standing job ([FAF guide](https://wiki.faforever.com/Play/Learning-SupCom/General-1v1-Guide)).
  - Zero-K simulates projectiles. A dense group blocks its own fire, and area weapons hit it harder. Its designers say this is aimed at Lanchester's square law ([Cold Take 6](https://zero-k.info/mediawiki/Cold_Takes/6_-_Physics_vs._Formulas)).
  - Zero-K gives every unit one job and one hard counter ([Cold Take 11](https://zero-k.info/mediawiki/Cold_Takes/11_-_The_Atomic_Solution_to_Monospam)).

### Dot and node games

- **Galcon.** One unit type, and no counters at all. Ships live on planets, and a planet's ships are its defence. Sending everything leaves the source empty, and the player sends a share, not all ([Wikipedia](https://en.wikipedia.org/wiki/Galcon)). The game is entirely "where are you not".
- **Mushroom Wars.** Villages make units up to a cap, so hoarding stops production. Towers shoot attackers in a radius and make nothing. Forges boost every unit you have ([Wikipedia](https://en.wikipedia.org/wiki/Mushroom_Wars)). Morale rises with captures and holds and falls with losses ([review](https://techraptor.net/gaming/reviews/mushroom-wars-2-review-mushroomy-mayhem)). Node types are a choice: you convert a building.
- **Eufloria.** Each asteroid gives its seedlings different stats, and defence trees throw explosive fruit at invaders ([Wikipedia](https://en.wikipedia.org/wiki/Eufloria)). Where a unit comes from matters, and a defended node punishes a plain rush.
- **Auralux.** One unit, one order. No anti-blob rule was found, and its play is known for mass. It is the control case: a dot game with nothing from this list ends up as SWARM's blob.
- **They Are Billions.** Swarms come from four or five directions at once, so one army can't answer ([guide](https://www.gamepressure.com/they-are-billions/infected-swarm-1/z3c592)).
- Rusted Warfare: nothing useful found.

### MOBAs and autobattlers

- **Dota and LoL split-pushing.** A team that loses the five-on-five sends one hero to hit towers in another lane. It works because towers are permanent losses, and the grouped team must turn back or trade ([guide](https://www.esports.net/wiki/guides/dota-2-split-pushing/)).
- **TFT.** Spacing is the counter to area damage, and clumping is the counter to divers. The right shape depends on the opponent ([guide](https://mobalytics.gg/tft/guides/positioning)).

### The principles, and SWARM's version of each

| Principle | Games | SWARM today |
|---|---|---|
| Income is spread out, and losing a piece hurts at once | SC2 LotV, SupCom, CoH, Galcon | Spread out, but not fragile. One of ten nests is 9% of production, and nothing at the supply cap. A blob retakes it in about 3 s |
| Objectives one group can't cover | CoH Victory Points, Dota towers, They Are Billions | Only in Domination |
| Damage grows with the target's density | BW, AoE2, CoH, Zero-K | Capped: Spear splash at 2 extra targets, Barrage on a damage budget, Nova radius capped |
| A small force holds ground against a big one | BW high ground, Mushroom Wars towers, Eufloria trees | Home armor 25%, fading out from minute 5. Level-2 turret is 5 dps on one target |
| The attacker's reinforcements lag | SC, CoH | Reversed. A taken nest spawns for the taker at once, at the front |
| Army size taxes the economy | WC3, CoH | Upkeep near the cap, fading with escalation. The cap itself grows with conquest |
| Control friction | BW | None, by design. Keep it that way |
| The player chooses a counter | AoE2, Zero-K, Mushroom Wars | The map chooses |
| Hidden information | most RTS | None. Not the cause (section 2) |

## 2. Diagnosis

### The root cause

Concentration has increasing returns at every layer of SWARM, and nothing pushes the other way.

1. **In a fight.** Lanchester's square law, plus the pack bonus, plus capped area damage. Elbow room (#511) is the one rule that cuts this, and it worked.
2. **On a nest.** `captureRate` (`src/sim/nests.ts:34`) is `0.12 + 0.025 × min(dots, 24)` per second. 24 dots drain a level-1 nest in 1.4 s and take it in another 1.4 s. 6 dots need 3.7 s for each step. Concentration takes nests 2.7 times faster, and both are fast enough that a nest is never safely held or safely lost.
3. **In the economy.** A capture gives +16 supply, a spawn stream, +15 energy and maybe a power, all at once (`nests.ts:217-229`), and it gives them at the front. The blob gets stronger as it advances. In StarCraft or Company of Heroes the attacker gets weaker with distance from home, and the attack runs out. SWARM has no such point.
4. **Across the map.** A medium map is 1650 px wide. A Swarmer crosses it in about 41 s, and the next nest is 5 to 8 s away. Quick defend (#523) answers anything within 10 s. The blob is never really absent from anywhere.

So Conquest is a one-front game. The win condition (eliminate everyone, or hold 70% of the nests) is also the thing a blob does best.

This explains the pattern in #527 and #529. A rule attached to a group helps the biggest group. A rule that defends for free removes the only cost the blob pays. What has worked is different in kind:
- **Elbow room** caps how much force fits in one place.
- **Outriders** take dots out of the blob and put them somewhere else.

Both are rules about place. Hunters and Doorstop were rules about groups.

### The questions from the brief

**Is the map too open?** Partly. What matters is the number of separate places, not walls.
- Heavy terrain changed nothing (blob 61% → 61%).
- Caves lowered the blob against bots (61% → 45%), but they lowered every proxy plan equally, and the bots' largest detachment rose from 115 to 179. That reads as the proxy handling tunnels worse than bots, not as chokes punishing blobs.
- On a large map the single blob falls to 39% and an even split rises to 78%. Don't read this as diversity. The split plan is two mixed blobs, and playtesters found the same answer on their own: two or three blobs of similar size. It needs a unit cap high enough for each to reach 150 or more dots, so it only appears on Large and Giant. The map made room for more blobs. It didn't make any other kind of army.
- Slowing every unit by 30% on a medium map (the same travel times as a bigger map, but no more nests) raised the blob to 77%. Distance alone does nothing.

**Is the lack of fog a factor?** No, not a main one. Galcon, Mushroom Wars and Eufloria have none and aren't blob games. Fog would cost readability and phone play, and it would hide raids from the casual player more than from the blob. Leave it.

**Are the types too alike?** In a fight, yes: flat multipliers of 0.5 to 1.7 fade as armies grow (#511). The bigger gap is that only two types have a job that isn't fighting (Raiders capture, Spears siege), and those are the two that have measurably mattered. In a mixed crowd the types are "more dots".

**Is there too little area damage?** There is little, and it is capped, but raising it is a weak lever alone. Quadrupling Spear splash moved the blob from 61% to 55% (inside the noise). A very large value (20 targets at full damage, and a Barrage budget ten times bigger) got 46%, and still didn't move a single 1v1 row. Both sides carry Spears, and the mixed blob carries the most. Area damage works in other games when it belongs to a place or to a choice (a tower, a sieged tank), not to every army equally.

**Does a bigger army snowball through captures, with no upkeep?** Yes, but upkeep isn't the fix. Raising upkeep from 0.5 to 0.9 did nothing (63%). Making supply nearly flat (100 + 4 per nest) left the blob at 61% and made matches two minutes longer. The snowball is in production and position, not the cap. The cap matters in one way: the winner sits at it from minute 8 (#511 review), so a lost nest costs them nothing.

**Is moving a big army free?** Yes. There is no supply line, no setup time and no stretch penalty, and quick march (#528) made the blob faster. That was right for feel. The cost should come from what the blob leaves behind, not from making it slower.

**Who chooses what to make?** The map. Starts are Hives, and the unit mix is the same from minute 2 to minute 9 (66/10/18/6, #511 review). Attunement was the menu answer, and playtesters ignored it. Yet the Spire start result shows type focus has real strength when a job comes with it (46% in four-way bot matches, `START_PICK` comment in `constants.ts`).

**Do powers favour the blob?** Less than before. #469 priced Surge and Fortify per dot. Nova and Barrage are still capped in ways that protect dense groups. Minor.

**Are fights decided by mass alone?** Mostly. +10% size is worth more than any counter swap (#511 review). Turning the pack bonus off moved nothing (59%). Mass decides fights in most RTS games. Those games make the fight one of several things going on.

## 3. New measurements

`plan-probe`, `RULES=tactical`, 120 games per row, so about ±9 points. The human proxy plays one plan against three Hard bots in a 4-player Conquest FFA (fair is 25%), then each plan plays the blob 1v1. All on medium maps unless noted. Baselines differ from the #527 tables, which used medium and large together: 42% there sits between this table's 61% (medium) and 39% (large).

| Condition (env override) | FFA blob | FFA split | FFA raid | 1v1 split | 1v1 raid | FFA median |
|---|---|---|---|---|---|---|
| Baseline | 61% | 69% | 70% | 38% | 63% | 7.3 min |
| Large map | **39%** | **78%** | 61% | – | – | 7.9 |
| Domination | **32%** | 28% | 44% | – | – | 5.4 |
| `CAVES=full` | 45% | 47% | 48% | 41% | 50% | 7.5 |
| `TERRAIN=heavy` | 61% | 66% | 66% | 27% | 55% | 7.0 |
| Units 30% slower | 77% | 73% | 77% | 40% | 59% | 8.5 |
| Spear splash ×4 (`PIERCE` 8 extra, 0.6) | 55% | 62% | 63% | 34% | 62% | 7.1 |
| Splash very large, Barrage budget ×10 | 46% | 57% | 59% | 42% | 55% | 7.1 |
| Pack bonus off | 59% | 65% | 63% | 44% | 58% | 7.8 |
| Upkeep 0.9 | 63% | 72% | 72% | 42% | 58% | 7.7 |
| Supply 100 + 4 per nest | 61% | 75% | 73% | 39% | 62% | 9.4 |
| `RULES=rush` | 69% | 80% | 78% | – | – | 7.3 |

Reading:
- **No fight-rule knob moves the 1v1 rows.** Split stays at 27–44% and raid at 55–63% under every condition. Splash, pack, upkeep and supply are not where the blob's edge is.
- **The single blob drops in Domination and on a large map,** but for different reasons. In Domination the plan that gains is the raid (44%), and the split doesn't (28%). On a large map the plan that gains is the split (78%), which is two blobs. Only the first is a different strategy.
- **"The blob proxy's win rate" is not enough as a measure.** A rule can lower it by turning one blob into three. Each prototype should also report what the winner's army looked like: its largest detachment's share of the army, and how mixed each detachment was.
- **A raiding plan beats the blob 1v1 in every condition but caves.** It is the one plan that has done so since the first baseline (#456), and hunters, which cancel raids, gave the blob 20 points (#527).
- Limits: a proxy against bots also measures the bots (#511 review). `LAYOUT=clusters` gave results identical to the baseline, so `plan-probe` does not seem to apply `LAYOUT`. Layouts are untested here.

Raw outputs are in the session scratchpad and are not committed.

## 4. Directions, ranked

### 1. Make absence cost (best bet)

**What changes.** Three small rules about nests, all Tactical:
- **A lost nest hurts at once.** When your supply cap falls below your army, the excess dots stop fighting at full strength, or drift home (the form needs a prototype). Today a capped leader loses nothing. This is #463's "harass cuts the supply cap", with a consequence added.
- **A small party takes an unguarded nest nearly as fast as a big one.** Flatten `captureRate`'s slope when no defender is on the nest. The blob keeps its speed against guarded nests.
- **A nest taken from a player lies dormant for a while** before it spawns or counts for supply. Retaking your own within that time is exempt. Neutral captures are unchanged, so the opening keeps its pace.

**Why the blob loses.** It holds the most nests and stands on one. Each raid now cuts its cap and weakens its army until it answers. To stop that it must leave garrisons, and then it is no longer one blob. Its own conquests stop feeding its advance, so an attack runs out and the defender's local spawns count. Focused strategies get strategic jobs without any new group behaviour:
- Raiders raid (outriders already do it without orders).
- A few Shields hold a nest cheaply, since elbow room caps attackers at 6 per Shield.
- Spears drain from a distance.
- Swarmers are the field army that punishes whoever spread too thin.

**Borrowed from.** SC2 Legacy of the Void (fragile, spread income), Company of Heroes (cut-offs, reinforcement distance), Galcon (what you send is what you don't defend with).

**Risks.**
- More fronts for the overwhelmed half of players. Attack alerts and quick defend (#523) are already in place, and outriders make the raiding side automatic. Hunters showed what must not happen: defence can't be free. Quick defend costs a move order and dots, which is the right price.
- A death spiral for whoever is behind. The cap penalty should hit only armies above their cap, and that is the leader (bots are at 90% of cap in under 15% of samples, the winning proxy in 79–100% late on).
- Dormant nests slow the end of a match. Fade the rule with escalation, as home armor does.

**Probe.** Three flags, default off. `plan-probe ffa` and `plans`, 200 games, medium and large, `RULES=tactical`.
- Pass: the blob falls to 35% or less in FFA on medium (61% now), and raid and outriders reach 65% or more against the blob 1v1 (63% and 57% now).
- `personality-probe` stays within ±8 of fair.
- Median length within one minute.
- The win must not come from more blobs. Report the winner's largest detachment as a share of its army and each detachment's type mix. An even split of mixed blobs beating the blob is not a pass; a raid or a type-focused plan beating it is.
- Re-run the hunters prototype as a control. If hunters still add 20 points, defence is still too cheap.

### 2. Type chosen by capturing

**What changes.** A neutral nest becomes the type of the dots that take it: the majority kind in the capturing group. Send Shields to a nest and it becomes a Forge. The start picker (#514) stays. Supply should then count by weight (`UNIT_STATS.weight` exists), because per supply slot a Shield is worth 2.3 to 3.8 Swarmers (#511 review) and an all-Forge army at the cap would be too strong.

**Why the blob loses.** It doesn't by this alone. This is what lets a focused strategy exist. The lazy blob captures with a Swarmer-heavy crowd and drifts to all Hives. A player who captures on purpose builds the counter, and elbow room already makes Shields beat Swarmers at every size. The counter wheel starts to act on plans instead of on single fights.

**Borrowed from.** Mushroom Wars (convert a building), Eufloria (the source decides the unit), AoE2 (you choose the counter).

**Risks.**
- A monoculture, if one type is simply best. The Spire start result (46%) says this is likely at first, and it needs the #511 numbers pass afterwards.
- Players may not notice. It needs a clear morph animation and no text.
- Attunement failed because it was a menu during a fight. This uses the capture players already make, and selecting a type is one tap on a chip (1–4). Still, no tester selected by type in the first playtest (#456). That is the real risk.
- Campaign unlocks are keyed by nest type. Keep it out of the campaign at first.
- It changes map outcomes, goldens and the tutorial's nest-type mission.

**Probe.** A proxy knob "capture with kind K first". `plan-probe ffamix` with blob, Forge focus, Spire focus and Den focus in one match, 200 games. Pass: no plan under 15% or over 40%, and the blob isn't first. Then `mix-probe` best-response sweeps to check that the best mix depends on the opponent's.

### 3. Objectives held at the same time

**What changes.** The cheapest step is to make Domination the default mode for Tactical skirmish and rooms. A deeper step puts two or three key nests into Tactical Conquest that pay supply or energy only while held uncontested.

**Why the blob loses.** It can stand on one key nest. Measured: the blob wins 32% in Domination against 61% in Conquest on the same maps and rules, and a raid plan wins 44%. This is the only tested condition where a non-blob plan beats the blob against bots by a clear margin while the blob sits near fair.

**Borrowed from.** Company of Heroes Victory Points, Dota towers.

**Risks.** Low for the default switch: no sim change. The user is fine with longer Domination matches. It doesn't touch unit types by itself, so it supports directions 1 and 2 and doesn't replace them. Conquest stays a blob game for those who pick it.

**Probe.** Already measured for the switch. Confirm with `plan-probe dom` and `dommix` at 200 games, on medium and large. For key nests in Conquest: a flag, then `plan-probe ffa`, with the blob at 40% or less on medium.

### 4. Area damage that belongs to a place

**What changes.** Leave unit splash alone. Give held ground the area damage: level-2 and level-3 nest turrets, capitals and Bastions hit everything in a small radius around their target, with no cap. Shields standing on their own nest could add to it.

**Why the blob loses.** Splash on Spears helps both sides, and the blob has the most Spears, which is why the splash rows barely moved. Splash on a held nest only ever hits an attacker, and it hits a packed one hardest. A small garrison on an upgraded nest then trades well against a crowd, so upgrading and holding become a plan (the "tall" player from #460).

**Borrowed from.** Mushroom Wars towers, Eufloria defence trees, StarCraft siege tanks, CoH machine guns.

**Risks.** Turtling and stalemates: Turtlers already win 41% in the personality probe. It must fade with escalation. It is a defence rule, so it needs the hunters check: it must cost upgrades and standing dots, not come free.

**Probe.** A flag on turret splash. Use the "assault" cases from the #529 probe (mixed field against a held nest), `plan-probe ffa`, and `personality-probe` with the Turtler at 35% or less.

### 5. More places on the map (weak: it makes more blobs)

**What changes.** Tactical prefers maps with more nests for each player, and more distance between each player's clusters: Large for four players, or Medium with five nests per sector. Fix `LAYOUT` in `plan-probe` first so Clusters and Hubs can be measured.

**Why the blob loses.** The single blob does: 39% on large against 61% on medium, with an even split at 78%. But the winner is still a blob player. Playtesters on Large and Giant maps run two or three mixed blobs of 150 or more dots, which the higher unit cap allows. Nothing here favours a focused or single-type force.

**Borrowed from.** StarCraft map design, SupCom's scale.

**Risks.** It doesn't meet the goal alone, and it costs phone readability and match length. Its use is as a setting for direction 1: with more places, a raid has more targets, and each of three blobs is a smaller answer to it.

**Probe.** `plan-probe ffa 200` for each size and layout, plus `ffamix`, where four proxies meet and bot weakness drops out. Report detachment count, size and mix, not only win rates.

### Not recommended

- **Fog of war.** Not a cause, and it costs readability.
- **More upkeep, or a tax on size.** No effect at 0.9.
- **Removing the pack bonus.** No effect.
- **More jobs inside a group.** Three failures share one cause.
- **Slowing the blob.** #528 was right, and slower units helped the blob here.
- **Stronger unit splash alone.** Weak and symmetric.

## 5. Order of work

1. Switch Tactical's default mode to Domination, if wanted (direction 3). No sim change.
2. Prototype direction 1 as three flags and measure each alone, then together. The dormant-nest flag is the smallest and the cleanest test of the "conquest feeds the front" claim.
3. If direction 1 passes, prototype direction 2 with supply by weight, then return to the #511 unit numbers.
4. Direction 4 only if holding ground is still too weak after 1.
5. Fix `plan-probe`'s `LAYOUT`, and add detachment count, size and type mix to its report, so "one blob became three" shows up as a failure.

Every sim step changes outcomes: old replays stop reproducing, and peers on another build are refused. Each is a Tactical rule key, off in Rush and in `RULES_DEFAULT`, so goldens hold until numbers are approved.

## 6. Option study for directions 1 and 2 (21 December)

Five agents prototyped options behind off-by-default flags and measured them with `plan-probe` (Tactical, medium, 120 games per row unless noted, about ±9 points). The prototypes are on local `proto/456-d1-*` branches and are not merged. This section overrides sections 4 and 5 where they disagree.

| Option | FFA blob (baseline 61%) | 1v1 raid vs blob (63%) | Verdict |
|---|---|---|---|
| **Drain enemy-held nests ×2, capitals ×1** (200 games) | 43% | 70% (outriders 64%) | The one rule that moves 1v1 toward raids. Split doesn't gain in 1v1 |
| Dormant nests after a capture from a player, 30 s / 90 s | no change / 68% | – | Fails. The blob wins the field fight, not through the spawns of nests it takes |
| Forced neutral period after a knock, 30 s | no change | – | Fails. Matches 1.2–1.8 min longer, and it undoes raids |
| Flatter capture curve on unguarded nests | – | no gain | Fails. Split 38% → 52–53%: it makes more blobs |
| Dots die or weaken when their origin nest falls | 59–68% | 55–58% | Fails. A penalty for losing a nest rewards taking one, and the blob takes the most |
| Excess dots over the supply cap decay (#463) | 63% | – | Harmless but idle: armies are over their cap 1–3% of the time |
| Dots fight weaker far from home | 59–68% | – | Fails. Free defence |
| Lose your capital and you're out | 57% | within ±4 | Fails. With four proxies, someone is out before minute 4 in 95% of games |
| Supply anchored to capitals | 58–74% | 63% | Fails. It feeds whoever takes capitals, and the split gains |
| Nests count only near, or linked to, a capital | 62–78% | 54–57% | Fails. Attacks run out for both sides, raids included. Bot matches 8.4 → 15 min |
| Nest converts to the type that captures it | 55–68% | – | Fails. The blob drifts to all Hives and Spires die out. Only an all-Raider plan beats it, and only 1v1 |
| Nest can only be taken by its own kind or its counter | 38% | – | Fails. Stalls: 26–40% of 1v1s drawn. It taxes pure groups and spares the mixed blob |
| Own kind captures faster | no change | no change | No effect: the blob always has 24 of the right kind |
| **Feed to retype** (a level-up fed 75% by one kind retypes the nest) | 61% | Spire feeder 62%, Den feeder 66% | The most even four-proxy FFA found: blob 32 / Forge 21 / Spire 23 / Den 24. A candidate for direction 2 |

What this changes:
- **Direction 1 is now one rule, not three.** Faster drain of player-held nests stays. Dormant nests, the flat capture curve and the supply-cap penalty are dropped. The claim in section 2 that conquest feeding the front is a lever was wrong: nests change hands about 6 times a minute, and the blob's edge is the field fight.
- **Direction 2 changes form.** Converting on capture fails. Feed to retype is the version worth a prototype, after direction 1. It would be a wire change, and its numbers need approval.
- **One decisive place helps the blob.** Three studies (tether, capital, expansion) found the same thing: the blob is the best tool for taking a single point, whether that is a capital, a home region or the nest an army came from. Absence only costs when what is left behind is spread out.
- **Faster drain is a partial fix.** It misses the FFA mark (43% against 35%). At ×3 it passes, but the split gains more than the raid.

Limits on all of it:
- **Bot awareness moves results by about 20 points.** Two lines of rule awareness in bot targeting did that in the expansion study, and a capital guard alone took the blob from 61% to 77%. Any rule must teach the bots in the same change.
- **Under faster drain every proxy plan falls against bots,** raid included (68% → 58%), and with four proxies and no bots it gave raids no gain. The clean evidence is the 1v1 rows.
- **No proxy plan garrisons,** so the answer to a raid is untested.
- **Not run:** the hunters control, Domination, teams, and whether a raid landing in about 0.9 s feels answerable on a phone (×1.5 is the fallback).

Next steps, replacing section 5's items 2 to 4:
1. Faster drain as a Tactical rule key behind a flag, with bots and a garrisoning proxy plan taught in the same change. Then 200-game rows, the four-proxy mix, the hunters control and a phone playtest.
2. Feed to retype as a prototype on top of it.
3. Domination as Tactical's default mode is still the cheapest step, and it is untouched by these results.
