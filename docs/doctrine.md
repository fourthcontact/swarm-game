# Doctrine: attunement, unit jobs and type powers (#461, #468, #469)

A design note for three linked issues from the strategy review (#456, `docs/reviews/2026-12-strategy-diversity.md`). It was drafted from four views: a ladder player, a casual trackpad and phone player, a strategist, and a sim and bot engineer. Where they disagreed, the choice and the reason are given. #469 (own-kind prices) is built with its numbers in. #468 (Spear siege) is built with its numbers in, but both rulesets have it off for now (`Rules.siege` in `src/sim/rules.ts`): it was mostly annoying in play. #461 (attune and doctrine) is built and off; see "What the probes found" at the end. Every number is a starting point that needs probe results and an OK.

## The idea

A nest's type is already a package: the kind it spawns and the power it unlocks (Forge: Shields and Fortify; Spire: Spears and Barrage; Den: Raiders and Blink). Make that package a plan you choose:

1. **Attune (#461):** retype an owned nest. It costs energy and a level, and the nest stops spawning until it recovers.
2. **Doctrine:** the type you hold most of (2 or more) gives its kind a strain. You get one doctrine at a time.
3. **Jobs (#468):** Raiders take empty nests, Spears break held ones, Shields hold, Swarmers win the open field.
4. **Own-kind powers (#469):** a selection power costs less per dot of its own kind, so selecting a type is the cheap way to cast.

A player who ignores all of it still plays the game they play today. Their capital is a Hive, their naturals keep their types, and their blob's Spears now break nests on their own.

## Where things stand

`mix-probe` at the branch tip (583c728, after #467 and #505), the row army against a typical Swarmer-heavy blob:

| Row | ~75 dots | ~190 dots |
|---|---|---|
| pure Swarmer | 100%, +0.59 | 100%, +0.51 |
| pure Spear | 0%, −0.64 | 0%, −0.62 |
| pure Raider | 50%, +0.03 | 50%, +0.14 |
| Shield + Spear 50/50 | 50%, −0.02 | 30%, −0.23 |
| Swarmer + Shield 50/50 | 100%, +0.60 | 90%, +0.44 |
| Shield 40 / Swarmer 30 / Spear 30 | 100%, +0.69 | 100%, +0.64 |
| typical, +35% size | 100%, +0.56 | 100%, +0.60 |

Since #467, the review's best mix (Shield/Spear) no longer wins. Swarmers and Shields own the open field, and Spears are the worst fighters in it. Mix is still worth about a 35% bigger army. So Spears need a job off the open field more than ever, and attunement is still worth having.

## 1. Attune (#461)

- **Command:** `{ t: 'attune', p, nest, type }`. New in `commands.ts`, `sanitize.ts` and `codec.ts`; bumps `PROTOCOL_VERSION`.
- **Cost:** 25 energy.
- **What happens:**
  - The nest loses one level (minimum 1).
  - It keeps spawning, now the new kind. There is no pause: probes showed a pause made attuning too costly, and the owner decided against one (2026-12-17). `ATTUNE.control` below 1 would bring one back for probes.
- **Limits:**
  - Not the capital: everyone keeps some Swarmers.
  - Not to or from a Bastion: Lockdown stays tied to a place on the map.
  - Only to types the faction has unlocked (`nestTypes`), so campaign locks hold.
  - Domination keys can be attuned.
- **Power side effect:** retyping your only Forge loses Fortify. That is part of the cost.
- **UI:**
  - Desktop: an owned nest's card shows four kind icons, with the current one lit. Click one.
  - Phone: tap the nest, then tap an icon. Same card.
  - The nest icon morphs, with a ring and a burst. No text.
  - Built: with one of your nests selected alone, four kind buttons sit beside the actions (a full row on a phone). The hover card can't hold buttons on desktop.

**Choices made:**
- *Energy, not dots.* Dots make attuning a second kind of upgrade, so it would compete with feeding in the same currency. Energy makes it compete with powers. Decided: energy. If attunes plus powers leave players short, raise energy income (`ENERGY.passive` 0.9/s, `capture` 15) or lower the cost, measured by attunes and casts per match.
- *Lose one level, not reset to level 1.* A reset makes an upgraded nest never worth attuning, which forces "doctrine or tall". One level is also the rule a capture already applies (#460): "a nest that changes hands or type loses a level."
- *No separate channel, and no pause.* The first draft reused the control reset as downtime and a contest window. Decided against: attuning has to be worth doing.
- *No free pick on capture.* It rewards width twice, and allies could trade a nest back and forth for free retypes.

## 2. Doctrine (the set bonus)

- Your doctrine is the type you hold most of among Forge, Spire and Den, if you hold 2 or more fully controlled. On a tie you keep the one you have, so it doesn't flicker. Hives and Bastions don't count.
- It gives that type's kind one strain from `mods.ts`:

| Doctrine | Strain | Why |
|---|---|---|
| Forge (Hold) | Phalanx | Shields that stand together take less damage |
| Spire (Siege) | Piercing line | Spears that reach past the screen |
| Den (Raid) | Arsonist | Raiders burn nests down faster, the job itself |

- One doctrine, not "2+ of each", so a wide player doesn't collect every strain. A wide player still has the easiest time reaching 2. The cost of each attune is what keeps that in check.
- Losing a nest can switch your doctrine off. Sniping one of a pair is a real target.

**Implementation:** don't write it into `FactionMods`. Those are a reference to the match setup, and a snapshot restore or replay would start from the changed object (`setup.ts:169`). Instead, keep a derived per-faction doctrine type, recomputed in `updateNests`'s counting loop from nest owner, type and control, all of which are already hashed. Read it beside the mods at the strain sites (`combat.ts` pierce line and phalanx, `nests.ts` arson). Campaign rewards that grant the same strain merge (OR, or the larger number); they never add.

## 3. Jobs (#468)

**Spears siege** (off in both rulesets for now). Today any defender on a nest freezes its control (`updateControl`, "fighting on the nest freezes control"), so a held nest can't be taken until its defenders are dead. New rule: a Spear with no enemy unit in range shoots an enemy-held nest within its range of the ring. Each hit drains control, scaled like `captureRate` by level. This works even while the nest is contested.
- Starting point: 10 Spears drain a level-1 nest in about 11 s and a level-2 nest in about 16 s.
- Spears only drain. They never capture.
- Capitals take half.
- Their tracers hitting the nest and its ring chipping are the feedback.

This is the split the review asked for: a Shield screen draws the defenders through taunt and the counter lean, while the Spears behind it break the nest. A blob that walks past a nest gets the same effect with no micro.

**Raiders take.** They keep their 3× capture weight and drain only undefended nests, as today. The line between the two jobs: Raiders take what's empty, Spears break what's held.

**Shields hold and Swarmers fight.** No new rules. Shields already have taunt and the counter lean (#467), and Swarmers have the pack bonus.

**Left out:**
- Scouting: there is no fog of war.
- Pillage energy: it belongs with harass (#463).
- A Raider fight nerf: only if probes ask for it.
- A second siege step: turret damage falling with control, so a draining nest goes quiet. Add it only if the first rule is too weak.

## 4. Own-kind powers (#469)

One rule: every selection power is priced like Surge already is, a base plus a price per dot, and a dot of the power's own kind costs a quarter.

| Power | Own kind | Price |
|---|---|---|
| Surge | Swarmer, Raider | 15 + 0.5/dot (landed); own kind 0.125/dot |
| Fortify | Shield | 10 + 0.4/dot; own kind 0.1/dot |
| Blink | Raider | 12 + 0.4/dot; own kind 0.1/dot |
| Nova, Barrage, Lockdown | n/a | unchanged |

- 40 Shields fortify for 14 energy. A 120-dot blob costs 58.
- A whole-blob cast still works; it just costs more. Selecting a type (1 to 4, or the kind chip on a phone) is the cheap way.
- Pricing, not exclusivity. "Fortify affects only Shields" would break the `nestpowers` tutorial step, which Fortifies a Swarmer army (`missions/powers.ts:62`). And with a flat cost, an exclusive power gives no reason to select a type: the blob cast does the same thing for the same price.
- The button shows the live price for the selection, as the Surge button already does. Lighting the dots a cast reaches would help too.
- Later, if wanted: Spears spot for Barrage, letting its range count from your Spears as well as your nests. Leave it out of the first pass.

## How they fit

| Plan | Strong against | Weak against |
|---|---|---|
| Field (Hives, wide, Swarmers + Surge) | Siege: Swarmers overrun Spears | Hold, Raid |
| Hold (Forge: Phalanx, cheap Fortify, tall) | Field, Raid: held nests, turrets kill Raiders | Siege |
| Siege (Spire: Spears break held nests) | Hold | Field in the open, Raid at home |
| Raid (Den: Arsonist, cheap Blink) | Field's thin expansions, Siege's empty home | Hold |

With no fog, both players see doctrines as they form. The skill is reading the other player's doctrine, hitting a nest while it recovers from an attune, and sniping a set.

## #462 drafts

If this lands, the draft becomes "choose your hand": pick a starting doctrine (your naturals start attuned to it) and maybe which strain each set grants, with no random numeric bundles. That's for #462 to decide; it's out of scope here.

## Bots and the proxy

- **Attune choice:**
  - Toward the counter of the nearest rival's main kind, reusing `counterBonus` (`ai/bot/targeting.ts:171`).
  - Plus a term for completing a pair.
  - Never while threatened, and rarely on a level-3 nest.
  - Fewer attunes on Easy.
- **Siege:** the enemy-nest score counts Spears in the group.
- **Powers:** `surgePick` and the Fortify and Blink casts pick their own kind first.
- **`specialist` and `raider` personalities:** probe-only at first.
  - The wire packs a bot's personality in 2 bits (`codec.ts:256`).
  - `main.ts:379` and `matchSetup.ts:102` index `PERSONALITIES` by seed.
  - So keep them out of that array until a wire bump is wanted.
- **Proxy:** a `splitKind` knob (Shields screen, Spears to the nest) and per-kind casting.

## Phasing

Each PR lands its mechanism off by default (an exact no-op, so the golden hashtrace is unchanged). Numbers come last, in one separate commit with probe results, after an OK.

1. **#469, own-kind pricing.**
   - Off: own-kind factor 1, Fortify per-dot price 0.
   - Bot, proxy and HUD casting by kind.
   - `power-value-probe` rows: cast on the right type vs the whole blob.
   - The tutorial status uses the price function.
   - No wire change.
2. **#468, Spear siege.**
   - Off: siege drain 0.
   - New probe cases: a nest-drain micro-probe (N Spears vs N defenders), and a `siege` plan in `plan-probe` (Shield screen plus Spears on the nest vs the same budget together).
3. **#461, attune and doctrine.**
   - Off: sanitize rejects `attune`, doctrine need 0.
   - The command bumps `PROTOCOL_VERSION`.
   - Sim and bot in one commit, the UI in its own module (not `game/view/index.ts`) in a separate commit, checked at desktop and phone width.

## Targets

- `power-value-probe`: a cast on the right type gives at least 1.5× the value per energy of a whole-blob cast.
- Siege plan vs blob, same budget: 60% or more.
- `personality-probe`:
  - `specialist` over 55% vs Expander, under 45% vs Rusher.
  - `raider` 55% or more vs Expander, with Raiders' share of captures up and kills down.
  - No doctrine above 60% overall in a round robin.
- `upgrade-probe` stays at 45 to 55%: attuning must not kill tall.
- Blob proxy vs a doctrine bot of equal difficulty: 35 to 45%. The blob stays workable.
- Median match length within 10% of today.
- Attunes per player per match: median 2 to 5.
- Re-run `mix-probe`, `scripts/balance/validate.ts`, the tutorial suite, and `hashtrace` on Node and Bun.

## Considered and set aside

### Fog of war

- **What it would add:** scouting (a third Raider job), hidden harass and flanks, and doctrine reads that must be earned.
- **What it would cost the design:**
  - Doctrine counters become guesses unless scouting is cheap.
  - The counter visuals (#470) teach less when you lose to a mix you never saw.
  - A hidden leader works against the bounty (#464).
  - The comeback rules get even less visible.
  - Fast players gain the most, which widens the gap #456 is trying to close.
- **Lockstep:** every peer simulates the full world, so fog is a client-side filter. A patched client sees everything. That's fine for friends' rooms, not for anything ranked.
- **Engineering cost:**
  - Fog in all-human rooms is about M:
    - a derived vision grid that isn't hashed (about 0.3 ms on a Giant map);
    - renderer masking and last-seen nest state;
    - fx and audio leaks (Barrage, Nova, death bursts, turret beams onto hidden units);
    - a `MatchSetup.fog` field.
  - Fair bots are a separate L project. About 8 of 13 `ai/` files read the whole world directly, and every personality and probe would need retuning.
- **If it's ever added:**
  - Optional, inside the Tactical preset (#466).
  - Partial: units hidden, but nest owner, type and level stay visible, and each player's doctrine shows as a chip.
  - All-human rooms first.
  - Every doctrine probe would then run twice, since Raid gets stronger with fog on.
- **Doesn't block** #461, #468 or #469. The design is tuned for full information.

### Typeless neutrals, typed by the captor

- **For:**
  - The seed no longer decides your doctrine.
  - The campaign's `nestTypes` unlocks map onto it cleanly.
  - Bots get a simpler type pick.
- **Against:**
  - Every capture becomes a free attune, so width pays twice. That is the reason the free pick on capture was rejected above.
  - With full information, the captor picks the counter to the army they can see at no cost. The reacting player gains, not the one who commits.
  - Nests stop being distinct prizes ("the Spire on the ridge"), and maps play alike.
  - Every power is unlocked within about four captures, which brings back hotkey overload.
  - A doctrine arrives at the second capture.
- **Variants:**
  - *A choice at each capture:* too many decisions mid-fight, worst on a phone. In lockstep it also needs pending state and a timeout.
  - *A standing "new nests become X" setting*, sent as a command and read at the capture tick: fewer decisions, but the same free width-driven typing. A player who never touches it ends up all-Hive, a pure Swarmer blob.
  - *Type set by the kinds that captured it:* Raiders capture fastest, so speed decides doctrine again.
- **Cost if the default:** the tutorial's typed-capture steps break, campaign unlocks mean something new, and every probe baseline needs re-running. Mapgen must keep its RNG draws, or every seeded map changes.
- **Follow-up, #508:** one or two "wild" nests per map, on contested ground, marked by Bloom tendrils.
  - Typed by whoever takes them, and locked while held.
  - A new captor picks again, after the #460 level drop.
  - Never a Bastion.
  - Placed fairly per pod on Giant maps.
  - A readable prize that doesn't reward width.
- **If seed fairness is the worry:** check in mapgen that each start has fair walking access to a Forge, a Spire and a Den, with seat win-rate checks.

## Decisions

Owner, 2026-12-16:
- Attunes cost energy: 25 to start. If attunes plus powers leave players short, raise energy income or lower the cost.
- An attune loses one level, not a reset to level 1.
- The Den doctrine gives Arsonist.
- Raiders keep their 3× drain weight. Once Spear siege lands, re-run the Raider plans in `plan-probe`; if Raid stays above 60%, propose a trim (about 2×) with probe numbers.

## What the probes found (#461, 2026-12-17)

Attune and doctrine are built, off by default. Measured on `feat/461-doctrine` (Conquest FFA, the blob proxy against three Hard bots, 200 games each):

| | Blob wins |
|---|---|
| Attune off | 65% |
| Doctrine only (need 2) | 64% |
| Bots attune, as designed (25 energy, −1 level, 9 s pause) | 76% |
| Cheaper, no level loss, no pause, nearest rival only, or never touching a Hive | 73–81% |
| Free (no cost, level loss or pause) | 79% |

- Doctrine alone changes nothing: everyone picks one up from the nests they happen to hold.
- Bots that attune lose ground at every price, even free. Their picks follow the counter wheel, and the wheel doesn't hold at typical army sizes: Shields beat Swarmers only below about 40 Swarmers (`matchup-probe`). That's #511.
- So bots don't attune by default (`ATTUNE_BOT.chance` 0). Once #511 settles the hierarchy, re-run these probes with `ATTUNE='{"on":true}' DOCTRINE='{"need":2}' ATTUNE_BOT='{"chance":0.08}'`.
