# Corpse: one Forge SERVER configuration receipt

Stock Prehistoric World 2 9.3.0, Forge 47.4.20; exact JAR
`corpse-forge-1.20.1-1.0.23.jar`, SHA-256
`8d77c5fc8dc981c750a8e66d4665f055457f748f0ce49a303d9bc50347bdbf7c`.
The version in its mods.toml is `1.20.1-1.0.23`, not just `1.0.23`.
Bytecode: `de.maxhenkel.corpse.Main.<init>` assigns `SERVER_CONFIG` using
`corelib.CommonRegistry.registerConfig(ModConfig.Type.SERVER, ServerConfig.class)`.
The ten field definitions in `de.maxhenkel.corpse.ServerConfig.<init>` are:

| Path | Java holder field | Value and bounds (inclusive) |
| --- | --- | --- |
| death_storage_duration | maxDeathAge | Integer −1…2147483647 |
| corpse.skeleton_time | corpseSkeletonTime | Integer 0…2147483647 |
| corpse.lie_on_face | spawnCorpseOnFace | Boolean |
| corpse.show_equipment | renderEquipment | Boolean |
| corpse.fall_into_void | fallIntoVoid | Boolean |
| corpse.lava_damage | lavaDamage | Boolean |
| corpse.access.only_owner | onlyOwnerAccess | Boolean |
| corpse.access.skeleton | skeletonAccess | Boolean |
| corpse.despawn.time | corpseDespawnTime | Integer 20…2147483647 |
| corpse.despawn.force_time | corpseForceDespawnTime | Integer −1…2147483647 |

The registered class does not override its inherited `ConfigBase.onReload`,
which returns immediately. The add-on stores the actual ten values, scoped by
table, in a frozen per-document tree. It does not trigger gameplay, register
Corpse network channels, send an unconditional acknowledgment, or claim that
any unidentified Forge config is safe to accept.

The decoder understands only the bounded scalar subset emitted for these
three tables and the single root key. Signs and underscore digit separators
are allowed for in-range decimal integers. Unknown, duplicate or absent
keys/tables, wrong scope, wrong types, extra data and resource overages fail
closed. The key `time` is not interchangeable with `force_time` or
`skeleton_time`; the lower bounds and the Forge holders differ.

**Checks.** Node unit tests cover the exact pin, all minima/maxima, per-field
type failures, sentinels, nested immutability, misplaced root keys and
reordered sibling tables. The native stock witness is read-only: enable
`OMNI_PW2_CORPSE_CONFIG_VIEW=1` alongside the requirement, registry-frame,
Forge config-queue, Tom's and LRT config-view captures in the disposable
exporter. At capture time it obtains all ten live values with the original
Forge holders' get() methods and writes only a typed digest. The
`tools/pw2-small-server-config-crossread.js` verifier requires the exact
digest bytes from the same run; it compares the stock packet and three
non-default/boundary documents with pinned NightConfig 3.6.4. This verifies
configuration decoding, not a world join.
