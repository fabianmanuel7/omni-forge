# SophisticatedCore 1.3.84.2308: passive receive audit

Exact JAR SHA-256:
`b9262af063edc20459262d3e99890f0a3ea68c86eeddebe63c806ce386079a96`.
`sophisticatedcore:channel@1.3.84.2308` registers a split packet first,
followed by 16 messages with explicit Forge PLAY directions. Sequence
below is from the exact JAR's `PacketHandler.init/registerMessages`, not
class file alphabetical order.

| ID | Direction | Layout |
| --- | --- | --- |
| 0 | S→C | VarInt-prefixed byte array; state byte and fragment |
| 1 | C→S | Container client-data NBT; rejected inbound |
| 2 | C→S | Full slot transfer, BE i32; rejected inbound |
| 3 | S→C | u8 window, VarInt state, i16 number of high-count slots, normal carried ItemStack |
| 4 | S→C | u8 window, VarInt state, i16 slot, high-count ItemStack |
| 5 | S→C | Recent crafted results compound NBT |
| 6 | S→C | Player settings tag name (UTF) and compound NBT |
| 7 | S→C | Boolean block vs entity, UUID, disc wire i32, BlockPos or i32 entity |
| 8 | S→C | Stop disc sound by UUID |
| 9 | C→S | Tank click, BE i32; rejected inbound |
| 10 | S→C | i32-counted indexed (i32) and named (UTF) template NBT maps |
| 11 | S→C | Two VarInt int arrays, i32 map, VarInt int array, i32 item-ID map |
| 12 | S→C | i32 map count, ResourceLocation, VarInt int array pairs for icons |
| 13 | S→C | Boolean result; on failure JSON Component and three VarInt int arrays |
| 14 | S→C | Datapack string, template string, compound NBT |
| 15 | C→S | Two transfer/filter Booleans; rejected inbound |
| 16 | S→C | VarInt-counted groups keyed by i32, nested VarInt-counted BlockPos lists; i32 duration |

High-count stacks differ from vanilla: presence bool, VarInt wire item ID,
BE i32 count, then named nullable NBT. The #3 carried stack keeps vanilla's
signed byte count. Wire IDs remain numeric; mod item behavior is not inferred.
NBT is walked under structural depth/count/length limits and returned as
detached original bytes; it is not applied or logged.

The genuine splitter emits a phase byte (first 1, middle 0, last/solo 2), then
virtual stream data. The real maximum part size is 1,048,570 bytes and the
inner discriminator is VarInt (outer is the Forge byte). Only types that
actually implement `ISplittableMessage` in this version (3, 6, 10, 14) can be
reassembled. Out-of-order streams, data above a 4 MiB local assembly budget,
and wrong inner directions are rejected. Neither client-to-server commands
nor inventory changes, sound playback, GUI actions, or actual mod data
application are implemented. `createPackSophisticatedCoreObserver().observe`
gives an event (or null awaiting fragments); `snapshot` holds bounded recent
observations only and can be reset on session/world changes. This module never
advertises the mod or claims it can join the full pack.

## What actually happens on join

Disassembled exact SophisticatedCore and SophisticatedBackpacks JARs and
followed normal event registration and send callsites:

- Core CommonEventHandler registers a PlayerLoggedInEvent handler that calls
  RecentCraftedResultStorage.syncToPlayer for ServerPlayer, sending **#5**
  even with empty scopes. The client replaces its recent-result cache before
  optionally notifying an open block conversion GUI. Stonecutter/Chipped
  result slots can send updated histories later. This packet has no player
  UUID. Each scope/ingredient tracks at most four result IDs; an empty
  snapshot clears all observed history.
- SophisticatedBackpacks CommonEventHandler sends **#6** through the **core**
  channel from PlayerLoggedInEvent, PlayerRespawnEvent, and
  PlayerChangedDimensionEvent. Tag key is `sophisticatedBackpackSettings`.
  Java updates local player persistent NBT for non-null values, and ignores
  null. Neither this nor **#5** sends a response.
- The core OnDatapackSyncEvent registration calls RecipeHelper cache logic;
  it does not send **#14**. The audited **#14** callsite is in
  TemplatePersistanceContainer's export/persistence flow; the client stores
  the setting and optionally refreshes a settings screen. The compact
  observer keeps raw wire keys, not localized display-name normalization.
- HighStackCountSynchronizer sends **#3/#4** with container snapshots and slot
  deltas. SettingsContainerMenu initial sync sends **#10** and sends
  **#11/#12**, also present in StorageContainerMenuBase; **#13** is a slot
  change result. These describe open-menu state, not a mandatory login
  response. Their model is not a simulated GUI or mutable inventory.
- **#7/#8** are nearby-world jukebox signals, not a fixed join sequence;
  **#16** is a world highlight display request. Their payloads can be
  observed without creating sounds or graphics. **#0** is a transport
  wrapper, not a semantic startup packet.

`passiveState()` exposes the actual recent result scope map and independent
metadata about observed player-settings/template snapshots. Raw player
settings are not returned by this summary; template counts reflect the
bounded observer only. Scope state and menu metadata are not persisted or
sent to the server.

## Offline proof

`pack-sophisticatedcore-network-encoder.java` exercised the exact mod writers
for 12 of the 13 registered receive IDs on Java 17, without Minecraft server,
socket, account, or save. The #3 container encoder and #4 **nonempty**
high-count stack need Forge access transformations and patched Item methods,
so their fixtures are audited constructed vectors using exact Java bytecode
and the Forge 47.4.10 FriendlyByteBuf patch. The #4 empty and signed slot is
genuine Java. Both one-fragment and real 1.1 MiB two-fragment outputs were
generated by the exact mod's SplitPacket/PacketSplitter writers. The smaller
hex vectors are in `pack-sophisticatedcore-network-writers.hex`
(SHA-256 `0e63cb32124e1c391d8e508c70afde525003585fc411bf7d749e29f072cfaf88`).

Use `node --test client/addons/pack-sophisticatedcore-network.test.js`.
Set `OMNI_SOPH_CORE_FRAGMENTS` to the Java fixture output directory to exercise
the real two-part test; `OMNI_SOPH_CORE_WRITERS` can point to a newly captured
hex transcript. The full Java classpath needs the exact mod, runtime jars and
both Minecraft SRG and extra-resource server JARs. This is offline proof, not
a full Forge session.
