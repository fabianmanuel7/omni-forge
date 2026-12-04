# Tetra 6.17.0 residual receive audit

See `tetra-mutil-audit.md` for exact Tetra/mUtil JAR hashes, runtime Forge
registration order and the preceding receive subset. Channel is `tetra:main@1`.

- **5 / UpdateBoosterPacket:** The only gameplay writer found in the pack's
  direct class-file references is Tetra's `JumpHandlerBooster`, which sends
  through `PacketHandler.sendToServer`. Its wire uses two Booleans (active and
  charged). mUtil just selects player based on reception side and does **not**
  enforce a direction on individual registration; the expected client therefore
  rejects an inbound #5, without touching game state or implementing a sender.
- **20 / SpawnParticlesPacket:** Actual server writers include
  `Particles.addSputteringPower` and `ArcaneFireBlock.spawnDelayed`, both via
  `sendToAllPlayersNear`. The carrier uses a VarInt particle wire ID, three
  BE f64 position fields, three BE f32 arguments, one Boolean, signed BE i32
  count, then the particle type's own codecs. The Tetra wrapper headers are
  not the same as standard play world-particle headers. In particular, the
  first f32 argument in the sputtering-power sender is an entity ID encoded
  through a float, not necessarily a physical velocity. Argument values are
  preserved and never used to simulate/render particles.

`decodePackTetraPlay(packet, {particles})` accepts an already validated
`createPackParticles` reader. It delegates all other inbound IDs to the old
audited decoder. `createPackTetraNetwork(verifiedActiveSnapshot)` requires the
complete audited particle inventory and retains only the most recent valid
particle event (reset it on world changes). For release wiring the caller must
compare the server's exact active IDs against the expected map or obtain the
authoritative synchronized registry; do not pass a static map as proof of the
active ID mapping. This module does not install/advertise a capability or
change authentication/direction behavior.

## Offline evidence
`pack-tetra-network-encoder.java` calls the exact Tetra release's Java writers
for #20 and #5, using local in-process Minecraft bootstrap (no world, sockets,
or server). Both #20 branches use a genuine Minecraft dust option whose wire
ID 14 matches the real pack export. The two real Tetra particles used by those
server senders and the typed sweeping-strike vector are composite fixtures:
actual Java #20 envelope combined with independently exported exact Forge
particle IDs and options. They are not captures of a modpack login.
Generated writer transcript `pack-tetra-network-writers.hex` SHA-256:
`981b433bbc9b5f8d492305a6c5c58cbe369c21e826dc40fd3b21b3e8eed477d7`.

Run `node --test client/addons/pack-tetra-network.test.js`. Provide
`OMNI_TETRA_PARTICLE_REGISTRY` pointing to the genuine Forge registry export TSV
to exercise the full-inventory receiver. The Java compiler/run classpath needs
the exact Tetra and mUtil JARs, Forge 47.4.10 Java dependencies (including
both Minecraft SRG and extra-resource server JARs), and runtime Java 17.
