# Curios 5.14.1+1.20.1 client network audit

Pinned JAR: `curios-forge-5.14.1+1.20.1.jar`, SHA-256
`1e817919a35b37cf30524aaec73f0ca5130452f23f168f844854df282eb8e51f`.
`NetworkHandler.register` builds `curios:main` with protocol string `1` and exact
equality on either side. It assigns IDs from 0 in registration order with the
discriminator byte used by the pinned Forge 47.4.10 IndexedMessageCodec. The
registered types are PLAY messages, not login messages. No direction enum
is supplied by the registration helper: direction is established by the original
typed handlers and callers. All client packet handlers access
`NetworkEvent.Context.getSender()` and act on the server player. Server packet
handlers use client state, client data managers or the client packet handler.

| ID | Direction | Message / original body |
| -- | -- | -- |
| 0 | C2S | OpenCurios: carried Forge ItemStack |
| 1 | C2S | OpenVanilla: carried Forge ItemStack |
| 2 | C2S | Scroll: BE i32 window ID and index |
| 3 | C2S | Destroy; empty |
| 4 | C2S | ToggleRender: UTF-8 slot ID and BE i32 index |
| 5 | C2S | Page: BE i32 window ID and boolean next |
| 6 | C2S | ToggleCosmetics: BE i32 window ID |
| 7 | S2C | SyncStack: BE i32 entity ID, UTF-8 slot ID, BE i32 slot index, Forge ItemStack, BE i32 handler enum (0 equipment / 1 cosmetic), nullable named compound NBT |
| 8 | S2C | Scroll: two BE i32s (container ID, scroll index) |
| 9 | S2C | SyncCurios: BE i32 entity ID and row count, UTF-8 slot ID and compound NBT per row |
| 10 | S2C | Break: BE i32 entity ID, UTF-8 slot ID, BE i32 slot index |
| 11 | S2C | GrabbedItem: Forge ItemStack |
| 12 | S2C | SetIcons: BE i32 row count, UTF-8 slot ID and resource-location string per row |
| 13 | S2C | SyncRender: BE i32 entity ID, UTF-8 slot ID, BE i32 slot index, boolean |
| 14 | S2C | SyncModifiers: BE i32 entity ID and row count, UTF-8 slot ID and compound NBT per row |
| 15 | S2C | SyncData: named compound NBT with `SlotData` and `EntityData` lists |
| 16 | S2C | Page: two BE i32s (container ID, page) |
| 17 | S2C | QuickMove: two BE i32s (container ID, move index) |

The passive observer preserves typed fields and copies structurally validated
NBT instead of applying Curios capabilities. Report logs do not contain NBT or
stack details. Entity/menu observations expire when removed or closed and after
a level transition; login-level icon/definition snapshots are discarded when
the session ends. Cache bounds: 512 observations / 2 MiB wire bytes, 1,024 rows
per list, 1 MiB incoming packet, and bounded NBT depth/node counts. This does not
send menu operations, interact with actual inventory, reproduce UI behavior,
execute quick moves, or confirm full-pack login.

`pack-curios-encoder.java` ran all eleven original static writers with the exact
JAR and local Java 17 / pinned Minecraft SRG registry bootstrap. The golden
prefix discriminator comes from bytecode registration order, and the bodies
come from the real writers. No server, socket, client session or world was
started. The embedded Apple numeric ID belongs to that standalone bootstrap,
not the full modpack item registry. `node --test client/addons/pack-curios.test.js`
passes all three tests, including every independent Java vector.
