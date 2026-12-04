# Exact-pack passive Forge SpawnEntity audit

Scope: Minecraft Java 1.20.1, Forge 47.4.10, Forged Through Time's actual
mod set. Neither Naturalist nor Born in Chaos appears in the pack's
mod directory or entity registry. Alex's Mobs `1.22.9` is present,
with SHA-256 `16bc5bcc19db9029c24f951346ec71098e6f5b0afef96e61894a2e9407aad37c`
and 116 entity registrations in the exact Forge registry TSV (SHA-256
`4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099`).
This audit does not whitelist entity namespaces that were not examined.

## Route and payload

`NetworkHooks.getEntitySpawningPacket` constructs Forge `PlayMessages.SpawnEntity`
on `fml:play` discriminator 0. Forge's encoder appends the additional data
length (VarInt) and bytes only if the actual runtime entity implements
`IEntityAdditionalSpawnData`; otherwise it writes a canonical zero. The
regular Minecraft `ClientboundAddEntityPacket` is a different path.

For the 116 Alex's Mobs entries, the audit matched each Forge registry name
to its `AMEntityRegistry` field type, resolved its `m_5654_`
(`getAddEntityPacket`) override across the complete superclass chain, and
walked classes and interfaces recursively using the exact Alex's Mobs
and Citadel JARs, Minecraft server SRG and Forge's patched classes.
For every allowlisted row, the actual deferred supplier's entity
constructor and (where present) custom Forge client factory also use the
resolved class. None of their transitive classes/interfaces implement
`IEntityAdditionalSpawnData` or declare `writeSpawnData/readSpawnData`.
A scan of the exact pack's 242 mod JARs including nested dependencies
identified two relevant mixin adapters: Architectury applies its adapter to
`EntitySpawnExtension`; Moonlight applies its adapter to
`IExtraClientSpawnData`. The audited classes do not implement either
interface; these adapters do not globally add extra data to all entities.

There are **22 Forge-envelope types**, with zero additional bytes, and
**94 vanilla-envelope types**. Ordinary animals such as grizzly bear,
roadrunner, gazelle, crocodile and many others inherit vanilla
`Entity.m_5654_`. The bone serpent itself is vanilla; its separate entity
part is Forge. This allowlist concerns the route **if the entity's spawn
is sent**, not how often it naturally appears in the world.

| ID | `alexsmobs:` resource path | Class invoking Forge |
| ---: | --- | --- |
| 129 | `bone_serpent_part` | `EntityBoneSerpentPart` |
| 138 | `mosquito_spit` | `EntityMosquitoSpit` |
| 142 | `shark_tooth_arrow` | `EntitySharkToothArrow` |
| 146 | `tossed_item` | `EntityTossedItem` |
| 157 | `cockroach_egg` | `EntityCockroachEgg` |
| 168 | `sand_shot` | `EntitySandShot` |
| 169 | `gust` | `EntityGust` |
| 171 | `hemolymph` | `EntityHemolymph` |
| 174 | `straddleboard` | `EntityStraddleboard` |
| 176 | `emu_egg` | `EntityEmuEgg` |
| 182 | `cachalot_echo` | `EntityCachalotEcho` |
| 185 | `enderiophage_rocket` | `EntityEnderiophageRocket` |
| 190 | `void_worm_part` | `EntityVoidWormPart` |
| 191 | `void_worm_shot` | `EntityVoidWormShot` |
| 192 | `void_portal` | `EntityVoidPortal` |
| 197 | `ice_shard` | `EntityIceShard` |
| 205 | `vine_lasso` | `EntityVineLasso` |
| 209 | `pollen_ball` | `EntityMobProjectile` |
| 218 | `squid_grapple` | `EntitySquidGrapple` |
| 227 | `mud_ball` | `EntityMobProjectile` |
| 235 | `tendon_segment` | `EntityTendonSegment` |
| 237 | `fart` | `EntityFart` |

`pollen_ball` and `mud_ball` inherit their Forge route from the shared
`EntityMobProjectile`; the other rows override directly. This does not
say independently synchronized metadata, capabilities, multipart
relationships, movement, or rendering are implemented.

## Observer and proof

`createPassiveForgeSpawnReaders(atlas)` validates all pinned names against
their exact IDs and returns a fresh reader map compatible with
`decodePackForgeSpawn`. `decodePassiveForgeSpawn` also validates the
specific ID/name pair and rejects any nonempty payload. The opt-in
`createPassiveForgeSpawnProjection(atlas)` retains only bounded fixed
identity/position observations, offers explicit world/entity cleanup,
and never sends traffic or claims the rest of `fml:play` is supported.
Existing default/global handlers were not changed.

The fast tests vary the entity type and payload in the fixed fields of
a genuine Forge 47.4.10 Lootr envelope, run both passive decoding entry
points for all 22 types, verify rejects and cache limits, and optionally
compare the exact independently captured pack TSV. These are synthetic
Alex's Mobs wire fixtures backed by exact bytecode and registry data, not
new live Alex's Mobs spawn captures.

```sh
OMNI_PASSIVE_FORGE_SPAWN_TSV=/tmp/omni-registry-export-vq01yLBb/omni-forge-registry-fixture.tsv \
  node --test client/addons/pack-forge-spawn-passive.test.js
```
