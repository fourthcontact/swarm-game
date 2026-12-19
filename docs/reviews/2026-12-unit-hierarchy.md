# Unit hierarchy: why the counter wheel breaks, and options (#511)

December 2026, on `feat/456-strategy-diversity` at c81cdbc. Part of #456. New tool: `scripts/probes/hierarchy-probe.ts` runs one pairing at one budget and reports how the fight went. `mix-probe` now takes `MIXES` and `BASE`, and every probe takes `UNITS`, `DVS` and `PACK` (README > Tools). Spikes on Shields were tested with a local patch to the default faction mods, which is not committed.

## Summary

- `matchup-probe` reproduces the #511 table exactly. One correction: the 50/50 at 250 and 400 s comes from the arena, not the units. In a bigger arena, Swarmers win 87 to 97% at those sizes.
- In a straight fight, Shields and Swarmers are close to even. The Swarmer pack bonus (×1.65 on average while firing) cancels the Shield's counter multipliers (1.4 dealt, 0.6 taken), with a little to spare. Shields win small fights only because a small Swarmer group isn't fully packed yet.
- Taunt and the counter lean (#467) do nothing in a one-kind fight, because there is no other target to pick.
- Every flat counter multiplier weakens as armies grow: the side with more, smaller units gets more of them in reach of each target. Spikes on Shields was the only lever tried that held at every size.
- In mixed armies the wheel barely matters today. What decides a fight is fighting value per production second (Swarmers first, Raiders far last), not the counters. Raiders in a charging army cost about as much as a 35% smaller army.
- No option tried makes attune pay. With attune on, the blob proxy wins 74 to 80% in every option, against 65 to 68% with attune off. So fixing the wheel alone won't give attune a job. The attune bot rule and Raiders in fights also need work.

## 1. The current balance

`matchup-probe <budget> 40`: equal production time, in the open. Each cell is the row's win rate. `hierarchy-probe` adds the margin: the row's surviving share minus the other side's, averaged (+1 is a flawless win). Up to 150 s the arena is the probe's 800×500. The 250 and 400 s columns use 1600×1000 (see below).

| Budget | Swarmers / Shields / Spears / Raiders | Shield > Swarmer | Spear > Shield | Swarmer > Spear | Raider > Spear | Swarmer > Raider | Shield > Raider |
|---|---|---|---|---|---|---|---|
| 30 s | 21 / 9 / 14 / 33 | 98% (+0.39) | 100% (+0.88) | 100% (+0.70) | 100% (+0.66) | 100% (+0.62) | 100% (+0.86) |
| 60 s | 43 / 18 / 27 / 67 | 70% (+0.11) | 100% (+0.90) | 100% (+0.67) | 100% (+0.63) | 100% (+0.59) | 100% (+0.77) |
| 90 s | 64 / 26 / 41 / 100 | 3% (−0.25) | 100% (+0.93) | 100% (+0.62) | 100% (+0.54) | 100% (+0.56) | 100% (+0.69) |
| 120 s | 86 / 35 / 55 / 133 | 3% (−0.28) | 100% (+0.92) | 100% (+0.57) | 100% (+0.48) | 100% (+0.56) | 100% (+0.66) |
| 150 s | 107 / 44 / 68 / 167 | 15% (−0.17) | 100% (+0.91) | 100% (+0.54) | 100% (+0.43) | 100% (+0.54) | 100% (+0.69) |
| 250 s | 179 / 74 / 114 / 278 | 13% (−0.25) | 100% (+0.94) | 100% (+0.42) | 100% (+0.23) | 100% (+0.46) | 100% (+0.61) |
| 400 s | 286 / 118 / 182 / 444 | 3% (−0.34) | 100% (+0.95) | 100% (+0.29) | 45% (−0.04) | 100% (+0.37) | 78% (+0.36) |

- **The 50/50 at 250 and 400 s is the arena.** In 800×500 the right-hand army won all 40 fights at both budgets (`side0 0/40`), whatever its kind. In 1600×1000 Swarmers win 87% and 97%.
- **Decisive fights are big.** In `plan-probe ffa 200`, the blob's largest detachment has a median of 320 dots, and the bots' 145. A counter has to hold at the 250 to 400 s budgets, not only at 60 to 110 Swarmers.
- Spear > Shield is a blowout at every size: Spears keep about 90% of their army.
- Every other counter weakens with size. Raider > Spear is even by 400 s.

Other numbers, unchanged from #511 or from the base branch:
- `mix-probe 120 16` (~75 dots, against the typical blob of 40% Swarmers and 20% each of the others): pure Swarmer 100% (+0.61), Swarmer+Shield 100%, Shield 40 / Swarmer 30 / Spear 30 100%, pure Shield 0% (−0.45), pure Spear 0% (−0.60).
- `plan-probe ffa 200`, blob only: the blob proxy wins 65% against three Hard bots, with a median match of 9.0 minutes.
- `personality-probe 4 medium 120 2`: turtler 45%, expander 23%, opportunist 21%, rusher 12% (fair is 25%, ±8% at 120 games).
- `kill-matrix` doesn't split kills by unit kind: losers' dots die 48% to the winner and 52% to each other.

## 2. Why Shields lose to Swarmers past about 40

Each test changes one thing. Rows are Shield > Swarmer, win rate and margin.

| Test | 30 s | 60 s | 90 s | 120 s | 150 s | 250 s | 400 s |
|---|---|---|---|---|---|---|---|
| as is (800×500) | 98% | 70% | 3% | 3% | 15% | 50%* | 50%* |
| pack bonus off (`PACK='{"max":0}'`) | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| taunt off (`TAUNT=1`) | same as as is, in every fight | | | | | | |
| counter lean off (`POSITIONING='{"counter":0}'`) | same as as is, in every fight | | | | | | |
| narrow corridor (2400×170) | 95% | 33% | 0% | 13% | 45% | 50% | 40% |

\* side-decided, see above.

Pack off makes Shields win everywhere, and taunt or the lean make no difference. The corridor rules out a wide front as the cause: Swarmers still win in a 170 px lane. So it comes down to the pack bonus, plus something that grows with size. Two more tests separate those:

| Budgets where both counts round evenly (23.8 s steps) | 7 v 17 | 14 v 34 | 21 v 51 | 28 v 68 | 35 v 85 | 70 v 170 | 105 v 255 |
|---|---|---|---|---|---|---|---|
| as is, 800×500 | 95% +0.34 | 57% +0.10 | 18% −0.14 | 3% −0.24 | 8% −0.23 | side-decided | side-decided |
| pack held full from the first dot (`PACK='{"perAlly":1}'`), 1600×1000 | 33% −0.05 | 25% −0.10 | 28% −0.10 | 23% −0.12 | 15% −0.17 | 15% −0.25 | 15% −0.30 |

- **With the pack bonus full, Swarmers beat Shields at every size.** Small Swarmer groups average ×1.53 while firing, against ×1.65 from about 40 Swarmers up. That gap is what makes Shields win small fights. Count rounding also helps Shields a little at 30 s, where they get 4% more budget.
- **The Swarmer edge then grows with size** (margin −0.05 at 7 Shields, −0.30 at 105). More Swarmers reach each Shield: shooters per target rise from 3.3 at 30 s to 6.4 at 120 s and 11.3 at 400 s. Shields can't do the same back: 1.6, 2.4, 3.5.
- In numbers: per second of production, a Swarmer gives 7.1 hp and 2.9 dps, and a Shield gives 10 hp and 1.3 dps. When everyone fires (Lanchester's square law), strength against each other is dps × multiplier × hp ÷ interval². That gives Shields 18.5. Swarmers get 12.2 unpacked, 18.7 at ×1.53 and 20.2 at ×1.65. So the matchup sits right on the line, and the pack bonus decides it.
- The other counters fade for the same reason, plus Spear splash, which grows with density (#459). Spear > Shield doesn't fade: range 52 against 20 lets every Spear fire before Shields arrive.

## 3. Levers, kind against kind

1600×1000. Win rate and margin for Shield > Swarmer. The other five pairings stay at 100% to 250 s under each lever, except where noted.

| Lever | 30 s | 60 s | 90 s | 120 s | 150 s | 250 s | 400 s |
|---|---|---|---|---|---|---|---|
| as is | 95% +0.37 | 75% +0.15 | 25% −0.13 | 20% −0.17 | 28% −0.14 | 13% −0.25 | 3% −0.34 |
| A1: pack max 0.7 → 0.35 | 100% +0.51 | 100% +0.49 | 100% +0.41 | 100% +0.41 | 100% +0.40 | 90% +0.31 | 53% +0.13 |
| A2: pack max 0.45 | 100% +0.48 | 100% +0.41 | 100% +0.32 | 98% +0.28 | 95% +0.28 | 57% +0.12 | 48% +0.00 |
| A3: Shield → Swarmer 1.4 → 1.8 | 100% +0.54 | 100% +0.50 | 100% +0.42 | 100% +0.39 | 100% +0.38 | 90% +0.31 | 50% +0.08 |
| Swarmer → Shield 0.6 → 0.45 | 100% | 100% | 100% | 100% | 100% | 100% | 57% |
| Shield hp 34 → 42 | 100% | 100% | 100% | 100% | 100% | 93% | 50% |
| B: Shield spikes 0.3 | 100% +0.53 | 100% +0.52 | 100% +0.45 | 100% +0.42 | 100% +0.42 | 100% +0.39 | 98% +0.31 |
| Shield spikes 0.15 | 100% +0.47 | 100% +0.40 | 100% +0.30 | 98% +0.25 | 98% +0.25 | 68% +0.14 | 43% −0.07 |

- Every flat multiplier fixes the matchup up to about 150 s, then fades by 400 s.
- Spikes (a share of the damage a Shield takes goes back to whoever hit it) scale with the number of attackers, so they hold. The cost: Spear > Shield drops a little (+0.88 to +0.77 at 30 s), and Shield > Raider rises.
- A1 also weakens Swarmer > Raider (+0.63 to +0.49 at 30 s) and Swarmer > Spear slightly. It removes one of the blob rewards listed in #456.

## 4. Inside mixed armies

`mix-probe` with `MIXES` and `BASE`, 16 trials. The question is attune's: if I retype a nest toward the counter of what my rival fields, do I win more? Swapping one nest moves 10% of the budget.

Against the typical blob (40/20/20/20), every swap away from a Hive loses, in every option:

| 1 Hive → Forge, margin | as is | A1 | A3 | B |
|---|---|---|---|---|
| 120 s | −0.13 | −0.08 | −0.11 | −0.07 |
| 250 s | −0.28 | −0.29 | −0.23 | −0.16 |

Against a rival heavy in what the counter beats (row is the typical army plus the swap; margin, 250 s):

| Rival | Swap | as is | A1 | A3 | B |
|---|---|---|---|---|---|
| Swarmer-heavy 70/10/10/10 | none | −0.50 | −0.46 | −0.48 | −0.47 |
| | 2 Hives → Forge | −0.56 | −0.48 | −0.51 | −0.49 |
| Shield-heavy 25/50/10/15 | none | −0.03 | −0.03 | −0.12 | −0.18 |
| | 1 Hive → Spire | +0.09 | +0.14 | +0.06 | −0.07 |
| Spear-heavy 25/10/50/15 | none | +0.29 | +0.25 | +0.31 | +0.31 |
| | 1 Spire → Hive | +0.41 | +0.35 | +0.41 | +0.40 |

- Swarmers counter Spears in a mix, and Spears counter Shields a little. Shields don't counter Swarmers in a mix under any option, even where pure Shields beat pure Swarmers.
- **The bigger factor is Raiders.** Against the Swarmer-heavy rival, the typical army scores −0.58 at 120 s. The same army without its Raiders scores +0.38. Moving one nest from Den to anything gains about +0.6, as much as a 35% bigger army. Raiders are fastest (72), run ahead of the charge, and die alone.
- With Raiders out and A1 on, the Shield counter works in a mix: against the Swarmer-heavy rival at 250 s, 0, 1 and 2 Hives to Forge give +0.12, +0.22 and +0.33 (today: +0.17, +0.21, +0.18). Shield speed matters too: under A1, Shields at Swarmer speed (40) take the typical army from −0.46 to −0.28.

These are probe charges, not bot play. Bots and formation moves (#505) may keep Raiders out of the main fight. But the probe shows how much a mix's value depends on what each kind does in a fight, not on the wheel.

## 5. What each option costs in matches

`plan-probe ffa 200` (blob proxy against three Hard bots, Conquest) on `feat/461-doctrine`. Attune on is `ATTUNE='{"on":true,"control":1}' ATTUNE_BOT='{"chance":0.08}'`. Personality: `personality-probe 4 medium 120 2` on the base branch.

| Option | Blob wins, attune off | Blob wins, attune on | Median length | Turtler / expander / opportunist / rusher |
|---|---|---|---|---|
| as is | 65% (58–71) | 76% (69–81) | 9.0 m | 45 / 23 / 21 / 12% |
| A1 pack 0.35 | 65% (58–71) | 80% (73–85) | 9.1 m | 38 / 23 / 27 / 12% |
| A3 Shield → Swarmer 1.8 | 68% (61–74) | 75% (69–80) | 9.2 m | 38 / 22 / 24 / 17% |
| B Shield spikes 0.3 | 65% (58–71) | 74% (67–79) | 9.2 m | 39 / 27 / 20 / 14% |

- No option changes the blob's win rate or match length. Every army gets the same change, so these are about counters, not about the blob.
- Attune still costs bots ground in every option. Their largest detachment drops from 145–163 dots to 112–117 when they attune, in each option.
- The personality shifts are within noise (±8% at 120 games).

Why attune still loses, from the above:
- The bot rule (`typeValue` in `src/sim/ai/bot/attune.ts`) scores a type only by the share of rival units it beats. It never counts the type's own fighting value or what beats it. Rival armies are Swarmer-heavy by count, so it turns Hives (the best unit) into Forges.
- Inside mixes, the Shield counter doesn't pay as long as Raiders feed the fight (section 4).

## 6. Hierarchy options

**Option A: a real wheel up to mid-size fights (pack bonus 0.7 → 0.35).**
- Shields beat Swarmers at every size to 150 s (100%, margin +0.40 to +0.51), 90% at 250 s (+0.31), and even at 400 s. The other pairings stay as they are.
- Swarmers stay the best all-rounder in mixes, a bit less so (pure Swarmer against the typical blob: +0.61 → +0.52).
- One number, and it removes a blob reward from #456. A3 (Shield → Swarmer 1.4 → 1.8) gives the same matchup and keeps the pack bonus.
- Cost: no change to blob win rate or match length. Attune on: 80%.

**Option B: Shields that punish swarms (spikes 0.3 as a Shield trait).**
- Shields beat Swarmers at every size, 98% at 400 s (+0.31): the only option that holds in 300-dot fights. The counter grows with how many attackers a Shield has, which fits #459 (punish density).
- Shields get stronger in general: pure Shield beats the typical blob (+0.25, was −0.45), and Shield > Raider rises. Spear > Shield is still a blowout.
- Needs sim code: a default Shield trait in `TRAITS`, merged with the campaign's Spikes strain, plus a visual so players can read it (#470).
- Cost: no change to blob win rate or match length. Attune on: 74%.

**Option C: Swarmers as the core, the others as specialists (keep the numbers, write it down).**
- Swarmers are the fighting core. Shields win small fights and hold nests. Spears beat Shields and siege (#468). Raiders capture (×3).
- Attune's job would then be jobs, not counters: Spires for siege, Dens for raids, Forges for holding. The counter-picking bot rule goes.
- Cost: none. Kind against kind stays as in section 1.

**Whichever option is picked, two things need fixing before attune is measured again:**
1. The attune bot rule should value a type's own fighting value and what beats it, not only what it beats.
2. Raiders in a charging mix lose fights. Either bots keep Raiders out of the main army, or Raiders stop rushing ahead (a formation pace for them, #505).

My recommendation: A (pack 0.35) as the base, because it is one number and removes a blob reward. Add B if the counter must hold in the 300-dot fights that decide matches. Then fix the two items above and re-run the attune probe. The numbers above need your OK before anything goes into `constants.ts`.

## 7. Where the Swarmers come from (map gen)

A design review after this write-up found that the counter wheel is downstream of two other problems: how the bots fight, and the unit mix nobody chooses. Nest types fix the mix. Map gen fixes where those types sit:
- Every start is a Hive (`src/sim/mapgen/layout.ts:211`), and a player holds it all match.
- Half the maps without a natural add two small Hives by each start (`layout.ts:288`). The natural is a Hive, Forge or Spire, one third each (`layout.ts:274`). Some layouts put a Hive in the centre (`layout.ts:217`).
- Bastions spawn Swarmers at half rate (`NEST_KIND`, `NEST_SPAWN_MULT`).
- Neutral nests (`scripts/maps/map-mix.ts`): Hive 26%, Forge 24%, Spire 23%, Den 16%, Bastion 10%.

`origin-probe.ts` tags every spawned unit by the nest that made it. 48 Conquest FFAs, medium and large, a blob proxy against three Hard bots, 12 minute cap. "Home" is a nest whose nearest start is its own and closer than 0.28 × the start gap (the naturals and flanking Hives; 0.4 also catches the next ring). Shares by units:

| | army Swarmer share | own start | home | centre | rivals' starts | field |
|---|---|---|---|---|---|---|
| proxy 0–4 min | 57% | 28% | 19% | 3% | 2% | 47% |
| proxy 8–12 min | 54% | 14% | 7% | 2% | 12% | 65% |
| bots 0–4 min | 51% | 29% | 24% | 2% | 0% | 46% |
| bots 8–12 min | 43% | 17% | 16% | 3% | 3% | 61% |

The Swarmers alone, by source:

| | own start | home | centre | rivals' starts | field |
|---|---|---|---|---|---|
| proxy 0–4 min | 49% | 11% | 6% | 4% | 30% |
| proxy 8–12 min | 26% | 4% | 4% | 22% | 44% |
| bots 0–4 min | 55% | 17% | 3% | 1% | 24% |
| bots 8–12 min | 39% | 10% | 7% | 7% | 37% |

What this shows:
- **Starts are the biggest single lever.** The own start makes half of everyone's Swarmers in the first 4 minutes. Late on, the blob proxy's taken rival starts add another 22%, so starts (own and taken) make about half its Swarmers all match. Each elimination hands the winner another Swarmer-only nest.
- **The nests by the start matter less.** Home nests make 7–24% of an army, and only about 30% of their output is Swarmers. Dropping the flanking Hives moves the mix by a few points.
- **Field nests** make 26–38% Swarmers, about what the neutral mix gives (Hive plus Bastion are 36% of neutral nests).
- **Rough upper bound:** if every start made the field's mix, the proxy's late army would be about 36% Swarmers instead of 54%, and the bots' about 26% instead of 43% (taking out the all-Swarmer output of starts and the centre and scaling the rest up). By production time the shift is smaller, because Shields and Spears take longer to make.

Levers to measure (none built):
1. **Choose your start** (#462 "choose your hand"): each player picks the type of their start, or of their natural. This is the only one that gives the player the choice, and the only one that touches the biggest source. Bots need a rule for picking.
2. **A mixed start:** the start cycles through kinds, or makes the kind of the nest type you hold most. It keeps the map as it is but removes the default.
3. **Map gen:** no flanking Hives, a non-Hive natural, Bastions making something else. Smaller on its own (home and Bastions are under 15% of Swarmers).

Each of these changes every map's outcomes (goldens, pinned tests), the tutorial's scripted missions if starts change, and the campaign, where a locked nest type already spawns Swarmers.

## 8. Elbow room (on, as approved)

A unit can be hit by at most 4 short-range attackers at once, 6 on a Shield. Spears are exempt: range is their trait. Extra shooters pass over a target that was full last tick, and a shooter left out doesn't fire and presses on. `ELBOW` in `src/sim/constants.ts`, off by default; `ELBOW='{"on":true}'` turns it on for any probe. It removes the cause section 2 found (more Swarmers reach each Shield as armies grow) without touching the pack bonus or `DAMAGE_VS`.

Kind against kind, 1600×1000 arena, 40 trials (`hierarchy-probe`), off → on:

| | 30 s | 60 s | 90 s | 120 s | 150 s | 250 s | 400 s |
|---|---|---|---|---|---|---|---|
| Shield > Swarmer | 95% → 100% | 75% → 100% | 25% → 100% | 20% → 98% | 28% → 100% | 13% → 100% | 3% → 100% |
| Raider > Spear | 100% → 100% | 100% → 100% | 100% → 100% | 100% → 93% | 100% → 78% | 100% → 45% | 45% → 0% |

Spear > Shield, Swarmer > Spear, Swarmer > Raider and Shield > Raider stay at 100%. In the 800×500 arena, Shield > Swarmer is 100% at every size (margin +0.40 to +0.52).

Mixes against the typical Swarmer-heavy blob (`mix-probe`, 16 trials), off → on:

| | 120 s | 250 s |
|---|---|---|
| pure Swarmer | +0.61 → +0.48 | +0.51 → +0.30 |
| pure Shield | −0.45 → −0.42 | −0.46 → −0.41 |
| pure Raider | +0.05 → −0.39 | +0.08 → −0.49 |
| Shield-heavy 60/0/40/0 | −0.01 → +0.17 | −0.09 → +0.25 |
| Shield+Spear 50/50 | +0.02 → +0.15 | −0.15 → +0.26 |
| +20% size (typical) | | +0.49 → +0.43 |

- Counters pay inside mixes. No pure army becomes a must-pick, and pure Shield still loses.
- Swarmers stay the best single kind, by less.
- A bigger army still wins.
- Raiders lose their fight role: that is the capture job in #513.

Matches, elbow room on (baselines from section 5):
- `plan-probe ffa 200`, blob vs three Hard bots: 60% (53–66%), was 65% (58–71%). Median 9.4 min, was 9.0. Split 79%, raid 77%.
- `personality-probe 4 medium 120 2`: turtler 39%, expander 27%, opportunist 21%, rusher 13%. Was 45/23/21/12, within noise.

Approved and turned on in the #515 PR. It changes outcomes: the hashtrace golden was regenerated, and three pinned tests were re-pinned or re-set (proxy-plans hashes, the formation restore test, the rejoin test's rival bot). Old replays stop reproducing.

Campaign (`scripts/balance/validate.ts`, 36 full runs per difficulty), off → on. Full-run win rates: Gentle 72% → 78%, Standard 58% → 56%, Hard 36% → 33%, Brutal 8% → 3%. At 36 runs each is good to about ±14 points. The surrogate passes off; on, it passes Gentle, Hard and Brutal, and misses Standard's loss-shape limit by 0.01 (0.31 against 0.30; win rate within limits). Re-run on Standard with 72 full runs, it passes: full 50%, surrogate 44%, shape 0.18.

## 9. Outriders: Raiders peel off to weak nests (proxy only)

The idea (#513): when a mixed group fights, its Raiders leave the line and drain an undefended nest nearby instead of rushing in and dying first. Tested first as a human-proxy knob, `raidKind` in `src/proxy/proxy.ts` (off by default): the proxy's raiding detachment is exactly its Raiders, re-picked each decision. `plan-probe` runs it as the `outriders` plan. The sim is unchanged.

200 games per row, 95% ranges:

| | blob | outriders | raid (20%) |
|---|---|---|---|
| 1v1 vs the blob | 52% (45–58) | 58% (51–65) | 60% (53–66) |
| orders/min | 19.9 | 21.5 | 22.1 |
| Conquest FFA vs three Hard bots | 65% (58–71) | 72% (65–77) | 79% (73–84) |
| median match | 9.0 min | 8.4 min | 7.7 min |

Sending the Raiders off gets most of the raid plan's 1v1 gain at nearly the blob's order rate. Here only the proxy did it. As a sim rule every army's Raiders would do it, bots included. The next test is that rule behind a flag, measured after elbow room, since both change how Raiders fight. It isn't built.

## 10. Outriders as a sim rule (on, as approved)

Section 9's knob as a sim rule (`OUTRIDERS` in `src/sim/constants.ts`, `src/sim/outriders.ts`, off by default). A Raider in a mixed group that is fighting (a groupmate of another kind within 160 px of it, by order point, and it or one of them in a fight) runs for the nearest undefended enemy or neutral nest within 400 px and drains it:
- It holds fire on the way, and fights once on the nest.
- "Undefended": no enemy unit within the ring plus 40 px. Bastions (they shoot back) and sealed key nests are skipped. Nearest first, ties by id.
- It goes back to its order once the nest is its side's, or a defender comes. The same order re-sent keeps it out; a new order frees it.
- A Raider-only order fights as usual. Every army's Raiders do it, bots included.

All runs below have elbow room on. 200 games per row, 95% ranges. "outriders" is the proxy knob plan from section 9.

| | rule off | rule on |
|---|---|---|
| 1v1 blob vs blob | 51% | 50% |
| 1v1 raid vs blob | 62% (55–68) | 60% (53–67) |
| 1v1 outriders vs blob | 64% (57–70) | 59% (52–66) |
| FFA blob vs three Hard bots | 60% (53–66), 9.4 min | **47% (40–53)**, 9.0 min |
| FFA raid | 77% (70–82) | 67% (60–73) |
| FFA outriders (proxy knob) | 70% (63–76) | 53% (46–59) |

- As a sim rule, the blob gets outriders for free, so the proxy knob's edge over the blob in 1v1 shrinks (64% → 59%).
- The big change is the bots: their Raiders stop feeding fights and take nests instead. The blob's edge over three Hard bots falls from 60% to 47%, every proxy plan loses ground to the bots, and match length stays about the same.
- `personality-probe 4 medium 120 2`, rule on: turtler 40%, expander 28%, opportunist 15%, rusher 18% (off: 39/27/21/13). Within noise.
- `hierarchy-probe` and `mix-probe` fight in an open arena with no nests, so the rule never acts there; not re-run.

Approved and turned on in the #515 PR. It changes outcomes: the hashtrace golden was regenerated, and the two proxy mirror pins were re-taken (both now run to the 300 s cap). Old replays stop reproducing.

Campaign (`scripts/balance/validate.ts`), full-run win rates at skill 1, with each step's surrogate check:

| | target | before #511 (36 runs) | elbow room (36; 72) | + outriders (36; 72) |
|---|---|---|---|---|
| Gentle | 90% | 72% | 78% | 81% |
| Standard | 70% | 58% | 56%; 50% | 50%; 40% |
| Hard | 45% | 36% | 33% | 14%; 22% |
| Brutal | 20% | 8% | 3% | 8% |

- With outriders on, the surrogate fails Standard (Δ 15%) and Hard (Δ 16%) at 36 runs, and passes both at 72 (Δ 5% and 7%).
- The campaign gets harder on Standard and Hard, by about 10 points, and was already under its targets. Campaign foes' Raiders now take nests instead of feeding fights. Retuning the campaign (`run-probe`, the surrogate) is a follow-up.


## 11. Choosing the start (#514)

Section 7 found that starts make about half of every army's Swarmers. Three ways to change that were built as throwaway probe prototypes (commit 6bbae88 on `feat/514-start-choice`) and measured with elbow room and outriders on:
- **A. Choose your start:** each player's start becomes a Hive, Forge, Spire or Den. Bots pick at random (or by personality).
- **B. A mixed start:** the start stays a Hive but spawns Swarmer, Shield, Spear, Raider in turn (or the kind of the nest type you hold most).
- **C. Choose your natural:** the start stays a Hive; the nearest neutral nest becomes the chosen type.

Army Swarmer share (`origin-probe`, 48 Conquest FFAs, blob proxy vs three Hard bots), 0–4 / 8–12 min:

| | proxy | bots | blob wins (`plan-probe ffa 200`) |
|---|---|---|---|
| today | 58 / 59% | 51 / 47% | 47% |
| A, random picks | 35 / 40% | 31 / 28% | 41% |
| A, bots by personality, proxy Hive | 56 / 50% | 30 / 28% | 46% |
| B, cycle | 36 / 32% | 30 / 25% | 43% |
| B, follow | 33 / 37% | 31 / 28% | 45% |
| C, random | 58 / 62% | 55 / 49% | 51% |

- C barely moves the mix. A and B cut Swarmers about equally; only A is a choice.
- With bots picking at random, the blob's own pick matters: Hive 43%, Forge 41%, Spire 51%, Den 43%. Median match length stays 8.7–9.3 min in every row.
- 1v1 plans against the blob (`plan-probe plans 200`) and `personality-probe 4 medium 120 2` stay within noise for A (random) and B. The personality rule for A breaks the rusher (Den start): 4%.

Free choice must not settle on one answer. `start-probe` (new) seats four Hard bots with four different start types, rotated:

| | Hive | Forge | Spire | Den |
|---|---|---|---|---|
| as is (128 games) | 20% | 16% | **46%** (38–55) | 17% |
| Barrage locked | 17% | 20% | 44% | 19% |
| Spear siege off | 23% | 25% | 28% | 23% |
| siege on capitals ×0, ×0.25 | 17, 14% | 19, 23% | 39, 48% | 25, 14% |
| siege drain 0.02 | 16% | 11% | 44% | 30% |
| no Spire (Hive, Forge, Den, Hive) | 16, 30% | 25% | | 30% |

A Spire start's edge comes from Spear siege (#468), and halving the drain or sparing capitals doesn't remove it. Among mixed armies (`mix-probe ONLY=roundrobin`, 12 mixes) there is no single best: Swarmer-heavy mixes lead at 60 s, Swarmer 70 / Shield 30 at 120 s, Spear-heavy and Shield+Spear at 250 s. Swarmer 70 / Shield 30 no longer beats every mix.

**Decided:** A, with Hive, Forge and Den on offer (Spire left out), picked on the map during the opening and the first 10 s after GO. Built behind the `?starts` flag, off by default (`START_PICK` in `src/sim/constants.ts`, `src/sim/starts.ts`). Not in the tutorial, the campaign or Hold the line.

## 12. Campaign retune (#516)

Full runs at skill 1, 72 per row, on validate.ts's seeds, each rule turned off in turn:

| | both off | elbow room off | outriders off | both on |
|---|---|---|---|---|
| Standard | 54% | 40% | 50% | 40% |
| Hard | 38% | 24% | 29% | 22% |

- Outriders caused the drop. Elbow room alone changed little.
- The losses are in battles with 2–3 rivals mid-run, and in Domination. Fewer runs reach the finale (Standard 79% → 57%). Each finale attempt is won about as often.
- The run's own dials (Bloom pace, retries, losses kept, salvage, heart carry-over) moved the surrogate by 5 points at most.

The retune lowers rival production (`rivalProd` in `src/campaign/run/types.ts`): Standard 0.9 → 0.75, Hard 1 → 0.85. Gentle and Brutal are unchanged. Full runs, 144 per row:

| | target | before | 0.8 / 0.9 | 0.75 / 0.85 (chosen) |
|---|---|---|---|---|
| Standard | 70% | 39% | 60% | 66% |
| Hard | 45% | 21% | 38% | 47% |

0.8 / 0.9 only undoes the two rules' cost (both off: 58% and 35% at 144 runs). The chosen step also closes most of the gap to the targets, which were set against the proxy. Playtests should check that on human play.

The surrogate now has one offset per run difficulty instead of the bot shift, which Standard and Hard share. validate.ts at 144 runs passes both: Standard 66% full, 55% surrogate; Hard 47% and 44%.
