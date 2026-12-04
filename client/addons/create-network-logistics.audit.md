# Create 6.0.8 logistics and machinery packet audit

Exact mod: `create-1.20.1-6.0.8.jar`, SHA-256
`6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`, Forge
47.4.10 / MC 1.20.1. IDs below are one-byte Forge SimpleChannel
discriminators for registered `create:main@3` PLAY_TO_CLIENT packets. No
login types defined or channel registration owned here.

| ID | Exact wire body | What the passive receiver retains |
| --- | --- | --- |
| 100 | BE i32 contraption entity, boolean enabled, Forge ItemStack filter | Latest per entity; doesn't enable or disable actors. |
| 101 | VarInt contraption entity, f64 offset, VarInt sender ID | Latest per contraption/sender; doesn't lock collision simulation. |
| 102 | Packed BlockPos from BlockEntityDataPacket, boolean attached | Latest per block; no ComputerCraft interaction. |
| 103 | VarInt-counted section list, each marked boolean true, name string and nested list; child true section / false name-value entry | Decode full typed tree, retain/report section count only; no debug commands. |
| 104 | Three f64 coordinates, Forge ItemStack | Package-effect observation, no entity/item/particle mutation. |
| 105 | Boolean lastPacket, packed BlockPos, VarInt-counted list of Forge ItemStack + signed VarInt quantities | Latest page per position and end flag, not a joined GUI inventory or a generated request. |
| 106 | Packed BlockPos + panel slot VarInt twice, boolean success | Panel-effect snapshot, no panel updates. |
| 107 | Packed BlockPos | Wi-Fi effect only. |
| 108 | Packed BlockPos, boolean success | Redstone requester effect only. |
| 109 | Two f32s, strength then yaw | Knockback observation, does not apply motion. |
| 110 | BE i32 and resource strings dimension palette, light flag, VarInt rows, UUID per train, f32 position vector list and dimension-index list (-1 nullable), state/signal ordinals, two flags, signed VarInt target distance. Full variant additionally carries owner and station strings and optional waiting-train UUID. | Separate latest full/light frames, no train map UI or interpolation, no requests. |
| 111 | VarInt-counted collection of UUIDs | Replaces latest rider membership (empty means no riders). No riding locations, travel action, or renderer claimed. The original client gives it to PlayerSkyhookRenderer. |
| 112 | Packed BlockPos only (inherited), no additional fields | Records TableCloth render invalidation at that block. Doesn't reconstruct shop contents, pricing, or orders. |

The exact Java writer was run offline for each ID in 16 vectors, with positive
and negative block coordinates, real ItemStack options, nested debug elements,
big-stock and terminal stock frames, full and light map shapes with nullable
dimension, and empty and nonempty conveyor rider lists. The discriminator prefix
was supplied from audited registration order. The fixture uses the exact
Create JAR with its embedded libraries; no networking, game actions, or
server reboot. The standalone item numeric ID is not a full-pack identity.
Run `node --test client/addons/create-network-logistics.test.js`: three tests.

The module's router-facing surface is `IMPLEMENTED`,
`decodeCreateLogistics(payload)` and `createCreateLogisticsAdapter()`.
The adapter's `observe(payload, client, report)` returns a private observation
copy and emits only kind/count summaries. It never writes packets. Observations
are limited to 512 entries / 4 MiB retained wire bytes, all packet parsing is
bounded before publishing state, and the observer clears on respawn/end; relevant
entity entries also clear on entity removal. This branch does not prove full
Create client behavior or full-pack login.
