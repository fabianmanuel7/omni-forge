# HT TreeChop receive adapter, Minecraft 1.20.1 Forge

Source: `treechop.js`. Tests: `node --test treechop.test.js`.

- Exact file: `TreeChop-1.20.1-forge-0.19.0-fixed.jar`, mod id `treechop`, version `0.19.0`, SHA-256 `219fbe5bf8d862dc7b524ca5a0151f66bba4d53a01010858e136a9e8c4d55d4f`.
- Actual SimpleChannel: **`minecraft:treechop-channel` v7**. The `minecraft` namespace is from the one-argument ResourceLocation constructor used for the channel, not the namespace of the individual packets. Both Forge version predicates require the literal `7`; absent channel is not accepted.
- The exact JAR passes each packet's ResourceLocation hash to Forge instead of registering by declaration order. Forge takes the low byte. These values were confirmed at runtime and by the Forge `IndexedMessageCodec` output.

| Wire ID | Packet and observed semantics |
|---:|---|
| 26 | **ServerConfirmSettingsPacket**: big-endian i32 length; each setting is the one-byte field ordinal, bool or UTF sneaking enum, and one-byte status. The original client stores every server-supplied effective value, even with the DENY event, then runs the status-specific feedback. The adapter preserves both values and events without GUI effects. |
| 100 | **ServerPermissionsPacket**: big-endian i32 length; each entry is a field/value pair without a status. The server's permitted-value set is a new snapshot; both boolean values may legitimately exist for one setting. The adapter retains it as observed state and never changes permissions or makes authoritative decisions. |
| 143 | **ServerUpdateChopsPacket**: packed BlockPos, then network-order CompoundTag NBT. The adapter retains accepted coordinates, wire original-state ID, number of cuts, and shape ordinal, plus geometry and support parameters. It does not resolve modded block states, rerender or mutate the world. |
| 163 | **ClientRequestSettingsPacket**: client-to-server only, deliberately rejected by this receiver. |

For the setting index mapping, see `SettingsField` and `SneakBehaviorCodec` in the exact JAR. Field indices follow `CHOPPING`, `FELLING`, `SNEAK_BEHAVIOR`, `TREES_MUST_HAVE_LEAVES`, `CHOP_IN_CREATIVE_MODE`. Sneaking is a UTF enum name, not a numeric ordinal. For confirmations, canonical status ordinals are ACCEPT, DENY, SILENT. Unsupported values fail closed instead of applying Java's enum fallback to malformed packets.

The chopped-log schema uses required int `OriginalState`, `Chops`, `Shape` (56 values) and optional int `UnchoppedRadius` (default 8), int `MaxNumChops` (default 7), and double `SupportFactor` (default 7). The exact block loader reads the encoded double via an integer accessor; the adapter records both raw and effective values. Unknown base BlockEntity fields are validated structurally, but not applied. The bounded NBT reader requires an explicit end tag rather than accepting EOF as a complete compound.

## Real Forge probe

The exact JAR was loaded in an isolated Java 17/Forge 47.4.10 server bound to loopback. After standard mod setup the temporary read-only probe constructed one distinct example of each clientbound value and called the channel's existing `IndexedMessageCodec.build`. Its output was captured into the commitment vectors in the JS tests. All three were decoded successfully, including all five settings, a permission snapshot, negative coordinates, and nondefault NBT parameters. The isolated world and server were stopped cleanly.

Reproduce the probe by copying `treechop-audit-probe.java` to `TreeChopDiag.java`, compiling together with Java 17 and the local Forge/Minecraft library classpath, and packaging the classes in a temporary diagnostic JAR. Its `META-INF/mods.toml` declares JavaFML, Forge loader 47+, and `modId="omnitreechopdiag"`. Place only that and the exact TreeChop JAR in an approved fresh loopback server copy. The console emits `OMNI_TREECHOP_ID` and `OMNI_TREECHOP_SAMPLE`; stop the isolated server after capture. The tests embed the synthetic payloads emitted by that exact encoder and do not require the probe.

## Limits

The stock client actively sends a settings sync request from `Client.syncOnJoin`; this receiver has not implemented the client-to-server settings path. It also does not implement TreeChop blocks, local physics, GUI, changing values, rendering, or modpack registries. The module is standalone, does not self-register or advertise protocol support, and has not logged in to Confirmación or been deployed to EC2. Proof covers the three receive packet decoders, not full mod behavior.
