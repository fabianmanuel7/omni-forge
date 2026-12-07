# PW2 9.3.0: TaCZ traffic during Forge PLAY startup

The exact `tacz-forge-1.20.1-1.2.0-hotfix.jar` has SHA-256
`6b26506e73cfbc8ad56c39d4da09b9463dfa7e23b8b13389b80354e526548f5d`.
The stock catalog lists `tacz:network@1.0.14` as mandatory and contains
42 indexed registrations. It is separate from the already audited
[`tacz:handshake`](pw2-audit-tacz-entity-sync.md).

## Original send sites

| Wire ID | Original direction | Initial PLAY call site |
| --- | --- | --- |
| 22, entity data | PLAY_TO_CLIENT | `SyncedEntityDataEvent.onPlayerJoinWorld`, a server-side `EntityJoinLevelEvent`, but only if the player data holder exists and has entries. Tracking and dirty updates can also send this message. |
| 23, compressed client asset part | PLAY_TO_CLIENT | `CommonAssetsManager.OnDatapackSync` sends the cached parts to the event's player; a reload event without a specific player sends them to the listed players. An absent asset manager sends nothing. |
| 31, clock notice | PLAY_TO_CLIENT | `SyncBaseTimestamp.onPlayerJoinWorld` sends to the player from the server-side `EntityJoinLevelEvent`. |
| 32, clock acknowledgement | PLAY_TO_SERVER | The original ID 31 client handler calls `SimpleChannel.reply`. The original ID 32 server handler takes its own local time. |

The stock ID 31 and 32 writers and readers have **no message body**. The
original handlers use local clocks; no timestamp is serialized. This
audit does not send or dispatch either packet. The passive clock reader
observes an explicitly supplied direction and exact one-byte frame,
not an accepted exchange. ID 22 needs separate state handling, including
its mapping negotiated through `tacz:handshake`; it is not supported
by this observer.

## ID 23 envelope and memory

`ServerMessageSyncGunPack` writes a 16-byte transfer UUID after the
Forge discriminator, followed by nonnegative VarInts for part index,
compressed total, uncompressed total and the length of this GZIP shard.
The stock producer emits exact 262,144-byte parts except the last; the
two declared totals must both be positive and ≤67,108,864 bytes.
Stock `GunPackSync.Part` checks index and part size against those
totals. The original receiver checks transfer identity, consistent
totals and ordered parts. On completion it inflates to exactly the
declared size. The result is a bounded enum-keyed map of
resource identifiers to strings, installed by the original game's
client cache reload path.

The JavaScript code only observes the outer envelope. It retains one
header between packets, without retaining part bytes or allocating
memory based on the claimed totals. It resets on malformed input,
completion, a new index-zero transfer or an explicit lifecycle clear.
It does **not** inflate or validate asset contents, load resources,
change game state, send ID 32, register handlers or admit this channel.
`allPartsObserved` means complete ordered envelope census, not a
validated GZIP stream or usable asset cache.

## Verify without a joined client

Stock bytecode evidence uses `javap -p -c` on
`CommonAssetsManager`, `SyncBaseTimestamp`, `SyncedEntityDataEvent`,
`ServerMessageSyncGunPack`, `GunPackSync` and its nested `Part` and
`Receiver`, and both `*MessageSyncBaseTimestamp` classes.

The optional [Java capture](../tools/fixtures/pw2-post-login/Pw2TaCzStartupProbe.java)
runs the original registered writers and detached readers for both
clock shapes, one empty map and a two-part transfer of inert generated
bytes. The original detached transfer receiver verifies those two
examples without a game network callback. The optional stock census
reads only the already loaded original transfer's count, indices and
declared totals, never any installed asset data, UUID output or real
client. `absent` and `empty` are distinct from `loaded`. The reported
largest expected shard is derived from totals and stock part size,
not a gameplay or RSS measurement. In two earlier isolated boots of this
stock pack, the original TaCZ reload logger independently recorded
206,665 uncompressed bytes, 27,493 compressed bytes and one part. Those
are server-side preparation counts, not verified on-wire delivery.
The latest disposable native metadata census independently matched those
totals. It confirmed that the real cached transfer is one 27,493-byte
part; the two-part detached fixture is an edge case, not stock gameplay.
The synthetic JS benchmark can be rerun with
`node --expose-gc tools/bench-pw2-tacz-observer.js`; it uses reusable
buffers and measures only the observer, not an actual client or EC2.

```sh
OMNI_PW2_TACZ_STARTUP_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-tacz-startup.test.js
```

No actual traffic trace, authenticated join, spawn or runtime profile
compatibility is claimed.
