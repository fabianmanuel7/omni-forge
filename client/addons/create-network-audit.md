# Create 6.0.8: `create:main@3` direction and passive-client audit

Scope: the exact Minecraft 1.20.1 / Forge 47.4.10 pack JAR `create-1.20.1-6.0.8.jar`, SHA-256 `6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`. This is bytecode evidence, not a codec, packet replay, channel declaration, or a test of joining the server.

## Framing and direction

`AllPackets.registerPackets()` creates Forge SimpleChannel `create:main`; both version predicates require the exact string `3`. The 113 enum entries are registered in enum order using `PacketType.index++` starting at zero. Forge 47.4.10 `IndexedMessageCodec` prefixes one unsigned discriminator byte, not a VarInt. IDs **0–65** are exclusively PLAY_TO_SERVER, **66–112** exclusively PLAY_TO_CLIENT. There are no login-phase packet registrations in this channel. The Catnip simple actions added in the enum's static initializer are not additional Create-main registrations.

C2S IDs 0–65 cover tool/menu actions, contraption controls, schematics, rail/train interactions, logistics, and on-demand requests. They are outside passive capability, except **44**, the native rail-graph consistency repair described below. In particular 44 is different from optional GUI queries 46 (elevator), 52 (logistics stock), and 58 (train map), or 50 (contraption collider lock request). Do not generate interactions, gameplay edits, GUI-dependent requests, artificial movement or synthetic server activity. Reject C2S IDs on an inbound frame; reject unknown/truncated S2C frames rather than acknowledging them or advertising a partial decoder.

## Verified post-join producers and priority

| ID | Where/when it is sent | Relevant wire/state evidence |
| --- | --- | --- |
| 67 | `CommonEvents` server tick invokes `ServerSpeedProvider.serverTick()`, broadcasting after its configured interval. | Payload is just byte `43` hex (empty body). Local client rendering-speed timing observation only; **no reply**. |
| 84 | `CommonEvents.playerLoggedIn` calls `ToolboxHandler.playerLogin`, which sends only when the player's `CreateToolboxData` exists and is not empty. Other persistent-data senders can also target tracked entities. | BE signed i32 entity ID, then Java 1.20.1 compound network NBT. Store a bounded observational snapshot with entity lifecycle context; not a generic Forge login packet. |
| 85 | `GlobalRailwayManager.playerLogin` sends a full graph for each existing graph; the same family emits updates after join and after verified repair requests. | UUID, BE i32 graph net ID, delete and full-wipe booleans. Deletion ends the body. Normal branch begins with a dimension palette and holds VarInt-counted node removals/additions, edges, edge points, edge data, and split subgraphs. This includes subtype dispatch for edge points and optional Bézier edge state. Full graph can span multiple frames; respect first-frame wipe vs subsequent batches. |
| 86 | That login code **always calls** `TrackGraphSync.sendEdgeGroups()`, including an empty world, and later emits additions/removals. | Add bool, VarInt UUID count plus UUIDs, VarInt color count plus VarInt ordinals (yellow, green, blue, orange, lavender, red, cyan, brown, white). Empty add snapshot is bytecode-derived `56 01 00 00`. Add/remove are distinct, not a generic snapshot replacement. |
| 87 | That login code sends one train packet per existing train; train creation, disassembly, and tick paths also emit it. | Add bool, train UUID; add branch adds optional owner UUID, carriage/bogey records with registry resource and compound NBT, spacing arrays, double-ended bool, chat-component JSON name, icon resource and map color VarInt. Removal has no extra body. |
| 95 | `TrackGraphSync.serverTick` schedules a roll call after actually broadcasting queued graph mutations, not a periodic keepalive. | VarInt number of ints (paired), then BE i32 `(graphNetId, checksum)` pairs. `TrackGraph.getChecksum()` is the Java signed i32 sum of node network IDs, not a CRC. Java removes stale local graph entries and makes genuine C2S opcode **44** + one BE i32 requested graph net ID for a missing or checksum-mismatched graph. Matched graphs do **not** elicit a reply. The server then sends the relevant graph via 85. Implement against retained graph state, with bounded checked snapshots and pending repairs, never an unconditional response. |

Methods above were inspected in both packet constructors/writers and their actual producer call sites. No empty-region claim: ambient entity/contraption/machinery events can reach an idle observer without the observer initiating an action. For example, 69–78 travel with tracked contraptions/minecarts, 76 is a nearby fluid splash (`BlockPos` + Forge optional FluidStack), 80–81 follow other machinery, 99 comes from a running elevator as well as GUI requests, 111 comes from server conveyor syncing, and 112 from shop updates. Active-world acceptance must exercise representative events; one flat fresh-world connection cannot establish coverage of those messages.

## Full clientbound inventory

“Presentation” indicates a faithful headless event may eventually be sufficient after decoding; it does not mean ignoring the body now. “Prompt” indicates context dependent and explicitly no automatic action in this scope.

| ID | Exact packet class (base package omitted) | Family |
| --- | --- | --- |
| 66 | `SymmetryEffectPacket` | Presentation, symmetry |
| 67 | `ServerSpeedProvider$Packet` | Periodic observation |
| 68 | `ZapperBeamPacket` | Presentation, beam |
| 69 | `ContraptionStallPacket` | Tracked contraption |
| 70 | `ContraptionDisassemblyPacket` | Tracked contraption |
| 71 | `ContraptionBlockChangedPacket` | Tracked contraption block/NBT |
| 72 | `GlueEffectPacket` | Presentation, glue |
| 73 | `ContraptionSeatMappingPacket` | Tracked seat state |
| 74 | `LimbSwingUpdatePacket` | Tracked animation |
| 75 | `MinecartControllerUpdatePacket` | Minecart capability/NBT |
| 76 | `FluidSplashPacket` | Presentation, nearby fluid |
| 77 | `MountedStorageSyncPacket` | Mounted storage state |
| 78 | `GantryContraptionUpdatePacket` | Tracked gantry state |
| 79 | `HighlightPacket` | Presentation, command highlight |
| 80 | `TunnelFlapPacket` | Presentation, tunnel flap |
| 81 | `FunnelFlapPacket` | Presentation, funnel flap |
| 82 | `PotatoCannonPacket` | Presentation, gadget/item |
| 83 | `SoulPulseEffectPacket` | Presentation, bell |
| 84 | `ISyncPersistentData$PersistentDataPacket` | Persistent entity data |
| 85 | `TrackGraphSyncPacket` | Rail graph snapshot/deltas |
| 86 | `SignalEdgeGroupPacket` | Rail signal groups |
| 87 | `TrainPacket` | Train snapshot/add/remove |
| 88 | `RemoveBlockEntityPacket` | Local block-entity removal |
| 89 | `TrainEditPacket$TrainEditReturnPacket` | Train edit result/state |
| 90 | `ControlsStopControllingPacket` | Driver control abort |
| 91 | `TrainHUDUpdatePacket` | Driver HUD |
| 92 | `HonkPacket` | Presentation, train horn |
| 93 | `TrainPromptPacket` | Driver prompt |
| 94 | `ContraptionRelocationPacket` | Train/contraption relocation |
| 95 | `TrackGraphRollCallPacket` | Rail graph integrity/repair |
| 96 | `ArmPlacementPacket$ClientBoundRequest` | Arm placement prompt |
| 97 | `EjectorPlacementPacket$ClientBoundRequest` | Ejector placement prompt |
| 98 | `PackagePortPlacementPacket$ClientBoundRequest` | Package-port placement prompt |
| 99 | `ElevatorFloorListPacket` | Elevator floor snapshot |
| 100 | `ContraptionDisableActorPacket` | Tracked contraption actor state |
| 101 | `ContraptionColliderLockPacket` | Triggered contraption collider state |
| 102 | `AttachedComputerPacket` | ComputerCraft attachment state |
| 103 | `ServerDebugInfoPacket` | Debug command output |
| 104 | `PackageDestroyPacket` | Package entity effect |
| 105 | `LogisticalStockResponsePacket` | Requested stock response |
| 106 | `FactoryPanelEffectPacket` | Presentation, factory panel |
| 107 | `WiFiEffectPacket` | Presentation, Wi-Fi link |
| 108 | `RedstoneRequesterEffectPacket` | Presentation, redstone request |
| 109 | `KnockbackPacket` | Motion/knockback correction |
| 110 | `TrainMapSyncPacket` | Requested train map state |
| 111 | `ClientboundChainConveyorRidingPacket` | Conveyor rider state |
| 112 | `ShopUpdatePacket` | Shop state |

The arm/ejector row ordering is intentional: enum labels `S_PLACE_EJECTOR` (96) and `S_PLACE_ARM` (97) are swapped relative to their **actual registered classes**; dispatch by registered class, not label.

## Integration sequencing and merge boundaries

1. Preserve the existing authoritative Forge registry snapshots and login datapack registry. Do not insert graph net IDs or entity runtime IDs into either. The recipe registry and mixed recipe observers, the particle reader, and the projectile datapack registry remain separate packet/registry owners and do not declare this channel. Install one Create-main inbound router only after the corresponding exact local packet fixtures are green. Keep this audit's unresolved IDs excluded, not silently accepted.
2. Reuse bounded Forge item/NBT/FluidStack primitives when the original writer uses those layouts (76 uses optional FluidStack; recipes' direct fluid-result body is **not** interchangeable). Use negotiated ID maps for actual registry IDs; a block-state ID is not a `minecraft:block` type ID. Identify train bogeys by the wire resource name in the already installed block mapping. For Create's private rail type maps, audit base and addon IDs in `EdgePointType` (base `signal`, `station`, `observer`) and `TrackMaterial` separately. `DimensionPalette` is packet-local (resource mapping); never replace it with guessed static dimension indices.
3. Maintain a per-connection graph UUID↔net-ID map separate from train UUIDs, signal groups and tracked entities, applying deltas/wipes/splits/deletes in order and discarding on disconnect. Validate a candidate packet completely before reducing state. A graph repair is not support for driving, placing or modifying trains. Keep any normal session/login completion and user inactivity policy untouched.
4. Prioritize Java writer goldens for 67, 86, 84; for 85/87 cover graph split/delete, curved edges and addon rail materials, plus both train add/remove and custom bogey branches; for 95 explicitly demonstrate zero sends for a matching replica, legitimate 44 on missing/mismatch, and convergence after real replacement 85. For testing the remainder, separate graph/motion correctness from property/presentation events and GUI/gameplay features. No capability should be claimed from this static audit alone.
