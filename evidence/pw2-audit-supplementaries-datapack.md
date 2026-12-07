# PW2 9.3.0: Supplementaries globe data sync

The exact `supplementaries-1.20-3.1.45-forge.jar` has SHA-256
`120608f1a43a63701ba24f42f3d3fe2baa9e846b22d2483a5c5b3614c4e3bdca`.
The stock catalog records required `supplementaries:channel@0` (34 indexed
registrations) and `ClientBoundSyncGlobeDataPacket`, PLAY_TO_CLIENT ID 1.
This is separate from the player-name cache notification at ID 2.

The original Forge `OnDatapackSyncEvent` invokes
`ServerEvents.onDataSyncToPlayer` for the joining player or each listed
player after a reload. It calls `GlobeData.sendDataToClient`, which sends
the packet only when the original globe data is available. The audit
follows that call site; it does not report a real join or observed
delivery. The same event also calls songs, captured-mob, hourglass and
map-light routines; this audit does not implement those formats.

The stock writer sends a 1,034-byte frame: one Forge discriminator, an
empty-name NBT compound, one signed NBT long `seed`, and the 32 NBT byte
arrays `colors_0` through `colors_31` (16 bytes each). Compound order
is not stable API. The strict shape observer accepts arbitrary field
order and rejects unknown, missing, duplicate and wrongly sized fields.
It skips the seed and pixels, reporting only constant dimensions.
The native receiver updates client-only texture state and does not
reply; the observer does not invoke that handler, generate/keep a
texture, access a world, or install the channel.

The detached probe constructs two artificial compounds without reading
a world seed or saved data. It checks the stock Forge registry binding,
original encoder and decoder, full frame consumption, recovered synthetic
fields, and byte-for-byte native re-encoding. Java 17 compilation needs
only the normal local Forge/server library classpath. Output files are
`supplementaries-globe-first.bin` and `supplementaries-globe-second.bin`.

After an isolated capture with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_SUPPLEMENTARIES_DATAPACK_NATIVE=1`:

```sh
OMNI_PW2_SUPPLEMENTARIES_DATAPACK_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-supplementaries-datapack.test.js
```

The mock vectors and Java compilation are not authenticated login,
spawn, actual packet timing or memory measurements.
