# Save fixtures (#319)

Real entries the game wrote to browser storage, kept exactly as an older build left them. `tests/net/saves.test.ts` loads every file here through today's loaders and checks that the save still works: a run is still playable, a room still runs again, a saved match still resumes to the same world hash.

The tests built "old" saves from today's code before this, so a change to a save format went unnoticed. These files don't change with the code, so they catch it.

## What's here
One file per kind of save, named `<kind>.<build>.json`:

| Kind | Where the game keeps it | Written by |
|---|---|---|
| `campaign-run` | localStorage `swarm.run.v<RUN_VERSION>.<id>` | `campaign/store.ts` `saveRun` |
| `campaign-history` | localStorage `swarm.runHistory` | `campaign/store.ts` `finishRun` |
| `run-guide` | localStorage `swarm.runGuide` | `campaign/tour.ts` `saveGuide` |
| `battle-briefs` | localStorage `swarm.battleBriefs` | `campaign/briefings.ts` `markBriefSeen` |
| `tutorial-progress` | localStorage `swarm.tutorial` | `game/tutorial/progress.ts` `saveProgress` |
| `setup-prefs` | localStorage `swarm.setup` | `game/matchSetup.ts` `savePrefs` |
| `seat-token` | sessionStorage `swarm-seat:<room>` | `app/room/storage.ts` `seatToken` |
| `told` | sessionStorage `swarm-told:<room>` | `app/room/storage.ts` `addTold` |
| `hosted-room` | sessionStorage `swarm-hosted:<room>` | `app/room/storage.ts` `saveHosted` |
| `match-save` | IndexedDB `swarm` / `matches` | `game/replay/store.ts` `saveMatch` |

Each file holds the storage, the key and the entry: `value` when it's a JSON object or array, `raw` when it's plain text. In `match-save`, the world snapshot (a `Uint8Array` in IndexedDB) is `{ "$bytes": "<base64>" }`.

Not covered: one-value settings (`swarm.audio`, `swarm.hideTips`, `swarm.character`, the audio quality, resolution, relay and recording flags, and the quick and campaign difficulty picks). Each loader falls back to its default on anything it doesn't know.

## Adding fixtures
When a change touches a save format, capture the formats as they are **before** the change, on `main`:

```bash
npx vite-node -c scripts/capture-saves/vite.config.ts scripts/capture-saves/capture.ts
```

- It writes one file per kind, tagged with the short commit (`--tag <name>` to choose). It refuses to run with uncommitted changes outside this folder, since the tag would name the wrong build, and it never overwrites a file that exists.
- Commit the new files. Keep the old ones: every build's saves should keep loading.
- A new kind of save: add it to `scripts/capture-saves/capture.ts` and give it a check in `CHECKS` in `tests/net/saves.test.ts`. The suite fails on a fixture with no check, or a check with no fixture.

## When one fails
A failing fixture means saves from that build no longer load as they did. Fix the loader so they do, with a migration where needed, as `loadRun` does for older runs. Don't edit or delete the fixture.

Two failures can be deliberate. Only for these, delete the failing fixtures and say which in the PR:
- **`RUN_VERSION` bumped:** `listRuns` drops runs saved under another version, so every active run is lost. The check says so. Ask before doing this (CLAUDE.md, Campaign and tutorial). Delete the older `campaign-run` fixtures and capture one on the new code.
- **The sim's world changed** (`sim/snapshot.ts`, the world's fields, or map generation, since `restoreWorld` builds the map again from the setup): `match-save` then fails its hash check. A saved match only resumes on the build that saved it, as peers on another build are refused, so this is expected. Delete the older `match-save` fixtures and capture one on the new code.
