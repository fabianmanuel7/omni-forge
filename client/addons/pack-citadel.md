# Citadel 2.6.3, Forge 1.20.1: receive audit

Exact JAR SHA-256: `56c7ab87348a5292583aac787b6cf11b5193e77f02af1d17ea75a96f8640b3ce`.
`citadel:main_channel@1` has strict version acceptance. Citadel's setup registers
six consecutive Forge SimpleChannel discriminators with no declared direction
guard in the registration. Actual handlers, not that overload, establish play
direction semantics:

| ID | Client-side meaning | Wire body (after Forge discriminator) |
| --- | --- | --- |
| 0 | Properties: both supported literal IDs replace a living entity's Citadel tag when non-null; other IDs have no client effect | Two-byte-capped VarInt UTF-8 length + property bytes, named nullable compound NBT, signed BE i32 entity ID |
| 1 | Animation index on entity, `-1` clears; animation tick reset | Two signed BE i32 fields |
| 2 | Client tick-rate config replaces modifiers, including global, celestial, local position, local entity | Named compound NBT, typed modifier snapshot |
| 3 | Entity jukebox dance observation | BE i32 entity, Boolean dance, packed BlockPos |
| 4 | Replace path-finding debug visited, unvisited and path sets | Three BE i32 counted sets of nodes: optional parent BlockPos, node BlockPos, three BE f64 values, Boolean reached |
| 5 | Mark debug path positions reached | BE i32 counted packed BlockPos set |

ID 0 and 3 also have Java server-side branches; this module does not implement
or send anything toward the server. This module emits receive values only. It
does not register or advertise the channel, select an animation from a modded
entity's animation table, apply tick rates to game state, or claim a full-pack
join. In local tick scopes it preserves `encodedDimension` as sent; Citadel
writes `Dimension` but its matching reader looks up lowercase `dimension`.
Property keys preserve an initial U+FEFF as an ordinary character, so a key
with that prefix does not match either exact update key.
Properties may contain arbitrary typed values or private entity state; avoid
unfiltered logging of that tag. For NBT, JS numbers/BigInt are scalars; compound
fields are Maps; NBT byte/int/long array contents are raw Buffer bytes.

## Offline verification

`pack-citadel-encoder.java` calls the real release's six packet writers against
the Forge 1.20.1 SRG server JAR and Java 17, without any socket, account or server
world. It uses real global/celestial modifier `toTag()`; local position/entity
scope keys come from exact-JAR bytecode and are supplied through the real NBT
and network encoders without initializing a Forge game registry. The Java
output is committed as `pack-citadel-writers.hex` (SHA-256:
`40b9cc2b7623163b237d6244a4b00079a405a3f48e40eff72f32571b1255d8ea`).
Re-run `node --test client/addons/pack-citadel.test.js` from project root, or set
`OMNI_CITADEL_WRITERS` to a freshly generated transcript.
