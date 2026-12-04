# Create 6.0.8 tracked and presentation receive slice

Exact `create-1.20.1-6.0.8.jar`, SHA-256
`6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`.
These are bounded PLAY_TO_CLIENT message decoders for Create SimpleChannel
`create:main@3`, not their channel negotiation, game interaction, or a full-pack
join report.

| ID | Body and passive state |
|---:|---|
| 66 | Mirror BlockPos, fixed signed int list length, changed BlockPos list. |
| 68 | ShootGadget prefix: main-hand flag, self flag, source 3 doubles; target 3 doubles. |
| 69 | Fixed signed int entity ID, 3 doubles world location, float angle; record stall. |
| 70 | Fixed int entity, packed offset, fixed int angle, 3 canonical signed VarInt nullable enums (axis/rotation/mirror); record disassembly and remove obsolete contraption data. |
| 71 | Fixed int entity, local packed position, Java named compound block-state NBT: required `Name`, optional string-valued `Properties`. Validate name against the real block registry. |
| 72 | Packed position, direction byte, full-block Boolean. |
| 73 | Fixed int entity and dismounted entity, signed short map count, UUID plus signed short seat index; replace that entity's latest seat map. |
| 74 | Fixed signed int entity, 3 doubles location and float limb swing. |
| 76 | Packed position, optional Forge fluid stack. Present value has Registry ResourceLocation `minecraft:fluid`, numeric fluid VarInt, amount VarInt and nullable named compound NBT. Use genuine fluid lookup. |
| 77 | VarInt contraption ID, then distinct item and fluid maps. Each uses VarInt count, local BlockPos, and named-root NBT encoded by the registered Mojang Codec. Apply position-keyed item/fluid deltas separately. |
| 78 | Fixed int entity, floats coordinate, motion and sequence limit. |
| 79 | Highlight position only. |
| 80 | Block-entity packet position, signed-byte count, per-record direction byte and inwards Boolean. |
| 81 | Block-entity packet position and inwards Boolean. |
| 82 | ShootGadget prefix, pitch float, 3 motion floats, exact Forge ItemStack framing. Record the presentation intent only. |
| 83 | Packed position, signed int distance and can-overlap Boolean. |

Mounted storage #77: `Codec.dispatch` uses field `type`. The concrete synced
pack families are Create Depot, Create Fluid Tank and Steam 'n' Rails Fuel Tank.
Depot uses an outer `value` (plain codec produced by `ItemStack.CODEC.xmap`);
item keys are `id`, `Count` int32 and optional named `tag`. Tank codecs are
RecordCodecBuilder map codecs with inlined `capacity` int32 and `fluid`
compound containing `FluidName`, `Amount` int32 and optional `Tag`. The
exact Forge/Create/Steam 'n' Rails bytecode was used to verify the record
dispatch and keys. Sophisticated Core's reference was an abstract base; no
concrete type appeared in the pack archive scan. Unrecognized codecs, duplicate
map positions, invalid lengths/trailing input, and unverified resource names
are rejected. The observation keeps only storage identity, quantity and tag
presence, not executable handlers or arbitrary storage contents.

`decodeCreateTracked(fullPacket, lookups)` and
`createTrackedCreateObserver(lookups).observe(fullPacket, report)` consume
framed bodies including the one-byte discriminator. Supply verified
`hasBlock(name)`, `fluidName(id)`, `itemName(id)`, `hasItem(name)` and
`hasFluid(name)` lookup functions. The observer emits no reply. Use
`forgetEntity(id)` on entity removal and `clear()` on world change.

Focused suite: 4/4 with `OMNI_CREATE_TRACKED_JAVA_DIR` set to the seven vectors
from `create-network-tracked-golden.java`, which uses the exact original Java
packet writers for 68, 69, 70, 72, 73, 74, 78 without restarting a server. The
#71, #76, #77 and other unit vectors are bytecode-derived and not recordings of
actual active-world gameplay.
