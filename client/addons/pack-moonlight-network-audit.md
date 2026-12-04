# Moonlight Forge play channel (exact pack)

Audited `moonlight-1.20-2.16.34-forge.jar` SHA-256
`007c05ae799417ca7aa26669c5d97be9dface5b6fc27aca4ca8031cafe4ddd6e`.
`ModMessages` declares seven message registrations. Forge's
`ChannelHandlerImpl` allocates an unsigned-byte discriminator starting at
zero. The channel builder creates the Forge channel before the subsequent
`version(5)` call; captured predicates and exact local status require
`moonlight:channel@0`, not 5.

| ID | Direction | Fields and headless effect |
|---:|---|---|
| 0 | S2C | Numeric entity type, int entity ID, UUID, position (3 doubles), packed rotation (3 signed bytes), velocity (3 signed shorts), and entity-specific tail. Resolve against the exact entity atlas and store immutable typed spawn observation. |
| 1 | S2C | Empty body; require decoded soft-fluid registry and clear the read-only numeric fluid cache on resync. Rendering/particle-color refresh is not performed. |
| 2 | Both | UTF mod ID, UTF filename, and bounded VarInt byte array; parse and retain immutable TOML for exact synced common configs: Moonlight, Supplementaries and Immersive Weathering. No writes or Java config side effects. |
| 3 | S2C | Packed signed BlockPos and direction VarInt; expose UI intent, no GUI. |
| 4 | S2C | Empty body; expose login notice without graphics. Java triggers a local anti-repost notification, not authentication or further handshake. |
| 5 | S2C | BlockPos, direction, numeric block state, extended Boolean. Resolve exact block state and expose passive moved-block observation; no simulation or callbacks. |
| 6 | C2S | Optional player action; not sent by this passive observer. |

A wire-class reference scan of the exact top-level JARs plus 126 nested JARs
found two exact extra-spawn implementations in Supplementaries and no additional
ones: bomb uses the ordinal VarInt normal/blue/spiky; slingshot uses a signed
int owner ID (-1 absent) followed by pitch increment, yaw increment, pitch,
and yaw as 4 floats. Other entity types have no extra bytes here; unknown tails
fail closed. Forge also has an `IAdditionalSpawnData` bridge, separate from
this channel; that Forge message is not handled by this module.

`createMoonlightNetworkObserver({entityName, blockState, softFluids})`
requires all three resolver functions. Supply verified numeric entity and block
lookups and the latest existing typed `moonlight:soft_fluids` decoder result.
Code is not registered by the addon itself. This module doesn't replace
Moonlight's blocks, screens or entity simulation.

Targeted tests passed 4/4. `pack-moonlight-network-golden.java` called the
original exact codecs directly for three common TOMLs, screen, login notice,
and fluid finalize, without a server boot. Set
`OMNI_MOONLIGHT_COMMON_CONFIG_DIR` and `OMNI_MOONLIGHT_NETWORK_JAVA_DIR`
to the pack config directory and producer output, then run
`node --test omni-forge/client/addons/pack-moonlight-network.test.js`.
Spawn and piston vectors are independently bytecode-derived unit tests, not
captured in a full-pack session.
