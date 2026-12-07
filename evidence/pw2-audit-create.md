# Prehistoric World 2 9.3.0: Create and Steam 'n' Rails

This is byte-level validation against the actual local modpack, not a successful login. All checks used the installed local server package, Forge 47.4.20, and Java 17. No server, world, credentials, or remote target was used.

| Jar | SHA-256 | Result |
| --- | --- | --- |
| `create-1.20.1-6.0.8.jar` | `6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0` | Byte-for-byte match with the old exact-pack audit. The mod declares `create:main@3`. |
| `Steam_Rails-1.7.3+forge-mc1.20.1.jar` | `0e98b72472ff78464f6e69025bb47f942e7f66a976382fbb87ceff765a8b00cf` | Byte-for-byte match with the old exact-pack audit. Raw PLAY `railways:s2c` is not another Forge negotiation capability. |

Create has 47 clientbound SimpleChannel discriminators (66–112 in the audited Create binary) in the previous adapter. The original minecart packet codec (#75), run on the Prehistoric libraries, reproduced both existing NBT snapshots. The separate Create idle Java probe reproduced all six existing goldens for #67/#84/#86/#95 on the same libraries. The standalone `create-rail-probe.java` did not initialize the full Minecraft bootstrap on the plain Forge 47.4.20 classpath (an `IllegalAccessError` in vanilla `ExtraCodecs` before encoding). The existing Node rail goldens passed, but this is **not** a new Java round-trip for graph/train codecs or a sign that registries match.

## Raw Railway frames

The Java fixture resolves discriminators from the real `CRPackets.PACKETS` map and encodes with the original writers. For #4–#6 it constructs messages via each original `FriendlyByteBuf` reader; the others use the public message constructors / factory.

| ID | Read-only observation | Producer or semantics |
| --- | --- | --- |
| 0, 3 | Network version 13 and mod version 1.7.3 | Existing raw post-login notifications; not FML login and not keepalive. |
| 4, 5, 6 | Carriage relink, train end split, train end merge | `TrainUtils` topology updates on the server; do not apply topology to the headless client yet. |
| 8 | Source/optional linked positions, signal enum, ticks, distance flag | `SemaphoreBlockEntity` and `MixinNixieTubeBlockEntity`; tested negative coordinates and absent/present linked position. |
| 9 | Clear or switch snapshot with enum and three flags | `MixinCarriageContraptionEntity` signal/switch view; no action sent. |
| 12 | Cosmetic UUID and boolean | `ConfigureDevCapeS2CPacket`; existing reader now checked against the original writer for both flag values. |

The decoder rejects the remaining raw IDs (1, 2, 7, 10, 11, 13 and unknown IDs), invalid flags/states, truncated frames, and trailing bytes. Unknown notifications include only discriminator and byte count in errors, not raw packet content. No new login response or capability advertisement was added in this work.

## Reproduce

```sh
bash client/addons/create-startup-pw2-fixture.sh /path/to/installed-9.3.0-server /path/to/java17/bin/java
node --test client/addons/create*.test.js
```

The Java replay matched all 13 checked-in frames (2 Create and 11 Railways). The Node Create suite reported 38 passes and one existing optional test skipped.

## Still required for PW2

Instantiate fresh observers per connection. Obtain exact PW2 block-state/item/entity, serializer, configuration, and data-pack inputs; do not reuse FTT's static tables or treat matching channel names/versions as proof of a usable player. Add only real, reviewed handlers; test authentic Forge negotiation and representative world traffic on an isolated server. This work did not change the PW2 profile, mark an authenticated join verified, or test the bot's memory.
