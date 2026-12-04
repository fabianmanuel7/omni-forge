# Tetra 6.17.0 / mUtil 6.3.0 receive audit

## Scope

This is a standalone receiver for Forge Minecraft 1.20.1, tested against the exact Tetra and mUtil distributions below. It does not register a channel or declare a mod in the client's Forge login. The receiver models data and notifications locally. It does not implement Tetra rendering, inventory operations, mod registries/item metadata, movement, commands, GUIs, or serverbound interactions. It must not be treated as a complete client for this mod or this pack.

- Tetra `tetra-1.20.1-6.17.0.jar`: SHA-256 `261ea9e0a09b314f8db58d02e75a9f543238f2e3dfe950f605e592686f631e6f`.
- mUtil `mutil-1.20.1-6.3.0.jar`: SHA-256 `a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8`.
- Actual Minecraft Forge server fixture: 47.4.10, Java 17, fresh loopback-only stock world. Tetra, mUtil and Curios enabled; no production or full-pack player session.

## Why the update is packet 9, not packet 2

The order inside `TetraMod.setup` alone is not the wire order. `TetraMod` calls `TetraRegistries.init` before installing its own common setup handler. `TetraRegistries.setup` registers seven network messages through the blocks/items' `commonInit` callbacks. The normal runtime packet list was read from mUtil's `PacketHandler` after the local dedicated server started. Forge's `IndexedMessageCodec.build` wrote the first byte of every sampled data packet as `09`. Forge uses an unsigned byte discriminator for a SimpleChannel, not a general VarInt.

| ID | Registered Java name |
|---:|---|
| 0 | ChangeCompartmentPacket |
| 1 | CoreExtractorPistonUpdatePacket |
| 2 | EquipToolbeltItemPacket |
| 3 | StoreToolbeltItemPacket |
| 4 | OpenToolbeltItemPacket |
| 5 | UpdateBoosterPacket |
| 6 | ToggleSuspendPacket |
| 7 | HonePacket |
| 8 | SettlePacket |
| 9 | UpdateDataPacket |
| 10 | SecondaryAbilityPacket |
| 11 | ChargedAbilityPacket |
| 12 | TruesweepPacket |
| 13 | HowlingPacket |
| 14 | ProjectileMotionPacket |
| 15 | AddRevengePacket |
| 16 | RemoveRevengePacket |
| 17 | LungeEchoPacket |
| 18 | MultiblockSchematicScrollPacket |
| 19 | SecondaryInteractionPacket |
| 20 | SpawnParticlesPacket |
| 21 | WorkbenchPacketUpdate |
| 22 | WorkbenchPacketCraft |
| 23 | WorkbenchActionPacket |
| 24 | WorkbenchPacketTweak |

## Implemented receive subset and proof

- **1:** signed i32 x/y/z, signed i64 timestamp; tracks the last end-time for that block position.
- **7/8:** genuine Minecraft 1.20.1 ItemStack wire decoder, plus UTF slot for 8; retains only the most recent read-only toast. Server wire IDs are not assigned vanilla names or presumed to resolve to mod objects.
- **9:** UTF store name, signed i32 entry count, repeated resource location and UTF JSON. Validated, bounded stores replace prior snapshots rather than merging. Does not instantiate Java domain classes. The real JAR codec encoded the 16 loaded Tetra DataStores, 804 resource entries and 424,931 total wire bytes; all 16 decoded successfully.
- **14:** VarInt entity ID and three big-endian floats; records received projectile velocities without simulating motion.
- **15/16:** VarInt entity ID; maintains a bounded local view of received add/remove notifications without recreating gameplay behavior.
- **20 remains unsupported:** particle IDs must resolve against the active synchronized registry and the matched particle type's codec. The receiver rejects this and unknown packets instead of silently swallowing them.
- The genuine JAR/Forge encoder also produced the six committed synthetic event vectors (1, 7, 8, 14, 15, 16) using locally constructed messages and a sandbox world. All matched the decoded state, including ItemStack NBT.
- Verified stock Forge wire bytes for an empty Tetra unlocks snapshot: `0907756e6c6f636b7300000000`.

`node --test tetra-mutil.test.js` runs the committed fixtures. The JAR-generated extended check runs with `OMNI_TETRA_FORGE_SAMPLES=/path/to/stock-local-encoded-samples`. The directory is the output of a read-only local runtime probe: enumerate the initialized PacketHandler list, take each DataManager DataStore's loaded resources, construct its UpdateDataPacket, and call Forge's existing SimpleChannel codec. No mod assets or raw payload dumps are bundled. To reproduce locally, use `./tetra-audit-local.sh FORGE_LIBRARIES MC_JAVA17 JDK_JAVA EXACT_MODS_DIR APPROVED_LOCAL_EULA` from this directory with a free loopback port 25578; the script prints the sample directory. It builds the temporary read-only probe with the provided JDK and starts and stops only its own local world. This proves correct decoding of genuine encoder output, not a modpack socket login.

## Channel and dependency audit

- **`tetra:main` version `1`:** created by TetraMod via mUtil PacketHandler. On both sides its SimpleChannel predicates require the literal version, so an absent client channel is not accepted. Tetra itself requires Forge, Minecraft, and mUtil; Curios is marked optional. mUtil is the shared serializer layer, not a separate implementation of Tetra's protocol. No mUtil-owned channel was found in the audited mUtil mod entry point.
- **`tetrawear:main` version `1`:** separate strict channel constructed by TetraWearMod, not satisfied by decoding Tetra. It invokes Dodge.init before its own data, energy-sync, and missed-swing registration. The selected TetraWear JAR requires both Tetra and mUtil.
- **`tetracelium:main` version `1`:** separate strict channel constructed by TetraceliumMod; its setup registers TwilightBoltPacket and SapParticlePacket. The selected JAR requires Tetra declared with AFTER ordering. Neither of the related channels is supported by this module.
- A local integration must still solve the actual Forge registry/vanilla packet dependencies and other required channels instead of adding these version strings or mod names to a manifest.
