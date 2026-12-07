# PW2 9.3.0: Framework 0.8.0 play registrations

- Original `framework-forge-1.20.1-0.8.0.jar` SHA-256:
  `37c267f46d8b8dfa81bae8c9fa9fa6467e456cadecae10722ee91b43437f25a0`.
- Profile: Minecraft 1.20.1 / Forge 47.4.20 / Prehistoric World 2 9.3.0.
- Exact channel: `framework:play@1`. The Forge builder starts each play
  channel at discriminator 1; neither registered clientbound message emits a reply.

| ID | Class | Wire layout | Original client behavior |
|---|---|---|---|
| 1 | `S2CUpdateEntityData` | VarInt entity, VarInt count, repeated internal-key VarInt and serializer-defined value | Looks up the already tracked entity and updates its registered Framework data on the client execution thread |
| 2 | `S2CSyncConfigData` | ResourceLocation, VarInt body length, TOML bytes | Requires a loaded, writable, syncable registered config; parses and applies the values, resets properties and posts RELOAD |

## Numeric data-key registry

`DataEntry.write` does not serialize a class name, key name or serializer
tag. The server obtains the numeric ID from
`SyncedEntityData.getInternalId(key)`; it is assigned by a synchronized
incrementing counter on key registration. The client resolves that ID
before calling its serializer. `S2CSyncedEntityData` exists in the JAR,
but the actual 0.8.0 `Network` does not register it in the handshake;
it cannot be assumed to establish a registry mapping for play. Static
inspection of the pack JARs finds two Framework data-key consumers:
Backpacked's bootstrap and Refurbished Furniture's bootstrap. Order of
registration inside those methods does **not** establish order between
them or between independent boots.

The candidate requires local, independently verified registry evidence
with exactly 10 rows. It checks the class/key pair, sync flags, serializer
class and unique contiguous numeric IDs, then builds one small fixed lookup.
No registry is compiled by default, read from the network, or inferred
from a matching channel version. This is a diagnostic decoder, not a
profile declaration or complete play handler.

Six of seven synchronizing keys have a bounded typed decoder:

- Selected backpack, immortal cooldown, backpack scale: signed Java
  VarInt, including the exact 32-bit bit pattern for a negative sentinel.
- Cosmetic backpack: optional cosmetic properties, whose value is an
  optional UTF-8 cosmetic ID plus two booleans.
- Wandering trader pickpocket state: three booleans for initialization,
  equipped backpack and loot generation.
- Refurbished Furniture seat yaw lock: one boolean.

The remaining synchronizing key, Backpacked's `unlock_tracker`, uses raw
named NBT. Its serializer replaces unlocked state and invokes
challenge-specific progress consumers for NBT compounds. It is **not**
the same as the separate direct Backpacked play message that only lists
cosmetic IDs. The candidate rejects it without retaining raw bytes or
partially consuming an entity update. Three non-synchronizing data keys
are accounted for and refused: the backpack item stack, backpack inventory
array and unlockable slot data. Wrong/unmapped or repeated keys, mixed class
batches, malformed VarInts/booleans, and trailing bytes are rejected.

Play config updates reuse the immutable prior stock document projections.
Matching the original key and exact TOML SHA-256 proves the decoded
stock document, not that a reload took effect. No mutable settings copy,
generic parser, ACK or network write occurs here. A later integration
must validate the relevant config is already loaded, execute the
equivalent RELOAD hooks, apply entity updates only to the correct tracked
entity, and implement the missing tracker semantics. Custom config
documents are refused rather than assumed compatible. There is no live
activation, connection, authentication, change to the modpack or complete
PLAY coverage as a result of this work.

## Original-writer result

The disposable stock boot exported all ten actual registry entries. This
particular launch assigned IDs in the following order (not a default map):

| Internal ID | Key | Sync mode |
|---:|---|---|
| 0 | `backpacked:unlock_tracker` | Self |
| 1 | `backpacked:trader_pickpocketing` | Tracking |
| 2 | `backpacked:backpack` | None |
| 3 | `backpacked:backpacks` | None |
| 4 | `backpacked:cosmetic_backpack` | All |
| 5 | `backpacked:selected_backpack` | Self |
| 6 | `backpacked:unlockable_backpack_slots` | None |
| 7 | `backpacked:immortal_cooldown` | Self |
| 8 | `backpacked:backpack_scale` | All |
| 9 | `refurbished_furniture:lock_yaw` | Tracking |

The original PLAY writers encoded six supported per-key frames (6–8 bytes),
one mixed-key **player-only** frame (12 bytes), a nonempty cosmetic
(28 bytes), and the unsupported tracker (652 bytes, SHA-256
`3d93fe7f3c4101a97e9104654636892b102928eb7d387f412ad81eb011b77ef0`).
An independent offline NBT read of that default synthetic tracker found
12 known stock challenge IDs with `Count: 0` and an empty unlock list.
It does not prove a progressing tracker's runtime semantics. All four
stock configuration records were loaded, writable and syncable. The writer
encoded them to 26,719, 8,241, 2,629 and 1,664 bytes, matching the input
documents of the [login capture](fixtures/pw2-stock-post-login.json)
exactly after the different discriminator. The focused test run passed
all 4 tests, with no skips; it checks the decoded types and expected
refusal of the true tracker frame. No successful player login or RSS
measurement is implied.

## Reproduction

Run `tools/real-pw2-post-login.sh` from the checkout on a disposable stock
copy with `OMNI_PW2_CAPTURE_REQUIREMENTS=1` and
`OMNI_PW2_CAPTURE_PLAY_SAMPLES=1`. The optional
`pw2-framework-play-encoder.java` calls the original registered
`SimpleChannel` writers at startup in the local loopback lab. It uses no
client connection, authentication, fake player or packet exchange.
It captures actual registered data keys/serializers plus synthetic
original-encoded messages (one bounded entity batch, key-specific updates,
a present cosmetic and writable stock config reload frames). The complete
TOML and NBT are disposable, not vendored. Then replay:

```sh
OMNI_PW2_POST_LOGIN_FRAME_DIR=/absolute/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-framework-play.test.js
```

Absent that variable the original-writer replay is explicitly skipped.
