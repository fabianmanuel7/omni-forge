# Partial Create 6.0.8 post-join observer

This is a standalone exact-pack decoder, not a Forge profile, channel declaration, login workaround, or a complete implementation of `create:main@3`. It does not write to the connection.

- **67:** empty speed sample. Counts samples without replying or treating them as keepalives.
- **84:** BE i32 runtime entity ID and Java compound network NBT. Upstream clears old entity persistent data and merges the new root, so the packet describes a replacement snapshot, not a diff. The headless observer keeps only the last immutable typed snapshot, with bounded NBT sizes/depth and Java modified UTF. Report callbacks expose only the entity ID, not arbitrary persistent NBT.
- **86:** add/remove signal groups by UUID, including the empty add snapshot sent by a fresh world. Colors use exact enum ordinals; Java's default yellow is used for an add UUID without a corresponding color. An empty add is not a global reset. The per-connection map is bounded and returned as a copy.
- **95:** exact signed-i32 graph roll call. The observer retains the received pairs and sends nothing. A detached `planGraphRepairs` computes candidate missing/mismatching graph IDs and stale local graph IDs only when an independent caller supplies a complete verified local graph-to-node-ID map. Without that input it returns `null`; this module has no graph replica, packet writer or outbox.
- **85/87** and all other messages are explicitly unsupported. Discriminator 44 is serverbound; inbound use is rejected. No channel support should be advertised from this limited slice.

Reproduce: `bash client/addons/create-network-idle-fixture.sh /path/to/forge/libraries /path/to/create-1.20.1-6.0.8.jar /path/to/java17/bin/java`. This invokes the original Create writer for 67/86/95. For 84, it uses the original Java FriendlyByteBuf primitives from the inspected writer and validates with the original Create reader, avoiding a live entity/server. The six compact goldens are covered by `node --test client/addons/create-network-idle.test.js`. No full-pack boot is needed.
