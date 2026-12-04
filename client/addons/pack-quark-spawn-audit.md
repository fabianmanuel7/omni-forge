# Quark 4.0-462 Forge entity spawns, exact 1.20.1 pack

Exact artifact `Quark-4.0-462.jar` SHA-256
`c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478`.
Type IDs are from the exact Forge 47.4.10 pack export TSV SHA-256
`4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099`.
The entries below were checked against original registration/factory
bytecode and against the exact pack atlas, rather than inferred from a
namespace or from vanilla numeric entity IDs.

**Stoneling (#366)** is constructed by the exact `StonelingsModule` entity
factory. Its superclass chain is `Stoneling → PathfinderMob → Mob →
LivingEntity → Entity`. Its own `m_5654_` directly invokes
`NetworkHooks.getEntitySpawningPacket(this)`. The resolved hierarchy and
interfaces have no `IEntityAdditionalSpawnData`, and no
`writeSpawnData/readSpawnData`. The pack's known adapter interfaces from
Architectury and Moonlight are not in the hierarchy; Quark's Entity mixin
does not add spawn data. In Forge's original `PlayMessages.SpawnEntity`
encoder, the non-implementor branch explicitly writes a VarInt of zero.
The envelope's identity/position/angles/velocity are meaningful; carried
item, variant, hold angle and lichen travel in separate SynchedEntityData,
not as inferred fields of this message.

| ID | Resource | Original extra-body behavior |
| --- | --- | --- |
| 355 | `quark:crab` | Direct Forge route, explicit writer: one BE f32 size modifier. |
| 357 | `quark:forgotten` | Direct Forge route, zero bytes. |
| 358 | `quark:foxhound` | Direct Forge route, zero bytes. |
| 359 | `quark:glass_frame` | Direct Forge route, explicit writer: packed BlockPos anchor and VarInt 3D Direction index. |
| 360 | `quark:gravisand` | Direct Forge route, zero bytes. |
| 362 | `quark:pickarang` | Inherited Forge route in AbstractPickarang, zero bytes. |
| 363 | `quark:flamerang` | Inherited Forge route in AbstractPickarang, zero bytes. |
| 364 | `quark:shiba` | Direct Forge route, zero bytes. |
| 365 | `quark:skull_pike` | Direct Forge route, zero bytes. |
| 366 | `quark:stoneling` | Direct Forge route, zero bytes. |
| 367 | `quark:stool` | Direct Forge route, zero bytes. |
| 370 | `quark:totem` | Direct Forge route, zero bytes. |
| 372 | `quark:soul_bead` | Direct Forge route, zero bytes. |

The checked official entity writer/reader bytecode establishes the two
nonempty body layouts; the other types' inheritance contains no additional
spawn interface. The fixture uses unchanged fixed fields from an original
Forge Lootr envelope with exact Quark type IDs and body fields constructed
from the audited writer shapes. It checks the exact pack atlas and malformed
lengths/ordinals, but does not claim a second real entity capture or player
login. Other entity types are not accepted by this file. No metadata fields,
client behavior, rendering or active state changes are fabricated.

`createQuarkForgeSpawnReaders(atlas)` returns a fresh exact adapter map for
`decodePackForgeSpawn`. `decodeQuarkForgeSpawn(frame, atlas)` proves the
envelope and returns one typed passive observation. The module does not
modify the default router or send packets.

```sh
OMNI_QUARK_SPAWN_TSV=/tmp/omni-registry-export-vq01yLBb/omni-forge-registry-fixture.tsv \
  node --test client/addons/pack-quark-spawn.test.js
```
