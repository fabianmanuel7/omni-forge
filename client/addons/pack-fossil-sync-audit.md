# Fossils and Archeology post-join sync

Scope: Forge 47.4.10 / Minecraft 1.20.1, Fossils and Archeology Revival 9.3.4.0 JAR SHA-256 `e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03`, Architectury 9.2.14 JAR SHA-256 `218b471d0b8a1f6cda14cfc1beb9eeb0df54304500acc6c5613d9b88ec65d9af`.

Architectury NetworkChannel takes the fully qualified message class name, UTF-8 encodes it, runs Java `UUID.nameUUIDFromBytes`, and removes UUID hyphens. It does not use a sequential discriminator or raw unmasked MD5. The inbound router owns the Architectury envelope; this reader consumes exactly the selected body and does not register other channels.

| Suffix under `fossil:sync_channel/` | Java message | Preserved state |
| --- | --- | --- |
| `5ecf814711a7357f8ebd58d771f05139` | `S2CSyncEntityInfoMessage` | Entity map: fifteen BE f64 attributes, six UTF AI enums, UTF diet, three BE f32 scales, four BE i32 age/hunger/population values, two booleans. |
| `2ae61e410df635b2b2c2d4eaa7b7afcb` | `S2CSyncFoodMappingsMessage` | Food group maps for blocks, items and entity types, plus final entity-resource set. Block/item keys are **BE i32** negotiated registry wire IDs, not VarInts; entity keys are resource names; values are BE i32. IDs are retained without guessing at vanilla-to-modded names. |
| `600dc9ad56393757ae8315ba075af416` | `S2CSyncEntityVariantsMessage` | Entity→variant maps and all registered conditions: `nametag`, `nbt`, `config` each hold one UTF string; `date` holds f64 chance and three BE i32 mode/month/day. Retains variant ID, texture and three flags without evaluating or applying conditions. |
| `f58da9d045d839f69fc6dd355effa92e` | `S2CSyncConfigMessage` | Integer and boolean value maps, retained separately; no local config files or settings changed. |

All collection counts are bounded canonical VarInts. Unsupported message types, ambiguous keys, malformed nested fields, and leftover body bytes fail closed. The observer retains the latest immutable snapshot for each of these four types, reports counts only, and sends no custom replies. Other sync, animation, gameplay and debug messages remain outside scope.

## Proof

- The original Java codecs emitted, decoded, and byte-for-byte re-encoded one synthetic fixture for each of the four real hashed IDs, including each variant condition. The 3 Node tests consume those outputs and check typed values, observer behavior and negative input. Reproduce with `bash client/addons/pack-fossil-sync-fixture.sh /path/to/forge/libraries /path/to/fossil.jar /path/to/architectury.jar /path/to/java17/bin/java` and `node --test client/addons/pack-fossil-sync.test.js`. Only an in-process vanilla registry bootstrap runs in the encoder; no game world or server is started.
- On the warmed authorized strict local modpack test, the actual four Fossil packets passed the integrated decoder with no remaining data. The same test validated 11,864 recipes, entered play, and reached first position/spawn. It then stopped on the independent unnegotiated Xaero world-map channel. No keepalives were observed in that run, so this is post-join acceptance of the Fossil sync slice, not a completed idle/session test.
