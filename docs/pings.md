# Map pings and flags (#402)

Team play needs a way to point at a place. Each device turns the map (#98) and maps are symmetric, so words like "left" or "the top nest" fail. A ping shows the same spot to every ally, whatever their turn.

## What other games do, and what we took

- **League of Legends, Apex Legends:** a quick ping that reads its context (an enemy means "attack"), and a wheel on hold for specific meanings. We took both.
- **StarCraft II:** minimap pings with a sound and an off-screen arrow. We have no minimap, so the edge arrow carries it.
- **Age of Empires II:** flares in the player's colour. Our badges are ringed in the colour of whoever flagged.
- Apex attaches a ping to an item or an enemy. Ours sits on a nest, or follows enemy dots.

## The flags

| Kind | Icon | Colour | Meaning |
|---|---|---|---|
| Ping | dot in a ring | white | look here |
| Help | plus | yellow | I need dots here |
| Attack | crossed blades | red | hit this |
| Defend | shield | blue | hold this |
| Going | arrow | green | I'm heading here |
| Danger | warning sign | orange | trouble here |

The wheel shows Attack at the top, then clockwise Going, Danger, Defend, Help. Letting go in the middle sends a plain ping. The only text is the name of the flag under the pointer.

## Input

- **Desktop:** Alt+click (⌥ Option+click on a Mac), or V at the cursor, pings by context: Attack on an enemy's nest or dots, a plain ping anywhere else. Alt+drag, or Alt held down for 200 ms, opens the wheel. V is matched by its physical key, since Option+V types "√" on a Mac.
- **Right-click held still for 300 ms** opens the wheel and leaves it open after the release. A left click on a flag sends it at the spot where the right button went down; any other click (or Escape) closes the wheel and does nothing else. To make room for the hold, a right-click order is now sent when the button comes up instead of when it goes down, which adds the length of the click (usually under 0.1 s).
- **Touch (`body.mobile`):** a long press (450 ms, or 750 ms with dots selected, where a slow tap is an order) without moving opens the wheel. Slide to a flag and lift, or lift without sliding for a plain ping. Moving before the long press is a normal drag-select.
- Escape or a second finger cancels the wheel.

## In the sim

Pings go through the lockstep command log as a `ping` command, because bots must react to them the same way on every peer (#403):

`{ t: 'ping', p, k, x, y, nest, unit }`: kind `k` from `PING_KINDS`, a point, and a nest it sits on (-1) or an enemy uid it follows (0).

- `World.pings` holds live flags. A flag on a unit follows it each tick and stays where the unit died. A flag on a nest clears when the nest changes hands.
- A plain ping lasts 4 seconds and a flag 10. A player who is out loses theirs.
- **Spam limit:** a burst of 3, then one per 1.5 seconds (a GCRA per player in `World.pingTat`). At most 3 live flags per player; a new one replaces their oldest. An over-limit ping is refused ('needless'). The sender keeps its own copy of the limit in wall-clock time (`PingBudget`), so online, where its world lags its own sends, it buzzes at once instead of sending pings the sim will drop.
- Pings are in snapshots and `fullHash`, so rejoins and desync checks cover them. They are not in `worldHash`, so saved recordings still reproduce.
- New command, so the wire changed: `PROTOCOL_VERSION` 19 (21 after `ack`, #403).
- Pings sent during the opening do nothing, like every other command.

## On screen

Only your team's flags are drawn (`pingsFor`). When one lands: two rings in its colour and a two-note chirp, pitched by kind. While it lasts: a breathing ring on the map and a badge above the spot. Off screen, the badge sits at the screen's edge (clear of the HUD bars) with an arrow pointing the way. It fades over its last second.

## Bots (#403)

Bots read flags in `src/sim/ai/bot/flags.ts`, each new ally flag once, in each think before they pick their own attack:

- **Help, Defend:** a share of the dots the bot can spare (its difficulty's `give`), sized to the enemies within 160 px of the flag, or a small guard if none are there yet.
- **Attack, and Going onto an enemy's nest or dots:** a group to join in.
- **Too busy: no answer.** A bot's stress (`stressOf`, 0 to 1) is the worst of: a nest of its own at risk (the enemies' share of the strength around it), the share of its dots fighting, and 0.6 × the share on the move. Above its calm (difficulty: Easy 0.4 to Brutal 0.7; a turtler × 0.85, a rusher × 1.15) it doesn't look at flags. It looks again each think while the flag lasts, so help can still come once its own fight is over. We chose silence over a cross here because that's how a busy teammate reads: no answer means "not now", and a cross means "I won't".
- **No (a cross):** a calm bot that can't spare 6 dots (it keeps half its home reserve), the flag is more than 1300 px away, a gentle bot's turn rules out the target (a player's nest or dots, or open ground next to them), or its roll fails (difficulty and personality set the odds).
- **Going onto a free nest:** the nest is worth less to the bot, so it doesn't send its army there too.
- Each answer is an `ack` command `{ t: 'ack', p, id, ok }`, kept on the flag as `yes` and `no` faction bitmasks, so every peer sees the same. A Going it doesn't follow gets none. `PROTOCOL_VERSION` 21.
- **On screen:** when an answer to your own flag lands, a smaller pulse at the flag and a short chirp (rising for yes, falling and quieter for no). Answers to teammates' flags show only on their badges. The flag's badge, on the map or at the screen's edge, gets a tick in Going's green if any ally said yes, else a cross in Attack's red.

**One teammate answers.** `responders` ranks the allied bots that read flags by how close their nearest nest is to the flag, ties to the lower faction. It uses only shared state, so every peer agrees. The first answers at once. The next answers once everyone before it said no, or after 3 s (or the slowest of their think intervals) per bot ahead of it with no yes (they were too busy). Once anyone said yes, the rest stand down unless the enemies at the flag are 30 strong or more.

Bots send flags to their team, players and bots alike, so bots also signal each other:

- **Help** on a nest it can't hold with all its dots nearby, when an ally has dots within reach.
- **Attack** on a rival's nest when it launches 12 or more dots at it, not when it stages them outside a mouth. Dots sent to answer a flag don't count, so answering never raises a flag of its own.
- Limits: 20 s between a bot's flags, one live flag per bot, 60 s before it flags the same nest again, none on a nest where a teammate's flag already is, and at most 2 live bot flags per team.
- Team matches between bots now play differently (bots coordinate), so their hashes change.

`scripts/probes/flags-probe.ts` plays 2v2s with a stand-in for the human (`BotConfig.standIn`, probes only) and compares no bot flags, only the ally's, and everyone's (`BotConfig.flags: false` switches a bot off).

## Not done here

- No minimap exists, so flags don't show on one.
