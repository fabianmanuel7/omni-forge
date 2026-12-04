# Xaero Minimap 26.4.2 exact Forge channel

Exact `xaerominimap-forge-1.20.1-26.4.2.jar`, SHA-256
`8143f332ed20a61a518692b42c793e021b6bd2d0d9d61cf3938fb9cfa07eb59c`.
Its embedded exact XaeroLib 1.7.1 JAR has SHA-256
`ed0b37a56c21b7ae7e502697d0ec9ff4290c208ec3e9fdcf303585e58bc340d2`.
The Forge SimpleChannel `xaerominimap:main@1.0` uses the unsigned-byte
discriminator. `MinimapPacketRegister` registers exactly five messages:

| ID | Direction | Body / passive effect |
|---:|---|---|
| 0 | S2C | Fixed signed BE int32 map ID; retain. It is a Java random int, not a registry entry. |
| 1 | Both | Fixed BE int32 native compatibility 3. Exact Java client replies with its own default HandshakePacket only after receiving a valid server handshake. |
| 2 | S2C | Named NBT compound with byte Boolean `r`, int[4] UUID `i`; update branch adds finite doubles `x,y,z` and ResourceLocation string `d`; mirror tracked update/removal. |
| 3 | S2C | Empty, reset tracked state. |
| 4 | S2C | Named NBT compound with byte Booleans `cm,ncm,r` (cave/nether/radar policy); retain exact options. |

`CommonEvents.onPlayerWorldJoin` sends ID 1 and may send ID 4 settings and
ID 0 map properties. The client doesn't open any UI or request tracks. The
only output is native ID 1 version 3 in response to an actual validated
Minimap ID 1. No coordinates, UUIDs, or map IDs are emitted to diagnostics.
Unknown types, wrong protocol, malformed NBT, and trailing bytes are rejected.
The separate World Map and XaeroLib channels are outside this module.

`createXaeroMinimapAdapter().handler` matches the exact-pack host's play
handler contract. The original Java packet writers produced six vectors in
`pack-xaero-minimap-golden.java` without a game server. The focused suite
passed 3/3 with `OMNI_XAERO_MINIMAP_JAVA_DIR` pointed at the vectors:
`node --test omni-forge/client/addons/pack-xaero-minimap.test.js`.
