# Prehistoric World 2 9.3.0: Disenchanting Table ID 1

Stock JAR: `disenchanting_table-merged-1.20.1-5.0.2.jar`, SHA-256
`1dc5356170f50e4f255b6b993b92f0364f98c12079a83590b7488a44e232320a`.
The registered Forge 47.4.20 channel is
`disenchanting_table:disenchanting_table@1`. ID 1
(`ForgeConfigSyncS2CPacket`) and ID 2 (`ForgeItemSyncS2CPacket`) are
registered with no explicit direction. ID 1's original sender uses
PLAY_TO_CLIENT through `PacketDistributor.PLAYER`.

`DisenchantingTableForge` registers an EntityJoinLevelEvent callback.
`ForgeConfigSyncS2CPacket.createAndSend` returns for non-server players;
otherwise it reads the current `ServerConfig` fields and sends them.
This is static call-site evidence, not observed player traffic. The
registered reader expects four booleans in this order: automatic
disenchanting, resets repair cost, requires experience, uses points.
The signed 32-bit experience cost follows. Each original writer
specimen is exactly 9 bytes including ID. The original Forge handler
queues work; on the client, its config handler queues a second callback
that writes those five global fields. Neither sends an acknowledgement.

`Pw2DisenchantingProbe.capture(Path)` uses the same loaded stock
channel, registered writer, registered reader and rewrite. It compares
four detached specimens and a fifth derived from the same five static
settings read by the original sender. It does not dispatch a packet,
invoke the live handler, create a player or change a config value.
Retain raw capture artifacts only in the disposable lab; do not publish
the original settings. Capture with stock channel inventory of the same
boot. The Java helper requires no extra JAR classpath. Outputs:
`disenchanting-native-manifest.tsv` and `disenchanting-config-*.bin`.

```sh
OMNI_PW2_DISENCHANT_NATIVE_DIR=/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-disenchanting.test.js
```

JavaScript retains an in-memory mask and one scalar per active session;
it does not retain input bytes, apply settings to a game or write a
file. Disconnect clears both values. It accepts only canonical boolean
bytes written by the original codec (0 or 1), all signed costs, and
exact framing. ID 2 remains unsupported and admission is unchanged.
