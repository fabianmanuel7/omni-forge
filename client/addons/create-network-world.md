# Create 6.0.8 world and local prompt packets

Scoped to exact Create Forge 1.20.1 6.0.8 (JAR SHA-256
`6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`)
and the registration audit in `create-network-audit.md`. The headless
observer decodes messages and keeps bounded recent state. It does not
advertise the channel, act on placement/controls, modify the Minecraft
world, play sounds, apply damage rules, or send packets.

| ID | Exact fields and scope |
| --- | --- |
| 88 | Packed BlockPos. Native client calls local block-entity removal/removal-state logic on a `SyncedBlockEntity`; observer keeps an event only. |
| 89 | Train UUID, UTF name (256 Java chars), ResourceLocation icon, signed VarInt map color. Native edit results are broadcast to clients, and apply only to a known train; blank name does not overwrite it. |
| 90 | No body. Native stop-control releases previously pressed keys via a packet **only** when there is an active entity and held input. This observer does not control trains or send input. |
| 91 | Train UUID, Boolean optional f64 throttle, f64 speed, i32 fuel ticks; driver's HUD. |
| 92 | Train UUID, Boolean horn start/stop; no renderer/audio implemented. |
| 93 | JSON text component and Boolean shadow; native HUD marks 30 display ticks, observer does not render. |
| 94 | Signed BE i32 entity ID only. Native relocation handler sets 10 non-damage ticks on a tracked oriented contraption; no world coordinates or movement command in this packet. |
| 96 | Packed BlockPos mechanical-arm configuration prompt. |
| 97 | Packed BlockPos weighted-ejector configuration prompt. |
| 98 | Packed BlockPos package-port configuration prompt. |
| 99 | Signed BE i32 entity ID and row count; each row i32 Y coordinate, short-name UTF, long-name UTF. The world sender `ElevatorContraption.tickStorage` broadcasts when the tracked column's name-list version changes. The list replaces prior observations per entity, including empty. |

IDs 96/97 map to the registered classes, not to the transposed enum labels.
The three Java placement callbacks send a real placement configuration only
if player-created local selection exists and their context checks pass. The
passive observer has no selection, placement operation, or response. ID 95
rail verification belongs to the rail observer, not this module. Clear the
observation cache when the world/session changes instead of reusing runtime IDs.

`create-network-world-encoder.java` ran Java 17 with the exact Create JAR,
its embedded Ponder, and Forge 47.4.10 server libraries. It used the
release's actual writers for all eleven packet IDs; the synthetic fixtures
with private world-backed fields were supplied through public packet readers
before calling the corresponding writers. No world, socket, player, or
server launch. Fourteen writer outputs are in `create-network-world-writers.hex`
(SHA-256 `534317f1b095c6163e24605c119dc49daa3b062501a292c13bd97e251d0a0620`).

Run `node --test client/addons/create-network-world.test.js`.
`OMNI_CREATE_WORLD_WRITERS` may point at freshly generated writer output.
