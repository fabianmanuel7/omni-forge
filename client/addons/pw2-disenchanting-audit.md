# Prehistoric World 2 9.3.0: Disenchanting Table ID 1

Stock JAR: `disenchanting_table-merged-1.20.1-5.0.2.jar`, SHA-256
`1dc5356170f50e4f255b6b993b92f0364f98c12079a83590b7488a44e232320a`.
The registered Forge 47.4.20 channel is
`disenchanting_table:disenchanting_table@1`. ID 1
(`ForgeConfigSyncS2CPacket`) and ID 2 (`ForgeItemSyncS2CPacket`) are
registered with no explicit direction. ID 1's original sender uses
PLAY_TO_CLIENT through `PacketDistributor.PLAYER`.

`DisenchantingTableForge` registers an EntityJoinLevelEvent callback.
`ForgeConfigSyncS2CPacket.createAndSend` returns for non-server players;
otherwise it reads the current `ServerConfig` fields and sends them.
This is static call-site evidence, not observed player traffic. The
registered reader expects four booleans in this order: automatic
disenchanting, resets repair cost, requires experience, uses points.
The signed 32-bit experience cost follows. Each original writer
specimen is exactly 9 bytes including ID. The original Forge handler
queues work; on the client, its config handler queues a second callback
that writes those five global fields. Neither sends an acknowledgement.

`Pw2DisenchantingProbe.capture(Path)` uses the same loaded stock
channel, registered writer, registered reader and rewrite. It compares
four detached specimens and a fifth derived from the same five static
settings read by the original sender. It does not dispatch a packet,
invoke the live handler, create a player or change a config value.
Retain raw capture artifacts only in the disposable lab; do not publish
the original settings. Capture with stock channel inventory of the same
boot. The Java helper requires no extra JAR classpath. Outputs:
`disenchanting-native-manifest.tsv` and `disenchanting-config-*.bin`.

```sh
OMNI_PW2_DISENCHANT_NATIVE_DIR=/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-disenchanting.test.js
```

JavaScript retains an in-memory mask and one scalar per active session;
it does not retain input bytes, apply settings to a game or write a
file. Disconnect clears both values. It accepts only canonical boolean
bytes written by the original codec (0 or 1), all signed costs, and
exact framing. ID 2 remains unsupported and admission is unchanged.

## Original ID 2: verified scope and admission boundary

Disassembly of the same stock Forge classes (not the Fabric or common copies)
shows that `DisenchantingTableBlockEntity.setChanged` copies the original
three-slot container with `SimpleInventoryBlockEntity.copyFromInv` and invokes
`ForgePlatformHelper.sendItemSyncToClient` for every ServerPlayer in its
server **level**, not just players tracking this chunk. The helper calls
`ForgeItemSyncS2CPacket.createAndSend` → `ForgeNetwork.sendToPlayer`
(PLAY_TO_CLIENT). The wire is one discriminator byte (2), a **signed,
big-endian 32-bit** slot count, three original FriendlyByteBuf item stacks,
and **then** a packed BlockPos. ID 2 has no login binding and no reply.
Disenchanting Table's client handler reads the **current** ClientLevel and
returns if it is null or that position does not actually hold a
DisenchantingTableBlockEntity. Otherwise `setInventory` replaces slots
in order. A registry ID by itself does not prove a table exists there.

`decodePw2DisenchantingItems` is detached. It checks all three slots and the
full frame, preserves bounded share-tag bytes, resolves present item IDs in
both directions and decodes signed X/Y/Z. It never touches a live world or
retains a chunk. The older pack block entity observer records packet
observations; by its own contract it cannot establish continued table
existence after a block-state change. Do not use absence from that observer
as a proof to ignore packets. A live adapter still needs server-confirmed
session-local world readiness, chunk load/unload and replacement, block
and section changes, and the item-specific Forge share-tag behavior before
advertising the channel.

Optional capture: add `OMNI_PW2_DISENCHANT_ITEMS=1` with
`OMNI_PW2_DISENCHANT_NATIVE=1`, `OMNI_PW2_CHANNEL_INVENTORY=1` and
`OMNI_PW2_CAPTURE_REQUIREMENTS=1`. For the independent item table also
enable the native item/potion capture with its harness prerequisites.
The probe creates a stock, **level-less** three-slot table with the real
registered block and block entity type, copies its inventory via the real
server-side copy method, runs the registered writer and reader, and calls
the real `setInventory` on a separate level-less target. It checks three
distinct samples (empty, named pickaxe plus mod item, cleared slots plus
book), including vanilla/mod identity, count, tag, signed position and
byte-identical rewrites. It does not place a block, dispatch a packet,
change stock settings, or prove an in-world join. Validate its output with
`OMNI_PW2_DISENCHANT_ITEMS_DIR=<same-boot frames> node --test client/addons/pw2-disenchanting-items.test.js`.

The combined stock capture on 2026-12-08 passed the Java checks and all eight
focused JS tests (no skips) with the 17,064-item native table from that boot.
ID 2 samples were 16, 79 and 20 bytes respectively. The named iron pickaxe
was ID 794, the andesite alloy 14646, the book 885; these are evidence for
this boot, not runtime constants. No headless in-world table, actual
delivery to a player, or channel admission was exercised.
