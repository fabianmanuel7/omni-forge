# FTB Teams / FTB Quests exact startup slice

Audited JARs: FTB Teams Forge 2001.3.2
(`b1cb4d82ea9f137a87e12a7aaf3329619294b56f7d70337dfd557a76e10b6e07`),
FTB Quests Forge 2001.4.22
(`9ea9d159a78a2724cfe0457b024680fdb52a2126eff9cfa5280a30578f647a68`),
Architectury Forge 9.2.14.

The actual registration is `SimpleNetworkManager.registerS2C(namespace, name)`
through the inherited namespace. Its `MessageType` preserves the literal ID
and Forge Architectury `NetworkManagerImpl.toPacket()` writes that ID first
as a ResourceLocation. None of these FTB IDs is a
`/sync_channel/<hash>` ID (other Architectury consumers use that separate
class-based registration). No Forge Login Plugin Request is involved.

## Observed startup send paths in exact Java

- FTBTeams registers Architectury PLAYER_JOIN. `TeamManagerImpl.playerLoggedIn`
  calls `syncAllToPlayer` before its team login event. That sends
  **`ftbteams:sync_teams`** with the full flag and then
  **`ftbteams:sync_message_history`** (even for empty history). Newly made
  teams can also be broadcast as partial team syncs; set-online/quit paths
  produce **`ftbteams:update_presence`**.
- FTBQuests listens to FTB Teams' PLAYER_LOGGED_IN (after team state is
  emitted). `ServerQuestFile.playerLoggedIn` sends
  **`ftbquests:sync_quests`** then **`ftbquests:sync_editor_permission`**.
  Editor permission is a Boolean and does not authorize the client to edit.
  The native graphical receiver issues **`ftbquests:request_team_data`**
  only after installing the complete quest graph. This is a request for
  optional progress state, **not a transport acknowledgment**. This module
  never sends that action or simulates quest progress/submission/rewards.

## Implemented passive receivers

`packFtbStartupReceivers()` yields only four completely consumed receive
handlers: Teams sync, team history, presence update, and Quests editor
permission. The deliberate output contains aggregate counts and local team
rank distribution/basic settings, with player names, UUIDs, message contents,
regexes, and extra NBT discarded (server-controlled regexes are never
executed). It does not apply operator or gameplay state. The caller's
Architectury adapter must run its normal `Reader.finish()`.

The team manager is manager UUID, VarInt teams, VarInt known-player records,
self-team UUID, full-sync Boolean. Each team includes UUID, optional owner,
enum type, removal flag, typed property definitions followed by the current
value as UTF, UUID/rank pairs and nullable named NBT. History is VarInt count,
sender UUID, signed VarLong age, and context-neutral JSON text component.
Presence is known-player UUID/name/Boolean/team UUID/NBT. Known property
kinds are Boolean, string, string list, int, double, color, enum and privacy.

## Unimplemented full quest graph

`inspectFtbQuestTypeTables` reads only the two genuine ResourceLocation to
VarInt task/reward registries for diagnostics. It does **not** register or
consume the rest of `sync_quests`. Java `BaseQuestFile.writeNetDataFull`
then transmits root configuration, a two-pass creation index (reward tables,
groups, chapters, quests, serialized type IDs/object IDs, links), then
matching variable subtype payloads and spatial/UI metadata. Plugin task types
and Forge ItemStack options must use their precise codecs, not discard the
body or guess seek offsets. Actual warm pack server already confirmed
**4 chapter groups, 16 chapters, 606 quests, 0 reward tables**; an empty-graph
decoder would not fix this pack. No datapack receiver replaces this join step.

## Evidence

`pack-ftb-startup-encoder.java` booted no server. It called the exact four
release writers in offline Java, using audited literal Architectury framing
and synthetic role/property examples. Offline server libraries lack client
texture classes used to initialize Java TeamRank, so the tested owner-rank
variant uses an explicit bytecode-verified `OWNER=6` vector alongside the
Java-generated no-member vector. All four native Java bodies are otherwise
genuine. Writer fixture SHA-256
`45d86c8babba97c20ca8e6f41a762ffd58c0bbbc702d2330246abf537494b3d0`.

Run `node --test client/addons/pack-ftb-startup.test.js`. The fixture override
is `OMNI_FTB_STARTUP_WRITERS`.
