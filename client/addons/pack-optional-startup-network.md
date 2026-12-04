# Optional Forge startup channels (Confirmación v19)

These exact-pack channels all expose a raw Forge 47.4.10 status flag of
`true`: the server evaluated its channel's version predicate with the
special Forge ABSENT version and accepted absence. For the passive profile,
no receivers should be advertised for these three.

## SuperMartijn642 Config Lib 1.1.8

JAR SHA-256:
`bea425ef7e9cd27a7fc0f4b89e00cbd0a1ee050f071ecaa9f28f7238f400f0a3`.

`supermartijn642configlib:sync_configs@1.1.8` genuinely *can* send from
`PlayerLoggedInEvent`: `ConfigLib.lambda$new$3` → `onPlayerJoinServer`
→ `sendSyncConfigPackets`. That loops only over `SYNCABLE_CONFIGS`. The
same `ConfigLib.canConnectWith(String)` predicate that the exact mod
registers on both sides accepts a version only if `SYNCABLE_CONFIGS.isEmpty()`
or the peer's string is exactly `getModVersion()`. At the local server's
runtime status request, it accepted ABSENT, which is not 1.1.8, so the
send loop is empty. The recursive pack scan (242 archives, 45,681 classes)
also found no config registration API or ModConfig reference outside the
library. No static-only assertion is needed for the actual empty runtime
list. A changed pack with real synced configs is not covered: it should
fail at standard negotiation rather than advertise this channel.

The native optional message is SimpleChannel discriminator 0; a
FriendlyByteBuf UTF identifier, signed i32 entry count, then a length-prefixed
UTF-8 path and length-prefixed value per entry (both i32 lengths, -1 for a
failed/null serialization). Actual value types are provided by each
registered config's reader, not self-describing. No receiver was added for
absent configs or for arbitrary schema/value bytes.

## ModernFix 5.27.77

JAR SHA-256:
`d4be9281c569eb761a5764a27c7733e6cb6a34adaff5392b711edf09bba32636`.

`modernfix:main@1` is registered with `acceptMissingOr("1")`. In the exact
JAR `forge.packet.PacketHandler.register()` is a no-op; there are no packet
discriminators registered to the channel. The generic platform send method
has no actual send callsites. No separate JAR in the recursive pack contains a
reference to the ModernFix platform networking hook.

`modernfix:ingredient_sync@1` is a *different* optional marker channel,
conditionally constructed for the smart ingredient sync option. It is absent
from the actual local pack status inventory. If enabled elsewhere, the
`PlayerListMixin` uses the marker's `isRemotePresent` branch to select
enhanced ingredient encoding, with stock send behavior preserved when absent.
Do not advertise either marker arbitrarily.

## Just Enough Items 15.20.0.112

JAR SHA-256:
`2d3a86f503dbde51afa5142951525c37e227016ce8d9e7dfd10bbdd9233f0204`.

`jei:channel@1.0.0` is an EventNetworkChannel whose version predicates
always return true. `PacketIdClient` has a single ordinal-0 inbound type:
`CHEAT_PERMISSION` with a boolean. Exact Java constructor references show
only the permission request handler and handlers triggered by active item
give, hotbar or delete operations. No Java join/datapack callback constructs
it; no JAR outside JEI references the packet. The passive client sends none
of those operations. No JEI traffic is enabled or handler added.

No additional server boot or network call was made for this audit; evidence
is exact local bytecode and already captured local status from the same pack.
