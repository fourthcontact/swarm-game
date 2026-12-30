# SWARM

A fast, colorful dot-swarm RTS for the browser. You command one neon color of tiny square dots and fight rival colors for control of the map's **nests** (spawners). Dots fight automatically when they get close to an enemy. Your job is to decide where they go and when.

Play the latest build at https://fourthcontact.github.io/swarm-game/.

## Development

### Requirements
- **Node 22** (`.nvmrc`; CI uses 22) and **npm 10**.
- Any modern browser with WebGL2.
- No other services: the game is a static site, and bots, maps and tests all run locally.

### Setup
```bash
npm ci             # exact versions from package-lock.json
```

### Everyday commands
| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload at http://localhost:5173 |
| `npm run dev -- --host` | Same, also reachable from a phone on the same network (use the printed LAN address) |
| `npm test` | All tests once (`vitest run`): determinism, sim, mapgen, caves, bots, tutorial and more |
| `npx vitest` | Tests in watch mode |
| `npx vitest run tests/sim/chokes.test.ts` | One test file |
| `npm run typecheck` | `tsc --noEmit` for `src` and `tests`, then `tsc -p scripts` for `scripts/`. Scripts get no `@types/node`: the Node APIs they use are declared in `scripts/node.d.ts` |
| `npm run check` | Typecheck, then tests: the same checks CI runs, in one go |
| `npm run build` | Typecheck and build the static site into `dist/` (host anywhere) |
| `npm run preview` | Serve the built `dist/` at http://localhost:4173 |
| `npx vite-node scripts/bundle.ts` | Build, list each chunk's minified and gzipped size, and fail if the main chunk is over its gzipped budget (`BUDGET_KB`) or holds a module listed in `NOT_IN_ENTRY` (tools and dev code that load on first use). CI runs it. Add `--modules` to list the main chunk by module, with each one's source and minified size and an estimate of its gzipped share (`--modules 30`: only the 30 biggest, and the 30 biggest of every other chunk). Add `--why <path part>` to print the import chain that pulls a module into the main chunk |

Dev URL flags:
- `?debug` shows the fps / sim-ms overlay (press `` ` `` to toggle it) and exposes the app as `window.swarm` for console poking: `swarm.netLog()` gives the room traffic this page saw, `swarm.turnGaps()` the longest gaps between world steps since the last call.
- `?bench=5000` runs a stress battle with about 5,000 units.
- `?eventdemo` starts a small match where the wild swarm, a supply drop and the Colossus all arrive in the first seconds.
- `?theme=<id>` forces one music theme everywhere, to audition it (ids in `src/audio/music/themes.ts`, e.g. `f-lydian`). Settings > Sound > Theme does the same without the URL, and with `?debug` you can call `swarm.sfx.setTheme(id)`.
- `?lag=400[&jitter=80&loss=0.02]` runs skirmishes on a networked session behind a simulated link (round trip in ms), to feel and tune multiplayer latency alone.
- `?net=local` makes multiplayer rooms use a BroadcastChannel instead of WebRTC: host in one tab, open the room link in others in the same browser. No internet needed.
- `?desync=<tick>` (with `?net=local`, in one tab) nudges that tab's world at the tick, to see a desync end to end: every tab stops with the desync screen, the host's names the first differing field, and Resync puts everyone back in step.
- `?positioning=off` turns the positioning rules (#467: counter-preferring targeting and weaker Spears up close) off in Tactical matches, to compare. `?positioning=counter:0.5,spear:0.7,close:30,taunt:40` sets each one. It changes the sim on that page only, so in a room every player needs the same flag or the match desyncs.
- `?formation=off` turns formation moves (#505, see How it plays) off in Tactical matches, to compare. `?formation=ahead:10,behind:10,width:0.5,wing:12,lane:10,stage:20,sync:200,from:0.9,floor:0.5,quickFloor:1,form:3,lag:0,near:100` sets the knobs (`FORMATION` in `src/sim/constants.ts`). Like `?positioning`, every player in a room needs the same flag.

### Multiplayer
Menu > Multiplayer > **Host a game** opens a room and gives you a link (`…#room=<id>.<secret>`). Anyone who opens it joins the lobby: they pick a character, a colour and a team, and the host fills the other seats with bots and starts. A room has six seats, or twelve on a Giant map.
- **The lobby** (#392): the player list, in the order people joined (a colour change moves nobody), beside the settings (Game, Map, Room); on a phone they are two tabs, Players first. Tap your colour or portrait to change it. The host picks the teams: free-for-all, or 2, 3, 4 or 6 teams, which deals everyone out in join order. Players join a team from its header; the host can move anyone (or drag them, on desktop), add a bot to a team, or shuffle. Teammates start side by side on the map: the match lists players by team, then join order, and spawns go round the ring in that order. Each team plays in one family of colours (#410): with two teams, cool against warm; with three, blues, reds, and greens and yellows; with six, the close pairs (Cyan and Ice, Magenta and Pink…). Turning teams on, joining, or changing team deals you a colour from your team's family. A colour you pick yourself stays. Skirmish's Teams does the same for the bots; yours stays as you picked it.
- **Names** (#405): you show as your character's name, or type your own in your row (up to 16 characters; the game remembers it). Two players can't show the same name: the second gets a number. The host can turn **Custom names** off in Room, which puts everyone back to their character's name; names typed before are dropped. Bots keep their colour names, and nobody can take one.
- **Echoes** (#443): a Game setting for room matches that needs map events (not in Hold the line). It's on in a new room, and the host's last choice is remembered. A player knocked out in play (not one who resigned) drifts on as an Echo, a wisp in their colour that everyone sees. It rises where they last held a nest, and the camera follows it until they pan or pick a player to watch. Click or tap open ground or dots to send it there; a click on a nest inspects it. Echoes see the map's drop spots as violet rings. A wisp parked on one votes for it, all match long, and from minute 4 a drop that would land at a random spot lands where the Echoes voted. Drops that go to the weakest player are never swayed, and none are while a side is holding for a win. Each team with Echoes gets one voice; when teams disagree, a draw picks between their spots. Dots that die near a wisp feed it, and bring the next drop sooner, by up to 30 seconds per drop. Bots never get an Echo.
- **No server of ours.** Peers find each other through public Nostr relays ([Trystero](https://github.com/dmotz/trystero)) and then talk directly over WebRTC. The secret in the link encrypts that signaling, so only people with the link can join.
- **The host runs the match** (the Sequencer) for everyone, and only the host can pause it. The host's pause menu has a Hosting group: Restart match, End match (back to lobby: everyone back to the room, to change settings or let someone in), and Leave room (stop hosting). If the host leaves (or closes the tab), hosting passes to the next player and the match goes on; if the host just vanishes, the players notice within a couple of seconds and elect a new one (desktop before phone, then seat order). The room moves with it, so the new host can end the match and start the next.
- **Drops and rejoins:** a player whose page is hidden or whose connection drops is shown as away, and after the room's timeout (30 s, 1 min or 2 min, a lobby setting) an Easy bot plays their colour. Back on the same tab, even after a reload, they rejoin from a snapshot of the match and get their colour back. The seat token that proves it lives in that tab's sessionStorage and only the host sees it.
- **Defeated players watch** the rest of the match; everyone gets the end screen together. While watching (#406), a bar at the bottom follows a player still in: the arrow buttons (or Tab and Shift+Tab) step through them and the camera rides along, with their dots and nests beside the eye. Tap a player's chip in the strip to follow them (tap a team's label for the full list), tap the eye or pan to let go. You can still ping and flag for your old team, and send emotes (a star, a raspberry, a laugh, a gasp) that everyone sees: tap one, then tap the map where it goes (Esc or a second tap on it cancels), or drag it onto the map; the speaker button mutes other players' emotes for the rest of the match. Nothing you send changes the match: bots ignore pings from players who are out. There the host brings everyone back to the lobby, and guests wait for that. Leave room (end screen, pause menu, or the banner while watching) goes back to the main menu, and asks first.
- **Desyncs** stop the match for everyone at the first hash mismatch. The host compares everyone's world at that tick and shows the first field that differs; anyone can download a report, and the host can resync everyone to the majority's world or play on. `npx vite-node scripts/net/desync.ts <report.json>` replays a report and says whose world left the true course, when, and where. Any player's report replays, unless they rejoined from a snapshot.
- The room link must open the same build: a player on another version is asked to refresh.
- **Hide my IP** (Settings > Advanced, or the Multiplayer card): connect only through the relay, so other players never see your address.

#### The relay (TURN)
Some pairs of players can't reach each other directly: strict NATs, and often mobile carrier CGNAT. A TURN relay carries their traffic instead, still end-to-end encrypted. A tiny Cloudflare Worker in [`workers/turn/`](workers/turn) hands out short-lived credentials for [Cloudflare's TURN service](https://developers.cloudflare.com/realtime/turn/). Without it, the game still works for everyone who can connect directly.

To deploy it:
1. In the Cloudflare dashboard, go to **Realtime > TURN Server** and create a TURN key. Note its **key ID** and **API token**.
2. In `workers/turn/`, run `npm install`, then `npx wrangler login`.
3. For the budget guard (below), create an API token that can read usage: **My Profile > API Tokens > Create Token > Custom token**, with the permission **Account > Account Analytics > Read**, limited to your account. Also note your **account ID** (Account home > the account's menu > Copy account ID).
4. Store all four values as Worker secrets (they never go in the repo):
   ```bash
   npx wrangler secret put TURN_KEY_ID
   ```
   ```bash
   npx wrangler secret put TURN_KEY_API_TOKEN
   ```
   ```bash
   npx wrangler secret put CF_ACCOUNT_ID
   ```
   ```bash
   npx wrangler secret put CF_ANALYTICS_TOKEN
   ```
5. Run `npx wrangler deploy`. It prints the Worker's URL, e.g. `https://swarm-turn.<you>.workers.dev`.
6. In the GitHub repo, go to **Settings > Secrets and variables > Actions > Variables** and add a *repository* variable `VITE_TURN_URL` with that URL (not an environment variable: PR builds can't read the `github-pages` environment). CI builds pass it to the game. For local dev, put `VITE_TURN_URL=…` in `.env.local`.

What it does and doesn't do:
- `GET /ice?room=<id>` returns ICE servers whose credentials last 2 hours, long enough for a lobby and a match. Only the game's origins may call it (`ALLOWED_ORIGINS` in `wrangler.toml`), and calls are rate-limited to 10 a minute per IP and 30 per room.
- It logs nothing of its own (`observability` is off). Cloudflare keeps its usual request metrics.
- **Cost:** Cloudflare bills only what the relay sends down to a relayed player, $0.05/GB after a free 1,000 GB a month per account. A relayed player receives about 6 KB/s (measured), almost all of it framing and packet overhead on 30 tiny turn messages a second: about 22 MB an hour, so the free tier covers about 45,000 relayed player-hours a month. Players who can connect directly cost nothing. Workers' free plan allows 100,000 requests a day, and a player asks once per room.
- **Budget guard:** Cloudflare TURN has no spending cap, and anyone holding a credential could relay anything through it. So the Worker checks the account's TURN egress for the calendar month (UTC) through Cloudflare's analytics, at most every 5 minutes, and stops handing out credentials once it passes `BUDGET_GB` (800 in `wrangler.toml`). Players then fall back to direct connections. Credentials already handed out keep working until they expire, hence the margin below 1,000. If the analytics can't be read for an hour, or the guard isn't configured, it refuses too; set `BUDGET_GB = "off"` to run without it. The analytics are an estimate, not the bill, and Cloudflare's billing month may not start on the 1st, so check the dashboard now and then.
- If the Worker can't be reached (or isn't set up), players fall back to direct connections. With Hide my IP on, they can't connect at all until it's back.

### Working offline
Everything for day-to-day work runs without a network:
- **Dev server, build, tests and every script** in `scripts/` use only `node_modules`. `npx vite-node …` resolves the local binary and downloads nothing.
- **The UI font** (Chakra Petch) is vendored in `src/assets/fonts/`. The game makes no network requests.
- **Headless bot games and probes** (below) are the offline stand-in for PR-preview playtests.

Before you lose the network:
1. Run `npm ci` once, so `node_modules` matches the lockfile. This also fills the npm cache.
2. Check that a reinstall would work from the cache alone: `rm -rf node_modules && npm ci --offline`. If `node_modules` gets broken mid-flight, the same command fixes it.
3. Run `git fetch` and `git pull` so `main` is current.

While offline, keep the usual one-branch-per-issue flow and commit locally. These steps wait for the network:
- `git push`
- opening PRs (`gh`)
- CI
- PR previews and the live site
- installing any new package

If you need a new dependency on the plane, there's no way to get it: note it and add it when you land.

### Deploys and CI
`.github/workflows/ci.yml` runs three jobs at once on every push and PR: typecheck and build; the tests, split in two halves; and the golden outputs under Node and Bun, on four runners (each runtime in two shards). Vitest splits the suite by file, so a long match goes in a file of its own (`tests/sim/heart-finale*.test.ts`). Pushes to `main` publish `dist/` to the `gh-pages` branch. Every PR from this repo gets a playable preview at `…/pr-preview/pr-<n>/`, linked in a PR comment and removed when the PR closes. Settings → Pages → Source must be "Deploy from a branch: `gh-pages` / root".

## Tools: headless bot matches and probes
The sim runs in Node, so balance questions are answered by running many bot-vs-bot games. Each script's header comment documents its arguments.

`scripts/` is grouped by job (#327):
- `probes/`: bot matches for balance and bot questions, the human proxy and `bench.ts`.
- `balance/`: the campaign balance harness and its probes.
- `maps/`: map generation stats and SVG sheets.
- `replay/`: tools for recorded games.
- `net/`: networked-match sims and desync tools.
- The root keeps `env.ts` (shared options), `hashtrace.ts` and the golden dumps (`goldens.ts`, `mapdump.ts`, `rundump.ts`).

**Shared options** (from `scripts/env.ts`):
- **Map:** every probe takes `TERRAIN=none|light|standard|heavy`, `CAVES=off|belt|full`, `LAYOUT=classic|open|core|clusters|lanes` and `EVENTS=off|calm|normal|wild`. The defaults are `none`, `off`, picked by seed, and `off`.
  - Example: `CAVES=full npx vite-node scripts/probes/personality-probe.ts 4 medium 40 2`.
- **Tuning overrides** (JSON):
  - `BOT='{"level":2,"surgeAt":6}'` changes one difficulty's knobs.
  - `PERS='{"turtler":{"reserve":0.2}}'` changes a personality's knobs.
  - `CROWD='{"k":2}'` changes the FFA pile-on rule.
  - `CHOKE='{"flank":false}'` changes chokepoint play.
  - `FLAGS='{"teamCap":3}'` changes how bots answer and send flags (#403); `FLAGS='{"read":false}'` turns answering off.
  - `WARPBOT='{"far":700}'` changes when bots open a Warp gate (#407).
  - `BLINKBOT='{"knot":150}'` changes which dots of an attack bots Blink with.
  - `SUPPLY='{"upkeep":0.4}'` changes supply.
  - `LEVEL='{"handover":"capture"}'` changes nest level rules, such as when a nest drops a level as it changes hands (#460).
  - `LEVELBOT='{"expectDrop":true}'` makes bots weigh a player's nest at the level a capture leaves it (#460).
  - `PROXY='{"react":2}'` changes the human proxy. Its plan knobs (#457) are off by default: `split` (share of the army in a second group with its own goal), `raid` (share detached to raid enemy nests, Raiders first) and `hesitate` (extra dots it waits for before taking a neutral nest, to slow its expansion).
  - `PRESET=recorded` puts the proxy on a named knob set (`PROXY_PRESETS` in `src/proxy/proxy.ts`), with `PROXY` on top. `recorded` plays like the 2026-12-11 recordings: capture squads (`squad`, `squadShare`), a rally with each order (`rallyMove`), Surge with each order into a fight (`surgeMove`), at most 90 dots per attack order (`cap`) and no level-ups before 45 s (`upgradeFrom`). `plan-probe`, `proxy-probe`, `proxy-seat` and `proxy-fit` take it.
  - `RULES='{"base":"tactical","walls":true,"retype":true}'` plays drawn walls, shelter and retype (#534). `WALLS='{"hp":100,"power":5}'`, `RETYPE='{"control":0.5}'` and `WALL_BOT='{"chance":0.5}'` tune them (`WALLS.shelter` is replaced whole). `ALL_IN='{"every":0}'` turns off the bots' late all-in, and changes its numbers (`ALL_IN` in `src/sim/ai/bot/config.ts`). `scripts/probes/walls-probe.ts` counts walls, breaks, retypes and sheltered time in bot games; plan-probe has wall plans (`wallRear`, `wallRear2`, `wallThreat`, `wallRaid`, `wallTurtle`); `scripts/scen/walls-scen.ts` compares Shields on a nest with Shields in a ring.
  - `RULES=rush` or `RULES=tactical` sets the ruleset (#520, see How it plays) of every probe match whose setup names none. `tactical` is what the campaign plays. What a Tactical skirmish or room plays is `RULES='{"base":"tactical","walls":true,"retype":true,"pace":true,"convert":true,"small":true,"varied":true,"gaps":true}'` (Rush there adds only `varied` and `gaps`), and each key can be left out or set to false (#456). Without `RULES`, probes play Tactical without the start picker or quick march (#526) and with Spear siege (#468), as before rulesets. `RULES='{"base":"rush","elbow":true}'` is a preset with changes; `'{"base":"tactical","siege":true}'` is Tactical with Spear siege back on. Campaign battles play their run's ruleset instead. The overrides below still set each rule's numbers, and `"on":false` turns a rule off in either ruleset.
  - `RULES='{"base":"tactical","pace":true}'` plays Tactical at the slower pace, and `PACE='{"capture":0.4,"bot":{"rest":30}}'` changes its numbers (`src/sim/pace.ts`).
  - `RULES='{"base":"tactical","convert":true}'` turns Convert on, and `CONVERT='{"fee":0.25}'` changes its numbers (`src/sim/convert.ts`). Only the human proxy uses it, with its `convert` knobs (`src/proxy/proxy.ts`).
  - `POSITIONING='{"counter":0,"spearCloseDmg":1}'` turns the positioning rules (#467) off, and `FORMATION='{"on":false}'` turns formation moves (#505) off, for any probe.
  - `POWER='{"barragePerHit":3,"novaRadiusMax":120}'` changes power numbers (#459). `PIERCE='{"extra":4}'` changes Spear splash, and `LINE='{"extra":5}'` the Piercing strain. `SPEAR_SIEGE='{"drain":0.02}'` changes Spear siege (#468). `ATTUNE='{"on":true}'` and `DOCTRINE='{"need":2}'` turn attune and doctrine on or change them, and `ATTUNE_BOT='{"gain":0.6}'` when bots attune (#461); `personality-probe` then also prints attunes per game and how long a doctrine was held.
  - `UNITS='{"1":{"dps":5.5}}'` changes unit stats by kind (0 Swarmer, 1 Shield, 2 Spear, 3 Raider), `DVS='{"1":{"0":1.8}}'` a counter multiplier (`DAMAGE_VS[attacker][target]`), and `PACK='{"max":0.35}'` the Swarmer pack bonus (#511).
  - `ELBOW='{"on":false}'` turns off elbow room (#511): a unit takes at most 4 short-range attackers at once (6 on a Shield; Spears are exempt). `cap` sets the limits by target kind, e.g. `ELBOW='{"cap":[5,8,5,5,0]}'`.
  - `OUTRIDERS='{"on":false}'` turns off outriders (#513), and `reach` sets how far a Raider looks for a nest (400 px).
  - `START_PICK='{"all":true}'` gives every match on a generated map start picks (#514): bots pick at random. Add `"proxy":1` to have the human proxy pick that type (0 Hive, 1 Forge, 3 Den), and `"types":[0,1,2,3]` to offer Spire too.
  - `PROXY='{"react":2}'` changes the human proxy.

**Balance and bots:**
```bash
npx vite-node scripts/probes/balance.ts 4 medium 10             # players, size, games: length, lead changes, stragglers
npx vite-node scripts/probes/personality-probe.ts 4 medium 120  # win rate per bot personality (last arg: difficulty)
npx vite-node scripts/probes/choke-probe.ts 400 2 2             # A/B: chokepoint play on vs off (games, difficulty, players)
npx vite-node scripts/probes/duel-probe.ts 12 2                 # 1v1: each personality vs the human proxy (scripts/probes/proxy.ts)
npx vite-node scripts/probes/plan-probe.ts all 200              # 1v1: the blob proxy vs split and raid plans, action rates (every 0.5 to 10 s) and bots: win rate, median length, largest detachment (#457)
npx vite-node scripts/probes/plan-probe.ts ffa 200              # 4-player Conquest: each plan, rate and hesitate level vs three Hard bots: nests at 60/120 s, 100+ detachments; ffamix: four plans in one match; dom, dommix: the same in Domination
FFAPLANS='blob,{"hesitate":20}' MIX='blob,split,raid,raid3' npx vite-node scripts/probes/plan-probe.ts ffamix 200   # plan lists: names or JSON knobs; MIX lineups of four, split by ;
npx vite-node scripts/probes/mix-probe.ts 120 10                # mixed armies vs a typical blob: counter mixes, army size, formation, flank (budget in seconds, trials)
POS=0 npx vite-node scripts/probes/mix-probe.ts 120 16          # the same with the positioning rules (#467) off; POS_TAUNT, POS_COUNTER, POS_SPEAR set one each (src/sim/constants.ts POSITIONING)
ONLY=roundrobin MIXES='[["a",[1,0,0,0]],["b",[0.7,0.3,0,0]]]' npx vite-node scripts/probes/mix-probe.ts 120 16  # every mix against every other (#514), with each row's average
npx vite-node scripts/probes/start-probe.ts 32 medium,large 2   # start types in a round robin among Hard bots (#514): win rate and army mix per type; TYPES='[0,1,3,0]'
ONLY=formation npx vite-node scripts/probes/mix-probe.ts 120 32  # formation moves (#505) only: by move order, loose or in formation, and the flank against a formation; FORM_AHEAD, FORM_BEHIND, FORM_WIDTH, FORM_WING, FORM_LANE set its knobs
npx vite-node scripts/probes/march-probe.ts                     # formation moves (#505) in 4-bot matches: unit-marches per 5 minutes (OFF=1: formations off; TERRAIN and CAVES apply)
npx vite-node scripts/probes/marching-probe.ts all 100          # marching speed (#526): army crossing times on medium and giant, match length and first nests per config (rush, tactical, slowMarch, noform, …; CONFIGS, SIZE)
npx vite-node scripts/probes/pace-probe.ts 64 ffa medium 2      # the slower pace against the usual one: when neutrals run out, first enemies and first loss, warning, how long nests are held, trouble in two places, army size, match length and its tail, how big the attack and the biggest rival army are when the first nest falls, for a proxy deciding every 2 and 6 s. Modes ffa, 1v1, 2v2, 3v3, dom, bots, plans; VARS='{"today":null,"rest30":{"bot":{"rest":30}}}' compares PACE changes, EXTRA='{"walls":true,"retype":true}' adds other rules; a second table shows time at full energy, crystals held and energy spent, and GIFT=2 gives the measured seat two crystals' income
npx vite-node scripts/probes/expand-probe.ts 40 player medium 0,1,2,3 # do bots leave home (#456): nests per bot at 3, 5 and 8 minutes, the share still on one nest, and what their army is doing, with the slower pace, drawn walls and Convert on one at a time, for three bots against a player who only expands, or four bots (`bots`); `VARS` picks rules and PACE, WALL_BOT and difficulty knobs per row; MODE=rush for Rush
npx vite-node scripts/probes/convert-probe.ts 80                # Convert: what one or two batches of each kind into each nest type are worth in the next fight, against five armies (ARMY, FOES, BATCHES, CONVERT). In whole matches: pace-probe with EXTRA='{"convert":true}' and MINE='{"convert":true}' (the measured seat's proxy knobs; THEIRS: the other's, in plans mode)
npx vite-node scripts/probes/flow-probe.ts 0,2,16 medium 4 17    # what routing costs (#534): ms per match second, path searches a tick and flow-field memory, with drawn walls on and off (EXTRA, ONLY); the hash shows two builds play alike
npx vite-node scripts/probes/dogpile-probe.ts 16 2              # FFA: share of bot attacks aimed at the proxy over time
npx vite-node scripts/probes/flags-probe.ts 40 medium 2         # 2v2: a flagging stand-in + bot ally, ally answering flags vs not (#403); DANGER=1: the stand-in flags Danger too (#451)
npx vite-node scripts/probes/warp-probe.ts 12 2                 # Warp on vs off on Large 3v3, Giant 6v6 and 4v4v4: gates by reason, riders, nests lost, length, wins by team (#407)
EVENTS=wild npx vite-node scripts/probes/echo-probe.ts 5 giant 30 2  # Echoes (#443): team win rate with a seat alive, idle, or out with each wisp policy (votes, chasing fights)
npx vite-node scripts/probes/ffa-probe.ts                       # who attacks whom, knockout timing
npx vite-node scripts/probes/key-probe.ts 2,3,4 medium 20       # Domination: how matches end, winner behind on key nests
npx vite-node scripts/probes/seat-probe.ts 160 medium 2         # does the seat matter (#456)? 4-bot Tactical FFAs, each map played with the players moved round it: wins by faction, by start (and map shape) and by personality, with p values, and nests and dots over time. PLAYERS=6 for other counts, SHAPE=1.3 for only the maps that wide, ROTS=1 for plain runs, SEEDS=9173,500000 for other maps, OUT=file.json for every game
npx vite-node scripts/probes/layout-probe.ts 10 2 classic,sides large:2v2  # layouts in team matches: length, wins by team and by seat in a team (#409); NOGATES=1 takes map gates away (#408)
npx vite-node scripts/probes/dom-bot-probe.ts 1v1,2v2,ffa4 3 3 40   # Domination: bots with the key-nest plan (#401) vs without; PLAN=new,old, KEYPLAN='{"level":3,"hold":4}'
npx vite-node scripts/probes/collapse-probe.ts                  # how the first-out player loses
npx vite-node scripts/probes/kill-matrix.ts                     # winner vs loser kill shares
npx vite-node scripts/probes/upgrade-probe.ts turtler medium 40   # mirror match: eager upgrader vs never-upgrader, with nests, upgrade dots, idle dots, cap and army per minute; FAIR=1 or WIDE='{"reserve":0}' sends the never-upgrader's spare dots out to take nests (#460)
npx vite-node scripts/probes/supply-probe.ts 20                 # army size vs nests held per minute
npx vite-node scripts/probes/hoard-probe.ts 20                  # idle hoarder vs bots under supply cap variants
npx vite-node scripts/probes/takeoff-probe.ts 24                # runaway leaders: top/2nd army ratio, comebacks
npx vite-node scripts/probes/power-value-probe.ts 40,100,160 30 100,160 40 100,50  # powers and Spear splash by army size and density; value per energy (Surge at its price for that many dots, #469); a blob assaulting a defended nest over 40 layouts, surging what 100 or 50 energy pays for
npx vite-node scripts/probes/nest-drain-probe.ts 30  # Spear siege (#468): seconds for 10 of a kind to knock a nest down, by level; a Shield screen with Spears standing off vs the same army together on a defended nest
npx vite-node scripts/probes/power-usage-probe.ts               # how often bots cast each power
EVENTS=normal npx vite-node scripts/probes/event-probe.ts 4 medium 20   # events per game, who profits
npx vite-node scripts/probes/trace.ts 5 large 1005              # 30 s timeline of one match
```
Probes play their games on `WORKERS` threads (default 8), and so do the map and replay tools that loop over many seeds or recordings. Results come back in game order, so they match a run on one thread. A probe that is its own worker uses `mapJobs` in `scripts/probes/threads.ts`; `trace`, `bench`, `mix-probe` and the one-match tools stay on one thread. `plan-probe` prints a 95% interval on each win rate: 40 games is about ±15%, so a baseline wants 200.

**Campaign balance (#68):**
```bash
npx vite-node scripts/balance/run-probe.ts 24 1          # whole runs: win %, run minutes, losses by depth, warlords, rewards
IDS=spikes,echo N=8 npx vite-node scripts/balance/reward-probe.ts   # win-rate change per reward, suggested tiers
npx vite-node scripts/balance/early-check.ts             # is the early-decision rule safe to use on this code?
npx vite-node scripts/balance/surrogate-probe.ts 1000    # 1000 surrogate runs per difficulty × skill, in seconds
npx vite-node scripts/balance/validate.ts                # surrogate vs 36 full runs per difficulty
npx vite-node scripts/balance/army-probe.ts base,vet 40  # army size vs win rate per node kind, with supply and ward stats (#274); variants for #276 (SLOW)
```
- **The run surrogate** (`scripts/balance/model.ts`) uses the real run logic and policies, but draws each battle's outcome from a model fitted to a fixed battle panel.
  - The panel crosses node kind, depth band, army size and run difficulty, about 1400 battles taken from snapshots of real runs.
  - The model's win odds use the node's bot level and rivals, the Bloom's pressure and strength, the run's bot shift, the army, the proxy's skill, and each node's own hardness, which retries share.
  - Measuring the panel takes about 6 min on fresh code. After that the surrogate gives win rates per difficulty, losses by depth, run minutes, the biomass curve and warlords in seconds.
  - `validate.ts` checks the surrogate against full runs. Re-run it whenever the battle code changes.
- **The camp** (`scripts/balance/camp.ts`, #96): a simple policy buys at camp between battles. `CAMP=army` (for `run-probe` and `surrogate-probe`) grows the fielded broods until they reach 82 dots, where #276's production bonus tops out, then unlocks. The default `CAMP=old` grows only the biggest brood, near its cap. Both probes print the camp economy by third of the run: biomass banked, how often it could buy everything or nothing, the fielded caps, and what it spent.
- These play their battles on a pool of worker threads (`scripts/balance/pool.ts`).
- Results are cached in `.balance-cache/` (gitignored). The cache key covers the job and a fingerprint of the bundled battle code plus the `SUPPLY`/`BOT`/`PERS`/`CROWD`/`CHOKE`/`FLAGS`/`POWER`/`PIERCE`/`LINE` overrides, so any change to the sim, campaign or proxy starts afresh.
- Environment options:
  - `WORKERS=8` sets the number of threads.
  - `BUDGET_MIN=60` stops the sweep after that many minutes. Finished battles stay cached, so re-running picks up where it stopped.
  - `EARLY=1` ends a battle once one team holds over 85% of army plus production for 60 s. It applies only if `early-check.ts` passed on the same code (97% of its calls right over at least 200 battles), and only for the battle classes that passed. Early battles end before the real finish, so their minutes run short.
  - `NOCACHE=1` replays everything.

**Maps:**
```bash
npx vite-node scripts/maps/terrain-probe.ts heavy 40 7 3      # terrain amounts, connectivity, gen time (+ ASCII map)
npx vite-node scripts/maps/map-variety.ts                     # layout stats and start fairness
npx vite-node scripts/maps/map-sheet.ts out.svg medium 4      # SVG contact sheet, one row per layout
npx vite-node scripts/maps/map-sheet.ts out.svg giant 6 000111 sides,strip  # teams as digits, chosen layouts (#409)
npx vite-node scripts/maps/fairness.ts 30 giant sides,strip   # start fairness by walking distance: nests, middle, rivals (#409), map gates (#408)
npx vite-node scripts/maps/loops.ts 20 giant 8,12              # how much free-for-all maps play as one ring: contested nests, neighbours, nests nearer the middle (#482)
CAVES=full npx vite-node scripts/maps/choke-sheet.ts out.svg  # SVG of each nest's tunnel mouths and staging points
npx vite-node scripts/maps/map-mix.ts                         # nest-type mix across generated maps
npx vite-node scripts/maps/bastion-probe.ts                   # stress test: every neutral nest is a Bastion
```

**Save fixtures (#319):**
```bash
npx vite-node -c scripts/capture-saves/vite.config.ts scripts/capture-saves/capture.ts   # this build's saves into tests/fixtures/saves/
```
`tests/net/saves.test.ts` loads every save in `tests/fixtures/saves/` through today's loaders. When a change touches a save format, capture on `main` first; see the README in that folder.

Also in `scripts/probes/`: `matchup-probe.ts` (unit-kind rock-paper-scissors), `hierarchy-probe.ts` (one unit pairing at one army size, with fight details: margin, shooters per target, pack bonus; `ARENA`, `SHAPE`, `TAUNT`, `MODS`, #511), `origin-probe.ts` (where each army comes from: own start, nests by it, the centre, rivals' starts, the field; `HOME_R`, #511), `idle-probe.ts`, `late-start-probe.ts`, `proxy-probe.ts`, `team-dom-probe.ts`, `siege-probe.ts` and `stronghold-probe.ts`. In `scripts/replay/`: `blink-spread.ts` (how scattered the groups are that bots Blink with), `death-split.ts`, `proxy-seat.ts` and `proxy-fit.ts`. In `scripts/net/`: `netsim.ts` (#160), `desync.ts` and `snapdiff.ts`.

`src/proxy/proxy.ts` is a scripted stand-in for a human, built from recorded games (#29): it expands at once, moves one big blob and spends energy freely. Its `recorded` preset (#457) expands about three times as fast, with capture squads that Surge as they go and rallies that follow each order; `scripts/replay/proxy-fit.ts` checks it against a recording.

For sim timing without vite-node overhead:
```bash
npx esbuild scripts/probes/bench.ts --bundle --platform=node --format=esm --outfile=$TMPDIR/bench.mjs
TERRAIN=heavy node $TMPDIR/bench.mjs 5000
```
`node $TMPDIR/bench.mjs --bots [minutes]` times bot thinking per match minute, for four Hard bots and for an idle player against three Beginners (#315).

### Golden outputs (#318)
Refactors must leave outcomes bit-identical. Three dumps are committed in `tests/fixtures/golden/`, and each one is checked against fresh output:
- `hashtrace.txt`: `scripts/hashtrace.ts 60 --full`, a full world hash per second for a spread of matches. It covers every bot difficulty and personality, human seats, Stronghold, Hold the line, keys, small maps, a 12-player Giant map, forced map forms and a campaign heart. CI checks it. `--part=2/4` prints every 4th case from the 2nd.
- `mapdump.txt`: `scripts/mapdump.ts`, a hash of `generateMap` for every form × layout × size × player count × keys × fortress, plus Giant maps at 6, 9 and 12 players, plus the #409 layouts with teams. `npm test` checks every 7th map, except on CI, which checks all of them under Node and Bun. `mapdump.ts 2/4` prints part 2 of 4 (every 4th map from the 2nd).
- `rundump.txt`: `scripts/rundump.ts`, a hash of `newRun` and of every node's battle setup, for 12 seeds × 4 difficulties. `npm test` checks it.

CI splits the hashtrace and mapdump work into parts over four runners. Each part is checked against the matching lines of the golden (line k, k+n, … for part k/n), so Node and Bun each match the goldens and so match each other.

A change meant to alter outcomes regenerates them, so the change shows in the PR diff. Mapdump takes many minutes on one core, so run its parts at once and interleave them:
```bash
npx vite-node scripts/hashtrace.ts 60 --full > tests/fixtures/golden/hashtrace.txt   # a few minutes
for p in 1 2 3 4 5 6; do npx vite-node scripts/mapdump.ts $p/6 > $TMPDIR/map-$p.txt & done; wait
paste -d '\n' $TMPDIR/map-{1..6}.txt > tests/fixtures/golden/mapdump.txt
npx vite-node scripts/rundump.ts > tests/fixtures/golden/rundump.txt
```
`tests/sim/determinism.test.ts` also lints `src/sim/`. It bans engine-dependent `Math`, `Math.random`, clock reads (`Date`, `performance.now`), browser globals (`document`, `window`, …), and imports from outside `src/sim/`.

### Recording your own games (#29)
1. Turn on Settings → Advanced → "Record my games".
   - Each match is stored in the browser (IndexedDB) with its setup, command log and a client trace: camera, selections, input source, nest alerts, pauses, game speed changes, and per-faction stats every 5 s.
   - Skirmish setup then offers fixed **Recording session** scenarios on fixed seeds.
   - Room matches record too (#524). One player's recording holds every seat's orders, the seat changes and the room's names, so only one player needs the setting on. The camera, selection and input trace is that player's alone. A player who rejoined part way gets a partial recording: its trace and stats hold, but it can't be re-run.
2. Settings → Advanced → Download exports everything as one JSON file. Nothing is uploaded.
3. Analyze the export:
   ```bash
   npx vite-node scripts/replay/replay.ts swarm-recordings-*.json         # re-run headlessly, check the final hash
   npx vite-node scripts/replay/human-profile.ts swarm-recordings-*.json  # human vs bot tempo, expansion, attention, per scenario
   npx vite-node scripts/replay/proxy-fit.ts recordings/<file>.json 200   # the human next to the proxy in their seat, then the proxy over 200 seeds of each setup
   ```

Replays only reproduce on the commit that recorded them (stored as `build`); the trace and stats work on any build. Keep exports in `recordings/` (gitignored).

## How it plays

- **Two rulesets** (#520), picked per match in skirmish setup (quick and custom), room settings and a new campaign run:
  - **Rush** (the skirmish and room default): the fast game. Blobs charge in at full speed. It has outriders and the own-kind power prices, and none of the other rules marked *Tactical* below.
  - **Tactical** (the campaign default): slower, where placement matters. It adds counter targeting, weak Spears up close, elbow room, formation moves with quick march, and choosing your start. In a skirmish or a room it also has drawn walls, retype, Convert, the smaller scale and the slower pace (#456); Hold the line keeps the usual pace. The setup carries the rules, so a room's players, saves and replays keep the ones the match started with.
  - The tutorial and the campaign play Tactical without the start picker, drawn walls, retype, Convert, the smaller scale, varied maps or the slower pace: their balance was set without them. A campaign run saved before rulesets plays Tactical.
- **Nests** spawn units in a rock-paper-scissors loop: **Spears pierce Shields, Shields stop Swarmers, Swarmers overrun Spears.**
  - **Targeting (#467, Tactical):** units lean toward shooting what they counter, so a Spear row picks Shields out of a mixed crowd.
  - **Elbow room (#511, Tactical):** at most 4 short-range attackers can hit a unit at once, 6 on a Shield. The rest look for another target or press on, so a big Swarmer crowd can't swamp a Shield line. Spears fire over it, since range is their trait.
  - **Hive → Swarmers:** pack bonus, more damage with friendly Swarmers nearby.
  - **Forge → Shields:** draw enemy fire.
  - **Spire → Spears:** long range, shots splash onto nearby enemies. In Tactical, up close (within 30 px) they deal only 70% damage (#467). Spears take a nest by standing on it, like any unit. Spear siege (#468), which let them drain an enemy nest from range, is off in both rulesets for now.
  - **Den → Raiders:** fast, fragile, capture nests 3× faster. **Outriders (#513):** when a mixed group fights, its Raiders leave the line for the nearest undefended enemy or neutral nest within reach and drain it, then rejoin their order once it's taken or a defender comes. Send Raiders on their own to keep them in a fight.
  - **Bastion:** spawns slowly, beam turret, shields allies in range.
- **Choose your start** (#514, Tactical): during the opening and the first 10 s after GO, three nest shapes sit by your start. Tap one to make your start a Hive, Forge or Den; you can change your mind until the bar under them runs out. Your starting army stays Swarmers. Bots pick at random at GO. Spire isn't offered: a Spire start won far too often when Spears could siege (#468), and it hasn't been measured again since. Not in the tutorial, the campaign or Hold the line.
- **Nest powers:** holding a nest type unlocks its power. **Fortify** (Forge, R): selected dots take half damage but move slower, and a fortified Shield takes half the damage to its side's dots near it. It costs 10 plus 0.4 per dot, 0.1 per Shield. **Barrage** (Spire, F): telegraphed strike at the cursor; the more enemies under it, the more damage it deals. **Blink** (Den, G): teleport the selection toward a point, for 12 plus 0.4 per dot, 0.1 per Raider; G aims first and shows its reach, then click (or G again for the cursor). **Lockdown** (Bastion, T): an enemy nest can't spawn or recover for 8s.
- **Moving a group:** the dots pack out from the point you sent them to, so a big army sent onto a nest fills its ring. A dot across a wall from the point walks round to it. A dot that meets a fight on the way, inside its group's spread, holds there and the rest pack in behind it (#481).
- **Formations** (#505, Tactical): a group of more than one type moves in formation. Shields go in a row ahead, Swarmers across the middle, Spears in a row behind and Raiders on the wings, and the group marches together at its members' average speed: Shields and Spears in it are carried along at that pace (quick march, #526), and Raiders keep to it too. Dots already ahead don't wait; the rows form as the group arrives, within about 2 s of each other. After a turn the rows sort themselves out over about 3 s while the group keeps moving. A selection spread wide marches as separate blocks of units within 100 px of each other: each block keeps its own pace and takes its place in the formation as it arrives, rather than slowing to arrive with blocks far away. In a fight each dot moves at its own speed. Near walls, the map's edge and other nests the formation closes up to fit the room there is, and steps back from a wall just ahead. An order onto a nest marches in formation to just short of it, then packs onto the nest. A group sent to the same place as a group already marching in formation (within 200 px) paces itself to arrive with it, so a split-off flank comes in with the main body. A one-type group, a short move, an order with no room at all, and an order that goes through a gate keep the plain packing. Ctrl, Alt or Cmd with right-click (a double tap on touch) sends a move without the formation.
- **Terrain** (skirmish setup: None / Light / Standard / Heavy):
  - **Rock** blocks movement and line of fire. Units path around it, and gaps between rocks become chokepoints. Blink jumps over it.
  - **Nebula** slows everything inside: ambush ground.
  - **Rift** burns anything standing in it: a risky shortcut that Raiders cross fastest.
  - **Crystal** charges energy for the only team standing on it.
- **Layout** (skirmish setup: Open / Cave belt / Caves): caves start from solid rock and carve chambers around every nest and crystal, joined by winding tunnels with a few alternative routes. **Cave belt** rings the center with rock crossed by tunnels; **Caves** makes the whole map a cave system, with tunnels in from the map edge where wild swarms emerge. Terrain features still go on top.
- **Map** (skirmish setup and rooms: how the nests are spread, picked by the seed on Random):
  - **Classic**, **Open center**, **Core**, **Clusters**, **Lanes**: every player gets the same wedge of a round map.
  - **Sides**: each team starts together on its own side; teammates are neighbours and the teams get the same ground. With uneven teams or no teams it plays as Classic.
  - **Strip**: a long map with one team at each end and nests in lanes between. Only with two sides (a 1v1 or two teams).
  - **Hubs**: tight pockets of nests, with rock between them crossed by narrow paths when the map has rock.
  - **Rim**: an empty middle and a crowded edge.
  - Random picks the last four only on Large and Giant maps.
  - A Giant map with 7 or more starts keeps its middle (#482): Random never picks Rim there, the map is never a ring with a void in the middle or islands round an open sea, and part of each start's share of nests sits toward the middle.
- **Map events** (skirmish setup: Off / Calm / Normal / Wild, seeded like the map):
  - **Wild swarm:** a neutral red-gray swarm that hunts the biggest army nearby. It can contest nests but never capture them. Lure it into a rival.
  - **Supply drop:** lands at fair spots, usually near the weakest player. Hold it alone for energy plus a free nest upgrade; the biggest army only gets the energy.
  - **Colossus:** a slow giant walking across the map. Spears hurt it most. The killing blow earns full energy and a free upgrade.
  - **Regrowth:** neutral nests rebuild their guards, and unowned nests left alone for 45 s go wild again.
- **Capture** a nest by standing on it with no enemies present. Neutral nests have gray guards. A contested nest stops spawning.
- **Upgrade** a nest by feeding it your dots (U): 12 dots for level 2, 24 more for level 3. Each level is shown as an extra orbit ring and a bigger body.
  - **Level 2:** ×1.5 spawns, a light turret, control recovers twice as fast.
  - **Level 3:** ×2 spawns, veteran units (+35% HP, drawn brighter), and the nest's power is 35% stronger (longer Fortify and Lockdown, wider Barrage, longer Blink).
  - A full capture damages a nest: it drops a level when a team captures it from another team's player, so upgrades aren't prizes. That includes taking back your own nest after an enemy captured it. Knocking a nest to unowned costs no level, so taking back your own or an ally's nest before anyone captures it keeps its level, and so does capturing a neutral nest nobody has held.
  - Feeding a damaged nest repairs its control first (the button reads **Repair**).
- **Energy** builds up over time and from kills and captures. **Surge** (Q) costs 15 plus 0.75 per selected dot, 0.4 per Swarmer or Raider: the selected dots get faster, stronger and tougher for 6 seconds. Short of energy, it surges the dots the energy covers, nearest the group's middle. **Nova** (E) costs 60: it sacrifices about 20% of the selected dots and sends out a shockwave.
- **Warp** (#407, X, on Large and Giant maps only): costs 40 and opens a gate between two nests your team holds, allies' included. Press X (or the Warp button), click near a nest for one end, then near another for the other; each end snaps to within 120 px of its nest, and never onto the nest itself: a click on a nest puts the end beside it, facing the other end. With dots selected, the entry starts at the team nest nearest them, and those dots go in when the gate is cast (#452). While aiming, every nest you can use shows its range, and nests off screen get edge arrows you can click. The ends must be at least 600 px apart on foot. The gate winds up for 2 seconds, then stays open for 15 seconds or until it has carried 80 of your team's dots, about 12 a second. It works both ways. While it's up, your team's move orders go through it, either way, when that's shorter. Anyone can order dots onto either ring to go through to the other end; an order near a ring on screen counts as on it, even zoomed out. Dots come out packed together on one side of the exit: toward where they're headed, or, for dots sent onto the ring, on the side away from the exit's nest, where they gather as a group. Each teammate's dots gather at a spot of their own, fanned round that side (#408). Enemies ride free, so an enemy gate near you is a threat: you get a warning and an arrow. It closes early if either anchor nest is lost or locked down. Dots still on their way to it walk on. Then a 20 second cooldown starts. Off in the campaign and the tutorial.
- **Map gates** (#408, Large and Giant): fixed gate pairs that are always open. A map has up to four; about one map in seven has none. With up to four starts, each start (or some of each team's seats) gets one, from open ground behind it to open ground out toward the middle (or a key nest in Domination), and every start's are alike. With more starts, the gates stand on neutral ground, placed so every start's walk to the nearest end comes out about even. Where there's no room, a neutral nest gives way to a gate end, the same nest at every start. The two ends are at least a third of the map apart on foot. Each end stands on its own, a black hole with a mark in the middle; both ends of a pair share the mark. It is small while nobody holds it and swells to full size when it's taken. An end is taken like a weak nest, twice as fast as a level-1 nest, with no defence and no production: stand your dots on it with no enemies there. It stays yours until the other team does the same. Your team goes in at an end it holds and comes out at the other end, whoever holds that one. Dots go in only once they reach the black hole in the middle. Send dots onto an end your team doesn't hold and they take it, then go through. An end is bright and turns fast while your team can use it. A gate has no limit on how many go through, at about 12 dots a second each way together. Your move orders use it when that's shorter, as with Warp. Dots come out on the side facing the nearest nest, and each teammate's dots gather at a spot of their own there. A short beam shows each dot's path from the exit to its spot.
- **Supply:** your army can't grow past 20 + 16 per nest held (8 for each nest past six) + 3 per upgrade level above 1 (the HUD shows army / cap). Production slows as you near the cap (upkeep) and stops at it, so expanding is how you grow and runaway leaders cool off; escalation removes the upkeep and raises the per-nest part late in the match.
- **Anti-snowball:** each extra nest adds less production (nests^0.9), dots near their own nests take less damage, factions that are behind charge energy faster, starting nests are defended capitals, and bots gang up on a runaway leader.
- **Selecting by type:** 1–4 keep Swarmers / Shields / Spears / Raiders from your group (or grab that type on screen), and Shift+1–4 drops a type. Double-click a unit to grab all of its type on screen. The type chips and counter wheel icons work the same way, and Tab cycles. **Splitting a group (#456):** Shift+Z keeps half of the selected dots, half of each type, on the side toward the cursor; again keeps a quarter. Send them off and the rest stay. On a phone, tap a selected label again (see Groups). Control groups are Ctrl+5–9 / 5–9.
- **Escalation:** from minute 5, those comeback rules fade out over 3 minutes so every match reaches an endgame.
- **Map size** (skirmish setup and rooms: Small / Medium / Large / Giant): Small takes up to 4 players, Medium and Large up to 6. **Giant** has twice Large's area and takes up to 12 players, in twelve colours; 7 or more players need it. A room offers seats 7 to 12 only on a Giant map.
- **Teams** (#74, #410): allies' nests wear a chevron, and the strip at the top groups players by team; tap it for the full list, with each player's name. At the start, a YOU tag marks your home and a name tag marks each teammate's, with edge arrows for those off screen. Sending dots or a rally onto an ally's nest flashes its chevron: your dots help hold it, they can't take it. **Side colours** (team matches only: Y, the switch under the team list, or Settings > Game) draws every faction in one of three colours instead: violet for you, aqua for allies, coral for enemies. They stay apart with colour blindness and keep clear of wild swarms, key nests and neutral guards. Text names players by side then: You, Ally 1, Enemy B2 (room players keep their own names). **Names on hover** (Settings > Game, mouse only) shows the owner's name over the nest or dots under the cursor. Both are per device, off by default, display only.
- **Win** by eliminating every rival, or by holding 70% of the nests (60% on Large and Giant maps) for 30 seconds.
- **Pings and flags** (#402) point at a place for your team. Tap V to ping at the cursor: on an enemy's nest or dots it's an Attack flag, anywhere else a plain ping. Hold V and move the mouse (or hold V a moment, or long-press on touch) to open a wheel of flags: Attack, Going, Danger, Defend, Help; point at one and let go of V (or click). Not Alt+drag: in some browsers Alt opens the browser's menu bar and the game never sees it. Holding the right button still for a moment also opens the wheel, and it stays open: click a flag, or click anywhere else to close it. A quick right-click is still an order, sent as the button comes up. A flag on a nest stays on it and clears when the nest changes hands; a flag on enemy dots follows them. Only your team sees them, with a sound and an arrow at the screen's edge when they're off screen. Plain pings last 4 seconds and flags 10. Each player gets 3 at once, then one per 1.5 seconds, and at most 3 up at a time. Pings are `ping` commands in the log, so replays keep them and bots can read them. A player who is out keeps their flags and can still ping (#406). Emotes are more kinds of the same command: everyone sees them, for 3 seconds, at most 2 per player at a time, under the same spam limit.
- **Attack alerts** (#523): when an enemy hits one of your nests, a pulsing red ring circles it, big enough to see zoomed out, and a red marker sits on it, or at the screen's edge pointing to it when it's off screen. Click or tap the marker, or press **B**, to look there; B again goes to the next alert. A blue shield beside the marker shows how many idle dots would come: click or tap it, or press **Shift+B** for the alert in view, to send your nearest idle dots there: 1.5× the attackers, at least 10, less the dots already on the nest. Only dots that can get there within 10 seconds (28 at the slower pace, falling to 17 as dots speed up between minutes 15 and 20) come, on foot or through a warp gate your team can take. Your other nests keep 8 dots each, and one that is itself under attack keeps all of them. The shield stays 2 s after no dots can come, so it doesn't blink, and a press then sends the last order. It's an ordinary move order. To keep the noise down, nests within 260 px share one alert, at most 4 show (the worst: a lost nest, then the most hurt), an alert stays 5 s after the fight and fades, and the sound plays at most every 3 s and not again for a nest announced in the last 12 s. A single passing dot isn't an attack: it takes 3 enemy dots on the nest, or its control falling. While watching, the alerts follow the player the camera follows, without sound or quick defend. **Weak spots** (Settings > Game, off by default): an assist that marks an enemy player's nest your idle dots could take now, at most one at a time. It needs 2× the nest's defenders, at least 12 dots, all able to get there within 10 seconds (at either pace), picked by quick defend's rules, so it never strips your nests or takes guards from one under attack. It shows a green ring on the nest and a green marker (at the screen's edge when it's off screen): click or tap the marker to look, or its button, the Attack flag with a count, to send those dots. It shows alongside alerts. The button stays through a 2 s gap when the strike stops adding up, so it doesn't blink; a mark stays at least 8 s, goes once its strike has been gone that long, and the next waits 20 s. All of it is drawn on your screen only.
- **Bot allies and flags** (#403). A bot ally answers your Help and Defend flags with a share of the dots it can spare, and joins your Attack (or your Going onto an enemy). A bot busy with its own fight (a nest at risk, its dots fighting or marching) doesn't answer until it's calmer. To join an Attack it needs fewer dots than for a Help, and it can turn part of a group already marching elsewhere toward your flag. Short of dots with some coming home soon, it waits up to 5 seconds before it answers. It stays away from a free nest you flagged Going, and its next attack favours an enemy nest you flagged Attack or Going. Danger is a warning, so it gets no answer (#451): a bot ally avoids targets near your Danger flag, or on the straight way there from its nearest nest, unless it can send at least twice the enemies there (counted as at least 12, since a flag on empty ground warns of an army on its way); then it sends enough for them too. A Danger flag within 300 px of the edge of one of its nests moves its home reserve onto that nest, at least 8 dots, the nest nearest the flag first. A busy bot misses Danger flags too. A tick on your flag means help is coming; a cross means it can't. You can answer an ally's Help, Defend, Attack or Going flag too (#439): one you can answer shows a faint tick in its corner (or a dashed rim on the tick or cross of someone who answered first). Click or tap it, or press V with the pointer on it, to say you're on it. A right-click or a wheel over it still goes to the map. A bot that hasn't answered yet then stays out, as it would for a bot's yes, unless the fight is big. Each player answers a flag once, and the answer goes when the flag does. Players have no "can't" answer, and nobody answers a Danger flag. Harder bots answer more often and send more. One teammate answers each call: the bot nearest the flag, or the next one if it says no or stays silent. Once one says yes, the rest stay out unless the fight is big. Bots flag for their team, players and bots alike: Help on a nest they can't hold when an ally has dots nearby, and Attack when they launch a big attack. Each bot flags at most once per 20 seconds, has one flag up at a time, and doesn't flag the same nest twice within a minute or where a teammate's flag already is. Bots on a team have at most 2 flags up at once. Answers are `ack` commands.
- **Bots and Warp** (#407). Normal, Hard and Brutal bots open a gate to defend a far nest of their own that nothing nearby can hold, when a group of 16 or more dots waits more than 900 px of walking away. Hard and Brutal ones also open one to answer an ally's flag or to attack, when the walk is over 900 px and the team holds a nest within 350 px of the target. A bot treats enemy dots headed into a gate that lets them out near its nest as a threat there. Beginner and Easy bots never warp.
- **Game speed** (#458: skirmish setup, or the pause menu in any single-player match: a skirmish, a campaign battle, a tutorial mission): 0.5×, 0.75× or 1×. It runs the same match slower in real time. The match clock and its countdowns (Domination, waves, wild swarms) count game seconds, so they slow down too; the tutorial's reading pause does not. While slowed, the speed shows by the match clock. Per device, 1× by default. Not in rooms.
- **Resign** from the pause menu, in a skirmish or a room match (#291). (Bots resign too at the slower pace, see below.) In a skirmish the match ends as a defeat. In a room your dots die, your nests go unowned, and you watch the rest. When the last human still playing resigns, the match ends: the live team with the most nests wins (then the most dots), and a team with a resigned player can't win this way.
- **Domination** (skirmish mode, and campaign Domination battles) swaps the nest share for gold-ringed key nests, sealed for the first minute. Only the side holding the most key nests uncontested scores, a point a tick for each; on a tie at the top nobody scores (#255). The first side to the target wins: 45 seconds' worth per key nest, counting at most four.
- **The slower pace** (#456, Tactical skirmishes and rooms, except Hold the line, whose waves keep their own clock). Dots walk at 36% of the usual speed (60% by the end of minute 20), nests make dots at half the rate, energy trickles in at half the rate, crystals give half their usual energy, drawn walls cost half their usual energy to build and repair, and nests take about eight times as long to take, drain or repair. Dots and turrets deal 70% of their usual damage, to walls too, so fights last about 40% longer; powers and rifts hit as usual. Bots gather big attacks in the open for about 8 seconds before striking (a Beginner goes straight at a player, and its turns to attack players last longer), and rest 30 seconds between strikes, though never from a rival who holds more nests than they do. Bots with no way back resign: from minute 4, a side of bots whose army and production have stayed under a third of the strongest rival's for a minute gives up. Players still standing against it are asked first, on a small card, and all of them have to accept; a no is final, and unanswered it asks again later. A side with a player on it never resigns, nor does one holding a key nest in Domination. The comeback rules fade from minute 10 instead of 5. From minute 15 to 20, walking, fighting, capture speed and the bots' rests go back to the usual, spawning and the energy trickle rise to 75% (crystals stay at half), and the share of nests that wins falls by 15 points (not below 52%), so matches end. The numbers are `PACE` in `src/sim/pace.ts`.
- **The smaller scale** (#456, Tactical skirmishes and rooms; the shares are in `src/sim/small.ts`, the view in `src/game/scale/`). Dots, nests and crystals are drawn smaller and the camera stays closer, so rocks and distances feel bigger. The rest shrinks with them: dots stand closer and shoot less far (Spears lose the least, a wall's guards the most), turrets reach less far, crystals and supply drops have a smaller zone, Convert's machine is half as big, drawn walls have shorter segments and may stand nearer a nest, Nova, Barrage and Warp's rings are smaller, a Barrage lands nearer your nests, and Blink jumps a little less far. In Hold the line, which has no slower pace, dots walk at 60% of the usual speed. An order onto a crystal or a drop goes to its middle. Hold `` ` `` or 0 to see the whole map: let go to return, or click a spot to go there. On a phone, pinch out past the limit; tap a spot, pinch in or press Back to return.
- **Varied maps** (#456, skirmishes, rooms and the menu's battle; `src/sim/mapgen/varied.ts`): rocks become crags, split rocks, boulder fields and ridges, and rifts get ragged edges and side fissures, the same for every player. Dots path through every gap of about 20 px and up. A fortress (Hold the line, Stronghold) keeps its own walls as built, among varied rocks. Hand-made maps and the campaign keep plain shapes. Settings > Display has the look of rock (Ledges, Facets, Plain) and of rifts (Lava, Classic).
- **Drawn walls** (#534, Tactical skirmishes and rooms; every number is a proposal):
  - **Draw** (left button or touch only): select 2 or more Shields, press K or the Wall button (it shows with Shields selected; the cursor turns to a cell while armed), then drag a line, or click or tap one of your nests to ring it. One stroke disarms it, so an ordinary box drag never draws. A click elsewhere, K, the button again, Esc or a right-click cancels. Right-drag doesn't draw. A line takes as many Shields as its length needs, up to those selected, the nearest first; the rest of the selection keeps its orders. A box that caught an old wall's holders and fresh Shields builds with the fresh ones, so the old wall keeps its holders.
  - **Segments:** the line is cut into segments 30 px long, and one Shield goes to stand in the middle of each. A segment stands, and blocks enemies and wild dots, as soon as its Shield is in place: it starts at 300 of its 600 hit points for no energy. Your side walks through. The Shield then builds it up, 30 hp a second, paying 0.01 energy per hp (a ring of 12 costs 36 to finish, a wall of 50 about 150; half that at the slower pace). Where the line crosses rock, the rock stands in for the wall: those segments need no Shield.
  - **The Shield is part of its segment:** enemies can't strike it and it doesn't fight. They strike the segment. When the segment breaks, its Shield dies with it and the gap shows as two stubs with a red ring. A Shield that takes the empty place raises the segment again: the nearest spare of the order within 260 px (the Shields the line didn't need), or with no spare the nearest idle Shield of yours in that range. A segment whose Shield leaves falls at once, so Shields sent to a new wall leave no old one standing. A Shield that leaves a worn segment brings the wear with it: the next segment it raises starts from what the old one had left (if that is under the free 300), so lifting a wall and drawing it again repairs nothing. Quick defend never takes a Shield off its wall.
  - **Guards:** with units selected, give a move order on one of your walls (right-click it, or tap it): they guard it instead. The wall lights up under the cursor when the order would do that. The order snaps to a wall within 10 px on screen with a mouse, 24 px on touch. The units take posts in rows 10 px behind the wall, spread along it, Spears in the front row and the rest behind. Only the first two rows are guards; any more units line up behind them as ordinary units, free to chase or take another order. Behind is the inside of a ring, else the side your nearest nest is on. A guard at its post holds there instead of chasing, fires over the wall, and reaches 80 px whatever its kind (enough to hit a Spear striking the wall from its full range); a small ring marks each guard of the front row. Enemies must break the wall to hit it. Any other order takes a unit off guard, and so does the wall's end.
  - **Joins:** a line that ends within 24 px of your own wall, rock or the map's edge is pinned there. A line that ends near its start is a ring.
  - **Moving them:** double-click (or double-tap) one of your walls to select its Shields and nothing else; the wall lights up under the cursor. A move then lifts the wall, and K draws it somewhere else. A move that catches wall Shields with other dots leaves them on the wall; a move of wall Shields alone lifts them.
  - **Clear of nests:** a wall keeps 30 px outside every nest's edge. A stroke drawn closer bends round it, so the smallest ring takes 12 or 13 Shields; with fewer they hold an arc of it. From an enemy's nest it keeps 110 px, past any turret's reach: a ring there takes 28 Shields or more.
  - **Breaking it:** a unit fires on an enemy wall that lies between it and its target or its order point, from as far as its weapon reaches, and before the units behind the wall: a thin beam shows each strike. Routes price an enemy wall in: a unit walks round it when that is less than about 320 px longer, and otherwise goes through, striking the segment in its way. Bots judge a wall to be in the way by the same route. Spears hit walls 2× as hard. A wall deals no damage itself: its guards do. Nova, Barrage and Scorch hit every enemy segment in their radius for 10× their damage to a unit (a Nova takes 110 to 220 off a segment, a Barrage 120 to 200); a wall's Shields take none of a Barrage's budget. Turrets pass over a wall's Shields. Blink lands 30 px short of an enemy wall, and a jump that passes within 30 px of a wall's end stops too. A segment is not repaired while under fire: its Shield builds it up again 4 s after the last strike. A player with no nest left loses its walls at once; its Shields go free.
  - **Shelter:** a nest enclosed by its owner's standing walls spawns up to 25% faster, building up over 30 s. Joined walls, rock and the map's edge all count toward the one enclosure, as long as it is not too large (500 000 px², about a circle 400 px in radius). A breach starts it over. A faint ring on the nest fills as it builds.
  - **Retype:** with any of your nests in the selection, dots or not (a box drag over your dots catches the nest under them), the attune buttons (#461) change what they make, for 15 energy and a level each. With several nests a button changes every one not already that type and shows the total price; it is lit when all of them are that type. Capitals, Bastions and other players' nests in the box are left out. A nest stops spawning for a few seconds while it changes over. When you pick your start's type, your starting dots become that kind too.
  - Bots wall a threatened or upgraded nest: a line across one of its mouths, rock to rock, where the map has rock, else a ring when they have the 12 or 13 idle Shields it takes. With enemies at one of their walls they often post idle units behind it as guards, Spears first. They count your walls as defence, bring Spears to them, and leave a crystal or drop behind your wall alone.
- **Convert** (#456, Tactical skirmishes and rooms; every number is a proposal): a Hive, Forge, Spire or Den of yours turns other dots into its own kind. A Bastion doesn't. Bots don't use it.
  - With dots selected, press J or the ring button. Each nest that can take some shows what would go in and what would come out: tap or right-click it. It stays armed while another nest can take some. A click elsewhere, J or Esc lets go; a right click elsewhere lets go and gives its order.
  - One batch at a level-1 nest is up to 24 Swarmers, 15 Spears, 9 Shields or 37 Raiders, all of one kind. Level 2 takes half as many again, level 3 twice as many. It starts as the kind you selected most of, lit among the type buttons; while armed, those buttons and 1-4 choose another, and leave the selection as it is. Only dots within 400 px of the nest go, nearest first, and none that are fighting or holding a wall. The rest keep their orders.
  - Dots are worth their spawn time, less a tenth: 24 Swarmers make 8 Shields, 13 Spears or 33 Raiders; 9 Shields make 19 Swarmers. What's too little for a dot goes toward the nest's next one.
  - A full batch takes about 30 s at any level, and goes to the nest's rally point. The nest takes one batch at a time, and keeps spawning. Dots inside still use supply. What comes out may take you past the supply cap; nests then spawn nothing until you are back under it.
  - A machine builds itself just outside the nest, on the side the dots come from. They walk into it, and come out changed; it folds away when the batch is done. Between rock or wall Shields it stands wherever there is room, closer in if it must. A small row below the nest shows what is still to come: zoom in to read it. Everyone sees both. While enemies stand on the nest, or Spears have drained it, the work stops, both dim, and dots still walking there defend it; they go in once it is clear, unless you order them elsewhere. A batch comes out as the kind promised even if you retype the nest meanwhile. If the nest falls, the dots inside are lost.
- **Rally points home** (#532): L, or ⟲ in the HUD, sends every rally point back to its own nest. A box drag selects the nest under your dots, so a move order also moves that nest's rally point and new dots follow the army. One press undoes that for all your nests: the rally beams go, and new dots stay at the nest that made them.
- **Groups** (#456, in Rush and Tactical, not in the tutorial; the code is in `src/game/groups/`):
  - **Rally points stay put.** An order to a selection of dots and nests moves only the dots, so new dots gather at the nest that made them. To move a rally point, select nests alone. A click or tap anywhere on your nest picks the nest, even with dots standing on it. When all the dots of a mixed selection die, its nests are deselected too. Double-clicking empty ground no longer selects everything (Z and All still do), as that would take every nest's guard along.
  - **Labels** (Settings > Game: one switch for Rush, one for Tactical, both on by default; a campaign battle follows its run's ruleset). Each of your groups of 10 or more dots has a small tag under it with the number of each type. Click it to select the group, or one shape in it to select that type; Shift adds. Once a group is selected, drag from its label to send the selected dots: a line shows where, and Esc, the right button, a second finger or letting go over the HUD cancels. On a phone an order (a tap on the map, a drag from the label, a wall, or the ⌂ button) also deselects, so the next tap picks something new; Surge and Nova don't. A second tap on the label, or on one shape in it, keeps the half farther from your nearest nest (the cell shows half filled), and a third takes them all back. A drag from a label that isn't selected draws a box as usual. Labels keep off nests where there's room, and a click inside your nest is always the nest's. They fade once you zoom in far enough to read the dots, or out until they would cover the map (sooner on desktop), and a phone can zoom in that far. The switches change only the labels: everything else in this list stays.
  - **What a group is.** Dots standing or marching together. Nothing to set up: they merge when they meet and split when they part. The dots at home on a nest (made there, or sent onto it) are that nest's group, so an army passing through or parked beside it doesn't pick them up. Shields holding a drawn wall aren't in any.
  - **Trouble glow.** The edge of the screen glows red toward an off-screen nest that has lost some of its control, stronger and beating faster as it nears falling. The two worst show. It doesn't beat when the system asks for reduced motion.
- **Tutorial** (main menu → Campaign): five short missions on hand-authored maps (moving and capturing, rally points and nest types, a first fight with Surge, upgrades with Barrage and Nova, then terrain, crystals, domination and attack alerts), about 10 minutes in all. It ends with a 1v1 against a Normal bot, after which the menu suggests a next step. Missions live in `src/game/tutorial/missions/`, progress in `progress.ts`; `tests/tutorial/tutorial.test.ts` plays each one headlessly.
- **Bots** have four difficulties (Easy to Brutal; only Brutal gets a production bonus) and four personalities. Every bot expands for the first 90 seconds, then:
  - **Rusher** attacks nearby players, commits hard, and Surges as soon as a fight starts.
  - **Turtler** upgrades nests, builds Bastions and keeps a big home guard.
  - **Expander** prioritizes neutral nests.
  - **Opportunist** circles fights between other players to grab contested nests, and picks on the weakest player in big free-for-alls.
  - In **Domination** (#401) bots from Easy up go after the key nests of the side holding the most, harder the closer it gets to the target, and keep at it while they fight on them. Normal and up also send part of their army straight there near the end. A bot with no bot allies keeps a garrison on the key nests it holds, sized by the enemies nearby; allied bots go for the same key nest and keep none. Beginner bots don't.

## Architecture

```
src/sim/      deterministic simulation — no DOM, no Math.random, no clock
  world.ts      structure-of-arrays typed arrays (up to 8192 units), nests, factions
  step.ts       step(world, commands) at a fixed 30 Hz
  spatial.ts    uniform grid rebuilt each tick with a counting sort
  combat.ts     nearest-enemy targeting (staggered retargeting), damage, kills
  movement.ts   steering + capped separation, feeding nests
  nests.ts      capture/control, spawning, Bastion turrets
  commands.ts   the only way to change the world: move / rally / upgrade / surge / nova
  ai/bot/       bot players — run inside the sim and issue the same Commands as humans; flags.ts answers allies' flags and sends its own (#403)
                index.ts (Bot and the order of a think's steps), config.ts (names, difficulty and personality tables, knobs; no imports, so net and UI load it alone), context.ts (one think's shared state, the scratch buffer), assess.ts (idle units, nest strength, defense), targeting.ts (scoring and launching an attack, crowd pressure), staging.ts (choke play), objectives.ts (crystals, drops, the Colossus, the citadel guard), feeding.ts (repairs and upgrades), powers.ts (dodging Barrages, casting powers), gentle.ts (Beginner bots' turns with players), domination.ts (the key-nest plan: garrisons, contesting an enemy's score), warp.ts (when to open a Warp gate, and enemy gates as a threat, #407), walls.ts (ringing a threatened nest, walls as defence, Spears first, #534)
  ai/chokes.ts  tunnel-mouth map bots read: where chambers narrow, where to stage an attack
  mapgen/       MapParams → MapSpec: rotationally symmetric nests + terrain from a seed (crowded.ts: what changes on a Giant map with 7+ starts, #482); the seed also picks the shape, density, form (ring, river, spiral, regions, islands, warrens...) and fill (scattered or noise rock); the camera turns the map to fit the screen; `?maps` previews them
                index.ts (generateMap), params.ts (sizes, presets and their parsers, MapSpec), layout.ts (layouts, pickers, one placement attempt, key nests), terrain/ (index.ts: generateTerrain and the order of its parts; context.ts: the state and checks they share; crystals.ts, forms.ts (walls), fields.ts (routes, spacing), nebula.ts, rift.ts), caves.ts (chambers and tunnels), events.ts (event spots), frame.ts (the frame the parts share), grids/ (polar cell grids, noise and warrens rock, the islands' sea)
  terrain/      walls/fields as capsules + cave rock as a distance grid; tile flags, collision, line of sight, cached flow fields
                index.ts (Terrain: collision, line of sight, tile lookups), geom.ts (capsule maths), spec.ts (TerrainSpec and its parts), tiles.ts (tile flags, rastering, nearest free tile), rock.ts (cave rock grids and their caches), fields.ts (flow fields: the searches and the bounded store), flow.ts (the walks on them: steer, pathDist, trace), reach.ts (flood fills: reachableFrom, connected, cutOff, BlockMask)
  events.ts     living-map director: wild swarms, supply drops, the Colossus, garrison regrowth
  mathx.ts      table-based deterministic sin/cos
  modes/        match modes: keys.ts (key nests and domination: win checks and the HUD readout), siege.ts (Hold the line), heart.ts (the Bloom's heart), fortify.ts (Stronghold fortresses)
  util/         shared sim helpers: weighted pick, union-find, grid flood fill, copying a polar feature into every sector
  gates.ts      Warp gates (#407) and fixed map gates (#408): anchoring the ends, routing move orders through a gate, carrying dots across
  walls.ts      drawn walls, shelter (#534): posts, segments, joins, blocking and breaking; playtest.ts registers it, loaded on first use (playtestLoad.ts)
  convert.ts    Convert: dots into a nest, out as its kind; registered and loaded the same way
  pings.ts      map pings, flags and emotes (#402, #406): adding one, the spam limit, following and expiry, who sees them, which ones bots hear
  hash.ts       state checksum
  rules.ts      rulesets (#520): which of the #456 rules a match plays (MatchSetup.rules), the Rush and Tactical presets
src/main.ts   the app shell: the menu and skirmish screens, a match's start and end, the pause menu, and the frame loop
src/app/      the app's flows (#308): context.ts (the state and calls they share, so none imports main.ts). The campaign, tutorial, room and dev scenes each load on first use (#197, lazy.ts): main.ts imports them by type only, and prefetches the campaign and tutorial once the menu is up. What only a Tactical match needs (tactical.ts: walls, the slower pace, Convert and their UI) loads the same way (tacticalPart.ts), or while players wait in a Tactical room. A failed load (offline, or an old tab after a deploy) offers a reload
  tutorial.ts   the tutorial's menu, mission briefing, play and debrief, and the ghost cursor
  campaign.ts   the procedural campaign's run hub, map, battles, debrief and saves
  room/         lifecycle.ts (the multiplayer menu, a room's lobby, hosting handoffs, save and resume, leaving; loads net/mp), inMatch.ts (a room match's pause menu, players table, desync card, banner and leaving), storage.ts (room links, what a tab keeps about its rooms)
  dev/          dev URL flags (?bench, ?maps, ?playtest…; the scenes are start.ts and scenes.ts), the perf/audio overlay, window.swarm, netLog/turnGaps
src/game/     Session: LocalSession (fixed-timestep driver + command log); nova.ts (who a Nova would hit, shared with the tutorial); alerts.ts (which of your nests are under attack, merged and rate-limited, #523); defend.ts (quick defend's move order, and the weak spot assist's strike)
  replay/       recording.ts (Recorder: a match's setup, command log, client trace and periodic stats), replay.ts (re-runs a recording or a command log to its hash), store.ts (recordings and saved room matches in IndexedDB, the JSON download)
  view/         the match on screen: index.ts (GameView: session, selection, orders and powers, the opening), coach.ts (steps a mission or briefing, the reading pause), markers.ts (edge arrows, key-nest arrows), selection.ts (pure pickers: nest and dots under a point, kind counts, centroids), feedback.ts (rings, sounds and toasts for fx events), bloom.ts (the Bloom's nest growth), aim.ts (a power's aim), pings.ts (your team's flags and everyone's emotes: their pulse and sound, where their icons go, what a ping lands on, the emote mute), alertMarks.ts (attack alerts on screen, #523: the rings, where the markers go, the jump key and quick defend), watch.ts (following a player while you watch, #406)
  tutorial/     missions/ (the mission scripts: basics.ts, powers.ts, endgame.ts), types.ts (Mission, Step), maps.ts (map and setup builders, brisk), helpers.ts (step checks, coach lines, demos), run.ts (MissionRun), progress.ts (what's done, in localStorage), catalog.ts (mission ids and titles, for the menu and HUD without the mission scripts)
src/net/      multiplayer (#152): wire codec, lockstep (Sequencer, NetSession), lobby, match, transports
              (WebRTC via Trystero, BroadcastChannel for local tests, a fake network for the net-sim); loaded only when used
  wire/         codec.ts (the binary codec for wire messages, #157: each kind's encoder beside its decoder), bytes.ts (Writer and Reader: the only varint code), protocol.ts (the wire messages as objects, `PROTOCOL_VERSION`), snapwire.ts (world snapshots on the wire, #164), seal.ts (seat seals, #192)
  lockstep/     sequencer/ (index.ts: the Sequencer, the host's turn clock; state.ts: its options, the state a successor takes over, rebuildState, oddOnes), session/ (index.ts: NetSession, one client's lockstep driver and catch-up; jitter.ts: arrival offsets, the buffer target and its histogram; pending.ts: orders not yet run, and resends), desync.ts (desync reports and their replay), netlog.ts (the room traffic log, #216)
  transport/    transport.ts (the `Transport` seam, LoopbackHub, Router), webrtc.ts (WebRTC via Trystero), broadcast.ts (BroadcastChannel, `?net=local`), ice.ts (TURN relay credentials, #163), fake.ts (FakeNetwork on a virtual clock, #160), harness.ts (whole net matches on the fake network)
  lobby/        the room's lobby (#162): state.ts (the lobby types, parseLobby, roomProblem, buildNetSetup, join and play order: pure, no transport), names.ts (typed player names: cleaning, uniqueness, what a seat shows as, #405), host.ts (HostLobby), guest.ts (GuestLobby)
  match/        one networked match from this peer's side (#162, #166, #190): index.ts (NetMatch: the app's handle, transport dispatch, the tick), context.ts (MatchCtx: the state its parts share), election.ts (beats and round trips, claims and leads, handing over, losing touch), runner.ts (the runner's chores: taking over as host, publishing the ranking, moving to a better-placed player), ranking.ts (pure ranking and the timing constants), desyncCollect.ts (a desync's worlds and report), snapServe.ts (rejoiners' snapshots), types.ts, save.ts (saved matches), local.ts (the `?lag=` match, loaded on its own)
src/render/   WebGL2: instanced units, beams, SDF nest shapes, terrain baked to a distance texture; particles; camera; rockStyle.ts (how rock and rifts are drawn: Settings > Display, per device, display only) and rockLook.ts with riftLook.ts (their shaders, loaded on first use)
src/input/    mouse / touch / keyboard → actions; client-only selection; pingwheel.ts (the flag wheel, #402)
src/ui/       DOM HUD, menus, settings, end screen; mobile mode (body.mobile: touch layout + wording)
  common/       shared helpers: dom (el, esc), format (m:ss), labels, fade, motion, mobile mode, countUp, wakeLock, cover (which modals pause the menu's demo), nesticon (nest shapes in text), pingicons (flag icons and colours)
  menu/         the menus and the screens around a match: menu.ts (main, skirmish and campaign menus, menu cards), setup.ts (custom skirmish setup, map fields), tutorial.ts (mission list, briefing, debrief), settings.ts (the settings: tiles that open a page each, in the Settings screen and the pause menu, and the relay field; loads on first use), controls.ts (controls lists, How to play), pause.ts (pause menu), end.ts (end screen and its chart), demo.ts (the tutorial's ghost cursor)
  hud/          the in-match HUD: index.ts (Hud: the top bar, energy and powers, toasts, layout), siege.ts (Hold the line's waves and boons), coach.ts (the tutorial coach and its spotlight), cards.ts (selection line, type chips, counter wheel, nest card), banner.ts (key-nest strip and the domination countdown); teams.ts (who's on your team, in text), resign.ts (resigning), pings.ts (flag icons over the map, #402), spectate.ts (the bar while you watch: follow, emotes, mute, #406)
  campaign/     campaign screens: hub.ts (runs and past runs), camp.ts (the camp modal), starter.ts (starter pick), text.ts (unit glyphs, brood chips, warlord fates), march.ts, pace.ts; after a battle: debrief.ts, defeat.ts, rewardpick.ts (reward and recruit picks, worded by rewardlook.ts); before one: broodpick.ts (numbers from fielding.ts), battlepeek.ts (the map and rivals up close); the node card: nodestatus.ts, nodelook.ts, whynot.ts, costs.ts, campcosts.ts; the map: mapcam.ts (camera math), mapsheet.ts (the phone sheet), runtour.ts (first-run tour), dotbuckets.ts (batched dot fills)
    runmap/       the run map: index.ts (the screen), state.ts (what it keeps between frames, the Bloom's advance), camera.ts (drag, pinch, zoom, flights, hit tests), draw.ts (drawMap), fog.ts
    fx/           the run map's effects and art: bloom.ts (the Bloom's edge, spores, tendrils), icons.ts (node icon styles), battleMap.ts (battle-map pictures for cards), art.ts (their caches), swarm.ts (your swarm's dots), index.ts (MapFx)
  dev/          dev-flag scenes: playtest.ts (?playtest), creatures.ts (?creatures), fortressGrid.ts (?fortress), mapGrid.ts (?maps)
  lobby/        multiplayer screens, loaded with net/mp: screen.ts (a room's lobby), roster.ts (its player list, team groups and the panel that edits a row), summary.ts (what the room plays, in a line and as a guest's list), cards.ts (the Multiplayer menu, desync and message cards); roomExit.ts (Leave room labels and the card before leaving) is in the main chunk
src/audio/    procedural WebAudio: engine.ts (AudioEngine: what the game calls; settings, the theme, the per-frame update, one method per effect), ambience.ts (the drone), quality.ts (High and Low, voice caps, ?audiooff=), synth.ts (hz, white noise)
  sfx/          the sound effects: core.ts (SfxCore: the context and buses, placing a sound for the camera, voice caps, tone and noise), then one module per part of the game: ui.ts, world.ts (deaths, captures, powers), living.ts (living-map events), bloom.ts, domination.ts (and the match's end), runmap.ts (the campaign outside battles)
  music/        the score: index.ts (Music: the graph and the layer levels), sequencer.ts (the step clock, chords and moods, what plays on a step), instruments.ts (pad, arp, bass, drums, lead as functions of ctx, dest and time), themes.ts (keys, modes, progressions), styles.ts (meters, grooves, melody rhythms)
src/campaign/ the procedural campaign's rules, pure and seeded (docs/campaign.md): broods, rewards, warlords, a node's battle, saves
  run/          a run: index.ts (newRun: the map and its battles), types.ts (RunState, RunNode, the difficulty rules), graph.ts (scatter, links, walks), bloom.ts (the Bloom's edge and pace), turns.ts (steps, resolveTurn, the checkpoint), camp.ts (spending, retries), rewards.ts (picks), warlords.ts
src/common/   code with no DOM or sim ties: storage.ts (localStorage that never throws; keys kept as they are)
src/assets/   vendored font (Chakra Petch, OFL)
scripts/      headless probes and map tools (run with vite-node)
tests/        vitest suites, all headless, in folders named for the src/ area they test (sim/, net/, campaign/, ui/, …; tools/ for scripts/; build/ for the production build); helpers.ts, rig.ts, storage.ts and fixtures/ are shared
```

**Why deterministic:** the same seed and command log always produce the same match, and `tests/sim/sim.test.ts` checks this. That gives us:
- **Sequenced-lockstep multiplayer** (#152): clients send Commands to one Sequencer, which stamps each with an execution tick and broadcasts a closed turn every tick without waiting for anyone. Each client steps tick T once turn T arrives, behind a small jitter buffer, and reports `fullHash` to catch desyncs. A laggy player's own orders take longer; nobody else stalls. Sequencer and clients keep only the last few minutes of turns; each client's order and control logs are the match's record ([docs/net-history.md](docs/net-history.md), #316).
- **Replays**: `LocalSession.log` already records every command.
- **Headless bot-vs-bot tests**.

## Roadmap

1. ~~Core engine + playable skirmish vs bots~~
2. Balance pass after playtesting
3. Campaign: about 10 levels in JSON, a level-select screen, progress in localStorage
4. Multiplayer (#152): sequenced lockstep. The Sequencer runs in the host's browser over WebRTC (P2P), and the same class can later run in a relay. Bots fill empty seats, and an Easy bot takes over a dropped player's seat
5. Replay viewer and map editor

## License

[MIT](LICENSE) © 2026 Fourth Contact / Dibz15
