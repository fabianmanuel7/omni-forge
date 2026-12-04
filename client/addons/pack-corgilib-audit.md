# CorgiLib 4.0.3.5 channel audit

Target: CorgiLib Forge 4.0.3.5, Minecraft 1.20.1, Forge 47.4.10 and the authorized exact Forged Through Time 0.5.1 archive. JAR SHA-256: `6879c214e0793278e14105b70d085ba218551c39daa78c846273030278bef350`.

The mod registers one version-1 play SimpleChannel, `corgilib:network`. It enumerates the actual `Packet.PACKETS` HashMap. Its iteration order from the original Java class on Java 17 is `corgilib:update_structure` then `corgilib:is_entity_inside_structure`, so only discriminator **1** is clientbound. A bytecode constant-pool scan found no direct references to CorgiLib network Packet classes in the other top-level exact-pack JARs.

- **1 (S2C)**: `EntityIsInsideStructureTrackerUpdatePacket`. Forge writes a single discriminator byte, then a nonnegative entity-ID VarInt, then Minecraft FriendlyByteBuf's length-prefixed UTF-8 JSON from the two required booleans `insideStructure` and `insideStructurePiece`. No reply. In the Java client it updates an entity's local structure tracker when that entity is available. The headless adapter exposes the received values in `corgilib_structure_tracker_update` and only retains the last event plus a count. It does not simulate entity placement or structures.
- **0 (C2S)**: `UpdateStructureBoxPacketC2S` is gameplay editing, not part of this headless adapter. It is refused if offered to the decoder, and the adapter never writes packets.
- **No login messages** on this channel.

The original 4.0.3.5 writer reads the same source member for both JSON fields. Consequently Java emits duplicated flags even when the sender's in-memory flags differ. The receiver independently decodes the two received flags; it does not guess the pre-encoding values. Unknown discriminators/fields, duplicate keys, non-boolean values, trailing payload, and oversized or truncated input fail closed.

## Verification

Run `bash client/addons/pack-corgilib-fixture.sh /path/to/forge/libraries /path/to/Corgilib-Forge-1.20.1-4.0.3.5.jar /path/to/java17/bin/java`. The isolated probe registers the original handler table in the original Forge IndexedMessageCodec, invokes the original writer and reader, and verifies three re-encodable goldens. It does not start a game server or connect a player. Run `node --test client/addons/pack-corgilib.test.js` for the compact goldens and negative cases.
