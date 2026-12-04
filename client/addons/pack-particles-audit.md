# Forged Through Time 0.5.1: particles

Scope: Minecraft **1.20.1**, Forge **47.4.10**, exact authorized Forged Through Time Multiplayer 0.5.1 server copy. This is a standalone headless wire decoder for particle option data and ClientboundLevelParticlesPacket, not a graphics engine, handshake declaration, entity metadata reader, or live client integration.

## Local evidence

The Java probe inventories the active Forge particle snapshot and reads every registered ParticleType from Forge at runtime. It verifies that a stock Java ClientboundLevelParticlesPacket emits the same ID as that snapshot and can decode and re-encode its writer's bytes unchanged. The 217 registrants split into 181 direct SimpleParticleType and 36 special classes, with 11 of the latter proven to emit empty options (five Fossil subclasses, five Create BasicParticleData derivatives, one SophisticatedCore jukebox option). Audited packet bodies: 192 empty, 25 nonempty, plus a second vibration source branch and an empty Forge fluid alternative. The stock Java producer and Node decoder both consumed all **219** complete world-particle goldens. The two class names can be shared across many variants; the reader therefore dispatches on verified resource names, not class-name prefixes or static indices.

| Family | Wire option data |
| --- | --- |
| Vanilla block/block marker/falling dust; YUNG's ancient dust | VarInt block state |
| Vanilla dust and transition | RGB f32, scale f32, then optional second RGB defined by type |
| Vanilla sculk charge / shriek / item | f32 angle / VarInt delay / Forge slot |
| Vanilla vibration | source resource; packed block position, or entity VarInt ID plus f32 eye height; VarInt ticks |
| Tetra sweeping strike / plain | VarInt duration, bool reversed, f32 pitch and yaw / RGB, gravity and friction as f32 |
| Railways smoke / puffs / chimney pushes | bool stationary or lead-only, RGB f32 |
| Create rotation indicator | i32 color, three f32 speed and radii, i32 lifespan, BE char axis |
| Create air flow / air / steam jet / cube | three i32 positions / two f32 drag and speed / f32 speed / RGB and scale f32, i32 average age, bool hot |
| Create fluid particle / basin fluid / fluid drip | bool present; Forge resource registry key, VarInt fluid ID, VarInt positive amount, optional compound NBT |

Forge's registry snapshot is the mapping input; the decoder remaps via the snapshot, rejects unknown and duplicated IDs/history, and by default requires the full audited identifier set. It performs no changes to the network handshake and no writes or acknowledgments. The vanilla parser's default-empty particle branch would guess incorrectly for the 16 nonempty modded types; the old vanilla parser also places an extra entity vibration field and mis-types eye height. Route raw uncompressed world packet bytes to the audited decoder, excluding the packet discriminator. Do not count a guessed parse followed by a registry-name lookup as verified packet support.

Exact special classes were verified against local released JARs:

- Create 6.0.8: `6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`
- Steam 'n' Rails 1.7.3: `0e98b72472ff78464f6e69025bb47f942e7f66a976382fbb87ceff765a8b00cf`
- YUNG's Cave Biomes 2.0.5: `b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42`
- Fossils and Archeology Revival 9.3.4.0: `e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03`
- Sophisticated Core 1.3.84.2308: `b9262af063edc20459262d3e99890f0a3ea68c86eeddebe63c806ce386079a96`
- Tetra 6.17.0: `261ea9e0a09b314f8db58d02e75a9f543238f2e3dfe950f605e592686f631e6f`

## Reproduce without a player connection

1. Use your authorized local modpack prepared with Forge 47.4.10, already accepted EULA, and loopback `server-ip=127.0.0.1`; do not use a live server.
2. Run `bash client/addons/pack-particles-fixture.sh /path/to/prepared-local-test /absolute/path/to/java17/bin/java`. The tool launches one new disposable server and prints the output directory. The synthetic particle values are intentionally distinct and include a tagged fluid; game assets and raw production traffic are neither used nor included.
3. Run `OMNI_PARTICLES_FIXTURE=/printed/output/directory node --test client/addons/pack-particles.test.js`. Without that variable, the same suite runs the compact checked-in Java-golden examples and negative tests, skipping only the external fixture.
