# Turn history in multiplayer

How much of a match each side keeps, and why (#316).

## What is kept

A match closes one turn per tick: 30 a second, about 108,000 an hour. Most are empty.

| Where | What | How much |
|---|---|---|
| `Sequencer.history` | closed turns | the last `keepTurns` (5 minutes), up to twice that between trims |
| `NetSession.history` | turns this client took | the same window |
| `NetSession.log` | every order run, `{ tick, cmd }` | the whole match, from `logFrom` |
| `NetSession.ctrlLog` | every control entry, `{ tick, ctrl }` | the whole match, from `logFrom` |

`log` and `ctrlLog` are the match's record. They grow per order and per control entry, not per turn. A few thousand orders an hour is small. With the setup they replay the whole match: recordings, replays and desync reports use them.

The turn arrays are trimmed in batches. A turn's close or step copies nothing; once the array reaches twice the window, the oldest half goes.

## Who needs what

**A client missing a turn** (`ack.want`) asks within a second or two of the gap. The sequencer resends from its window. Nothing recovers a client that falls behind the window mid-match: that would take five minutes of lost turns while later ones keep arriving. A hidden tab still takes turns into its buffer, and a dead link makes the seat rejoin from a snapshot.

**A late joiner** (#164) gets a snapshot of the host's world and the turns after it. It needs no history. Its record starts after the snapshot (`logFrom = tick + 1`).

After the end, turns still close (#233) but the host's world stays at the end tick, so the turns after it leave the window. The snapshot then says which turn comes next (`SnapMeta.next`). A finished world skips the turns between, which nothing would step. It misses their control entries (host and ranking changes after the end); the lobby tells a rejoiner who hosts.

**A successor with the old host's state** (`handoff`, #166) gets `SequencerState` and builds its sequencer from its own window of turns. The state carries everything else: seat states, dedupe windows, pause allowances.

**A successor without it** (the old host vanished) rebuilds the state with `rebuildState`:
- Seat states, pauses called and a halt come from `ctrlLog`, which covers the whole match. The window alone would miss a seat that went to its bot an hour ago, and the new sequencer would take it for a human.
- Each seat's seen seqs come from the window. A seat with no order in it starts with an empty dedupe window. That is safe: its client numbers on from its own counter, and a resend is never more than a few seconds old.
- A claim's turns (`claim`) are the ones the claimant lacks, just behind the newest. The window covers them.

**A resume save** (#191) stores the window of turns, the whole `log` and `ctrlLog`, and `logFrom`. The match is rebuilt from the world snapshot, the window and `ctrlLog`, as for a successor without a handoff.

**A desync report** (#165) needs every turn from tick 1 to replay the match. It rebuilds them from the record (`recordTurns`). Entries carry seq 0: the record doesn't keep seqs, and the replay doesn't need them. A player who rejoined from a snapshot has a record from there on, so their report can't be replayed from the start; anyone else's can.

## Keeping the record whole

The record must hold only agreed turns, or replays and rebuilt states go wrong:
- A resync (#165) re-steps from an agreed snapshot: the record is cut back to it and re-filled as the turns run again.
- After a fork (#166), the turns we ran past the new host's first were never agreed. When the new host's snapshot arrives, the record is cut back to the fork and filled up to the snapshot from the new host's buffered turns. If any are missing, the record starts after the snapshot.

## Compatibility

- **Wire:** a snapshot's meta may carry `next`, so `PROTOCOL_VERSION` is 16. Turns, handoff state and claims carry what they did.
- **Saves:** saves from before #316 hold every turn and no `logFrom`. They load: their record starts at `history.first`, and the turns are trimmed to the window on restore. A new save loaded by an older build would rebuild seat states from its window only; old builds can't open saves made by newer ones in general, so this isn't handled.
- **Desync bundles:** the format is unchanged.
