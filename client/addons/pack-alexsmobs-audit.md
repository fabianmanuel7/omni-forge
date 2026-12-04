# Alex's Mobs 1.22.9: receive-only channel

Exact package: `alexsmobs-1.22.9.jar` SHA-256 `16bc5bcc19db9029c24f951346ec71098e6f5b0afef96e61894a2e9407aad37c`; `citadel-2.6.3-1.20.1.jar` SHA-256 `56c7ab87348a5292583aac787b6cf11b5193e77f02af1d17ea75a96f8640b3ce`. Channel `alexsmobs:main_channel`, version `1`.

The exact common setup registers 19 message types with sequential discriminators. Decompiled original sender call sites identify the S2C message set:

| IDs | Observed meaning |
| --- | --- |
| 0, 1, 3, 4 | Entity rider/mount and dismount presentation changes |
| 2, 12, 15 | Multipart hurt, tarantula hawk sting, and visual flag observations |
| 5, 11, 16 | Mungus chunk biome, entity position, and pupfish locator chunk |
| 6, 7, 8, 17 | Kangaroo slot/eat presentation, capsid stack, and three transmutation display stacks |

The other five IDs are not authorized incoming flows for this headless receiver and are rejected. It never transmits requests. Slot encodings use the Minecraft 1.20.1 FriendlyByteBuf ItemStack format, including through Citadel's helper. Exact scene behavior is not simulated: the adapter retains bounded observations, does not change game entities, inventories or the world, and emits bounded summaries without item NBT in logs. It does not supply the separate Citadel channel, registries, active gameplay, or a full-pack login.

`pack-alexsmobs-encoder.java` invokes each original S2C message writer locally using the pinned Java classes and 1.20.1 SRG Minecraft codec; the discriminator byte is supplied from the audited registration order. The resulting 14 golden records cover sparse IDs, vanilla item stacks, negative coordinates, and signed packed BlockPos. The fixture writes bytes only to stdout; it starts neither a server nor a player.

Run `node --test client/addons/pack-alexsmobs.test.js` from `omni-forge` for the golden replays, state bounds and lifecycle cleanup, malformed packets, and incorrect direction rejection. This is wire/layout proof, not a runtime gameplay or login proof.
