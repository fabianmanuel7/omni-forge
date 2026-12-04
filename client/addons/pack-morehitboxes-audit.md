# MoreHitboxes exact Forge channel (Minecraft 1.20.1)

Exact `morehitboxes-forge-1.20.1-1.9.2.jar`, SHA-256
`d7d181f9bf7fc4ae889bb86c3c71b1668290ff05464fd9640cbe439ba4c7b5b5`.
All 46 class entries in the mod were checked for channel and packet references;
the sole Forge registration is `ForgeMoreHitboxesMod.SyncHitboxDataMessage`
(discriminator 0, server-to-client, `morehitboxes:main@1`). It is sent from
the data pack synchronization event to the joining player or all players on
resync. The handler only replaces the complete definition map; it sends no reply.

Wire: Forge discriminator byte, VarInt map size, and each ResourceLocation
entity type followed by a VarInt list size. A record has UTF name, three
big-endian doubles (position in blocks), two big-endian floats (width and
height in blocks), UTF reference, attack-annotation boolean, and anchor
boolean. The Java loader processes data packs and scales values before
serialization; the headless observer keeps the transmitted values as-is.
Bounds and full packet consumption precede atomic state replacement. This is a
read-only entity-definition model, not a collision, animation, or combat engine.

`pack-morehitboxes-golden.java` executes the original MoreHitboxes JSON loader
and message's delegated writer on the exact
`fossil-forge-1.20.1-9.3.4.0.jar`
(SHA-256 `e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03`).
It prefixes the known Forge byte and requires no server boot. The Java-produced
body is 10,994 bytes, SHA-256
`2f359131b38466b1d508c27ca867685f9687e81fd33ef62480dd0e6f2feb0d6d`.
All 54 entity definitions and 196 records decode (53 anchors, 1 attack
annotation). Set `OMNI_MOREHITBOXES_JAVA_PAYLOAD` to the output path and run
`node --test omni-forge/client/addons/pack-morehitboxes.test.js` (3/3).
