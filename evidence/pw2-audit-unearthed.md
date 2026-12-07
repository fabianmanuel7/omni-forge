# PW2 9.3.0: Unearthed Journey 2.2.3

- JAR: `unearthed_journey-2.2.3.jar`
- SHA-256: `e7612a0b1c19e6108da3aae5af81aafea365fa8cd9a2dd6787228ed3f54322f6`
- Forge server: 47.4.20, Minecraft 1.20.1, Java 17.
- STATUS: `unearthed_journey:unearthed_journey@1` is required.

## Direction and gameplay

`UnearthedJourneyMod.addNetworkMessage` registers with an incrementing
discriminator in the mod's FML common setup. Do not assume that the two
synchronization messages are IDs 0 and 1: the GUI subscribers share the
same channel and allocation counter. The 17 guidebook button handlers use
`NetworkEvent.Context.getSender()` on the server. The adapter neither sends
these messages nor accepts them as clientbound data.

`PlayerLoggedInEvent` sends map-wide data (kind 0) and the current
dimension's world data (kind 1) using `SavedDataSyncMessage`. Dimension
changes also send the latter. Both subtypes use a big-endian Int32 kind
and a named-root (empty-name) NBT compound. The map compound contains
one byte tag, `GreenFlameVar`; the dimension compound is empty in 2.2.3.
The other clientbound writer, `PlayerVariablesSyncMessage`, sends two
byte tags (`eggspawner` and `sit`) in a compound when the player logs in,
respawns or changes dimension. Both handlers only update client state:
there is no login query or response from these implementations.

The headless observer validates those exact shapes in at most 32 bytes.
It does not materialize arbitrary NBT, download assets, retain player
state, or emit packets. This evidence does not implement terrain, entity
serializers, GUI interactions, or the rest of the modpack. The adapter is
not activated and does not claim login compatibility.

## Writer evidence

The [test-only Java probe](../client/addons/pw2-unearthed-encoder.java)
must be compiled as `Pw2UnearthedEncoder.java` and loaded in a disposable
stock PW2 lab copy (normal online mode, secure profiles and whitelist,
loopback only, no accounts or players). Put the compiled classes in a
temporary JAR with `META-INF/mods.toml` declaring
`omni_pw2_unearthed_codec_probe`, JavaFML loader `[47,)`. Use the exact
pack's libraries and original Unearthed Journey JAR on the compiler's
classpath. On `ServerStartedEvent`, it calls
`SimpleChannel.encodeMessage` on five newly created synthetic Java
objects. This invokes the registered writer and emits the real Forge
discriminator together with its bytes, without distributing any packet.
Remove the probe and dispose of the lab copy after testing.

Observed on the running local Forge fixture after `ServerStartedEvent`:

| PLAY message | Discriminator | Bytes (including discriminator) |
| --- | ---: | ---: |
| Map, false / true | 4 | 26 |
| World | 4 | 9 |
| Player, default / alternate | 5 | 26 |

The discriminator is an unsigned byte as defined by Forge's
`IndexedMessageCodec`. The payload bytes are preserved in
[pw2-unearthed.test.js](../client/addons/pw2-unearthed.test.js).
The lab reached `Done (59.354s)!` and stopped normally; there were
no join attempts. These IDs are evidence for the exact JAR and tested
Forge build, not a prediction for other versions or loaders.

Run the fixture verification with:

```sh
node --test client/addons/pw2-unearthed.test.js
```
