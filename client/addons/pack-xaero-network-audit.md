# Xaero World Map network, exact local pack

Audited `xaeroworldmap-forge-1.20.1-1.45.0.jar` SHA-256
`747e2f3c203f8c294887fe400184ad48c02df008e1d69ad7f7d01809853a7ba2`
and the embedded `xaerolib-forge-1.20.1-1.7.1.jar` SHA-256
`ed0b37a56c21b7ae7e502697d0ec9ff4290c208ec3e9fdcf303585e58bc340d2`.
Exact Forge inventory reports `xaeroworldmap:main@1.0`. The separate
`xaerominimap:main` and `xaerolib:main` channels are not handled here.

`WorldMapMessageRegister.register` calls XaeroLib's `PacketHandlerForge`,
which uses Forge SimpleChannel / IndexedMessageCodec and explicitly marks
unidirectional messages PLAY_TO_CLIENT. Byte discriminators:

| ID | Direction | Body |
| --- | --- | --- |
| 0 | S→C | Level map properties: signed big-endian int32 map ID |
| 1 | Bidirectional PLAY | Compatibility version: signed big-endian int32 |
| 2 | S→C | Tracker update/removal: named NBT, `r` boolean and `i` UUID int-array; updates also carry `x,y,z` doubles and `d` dimension string |
| 3 | S→C | Tracker reset: empty body |
| 4 | S→C | Rules: named NBT booleans `cm`, `ncm` for cave mode |

`CommonEvents.onPlayerWorldJoin` sends #1, #4, and (if level properties
are usable) #0 without waiting for a client reply. `onPlayerLogIn` sends
#3 separately. The native graphical client's #1 consumer records the
server version and sends its independently compiled version (currently 3)
if it has a current map session. The native server handler stores the
received integer on player data. Our adapter is passive and sends no
reply: it does not claim a graphical map or activate optional features
that may depend on claiming the native client version. It projects
map ID, rules, remote version and a bounded, per-session tracker; it
does not send any action, render a map, expose coordinates to log events,
or alter enforced server rules.

`pack-xaero-network-golden.java` executes each original Xaero writer with
the exact local runtime classes, without booting or connecting to Forge.
The resulting six vectors prove both tracker body variants plus every
other registered discriminator, including a negative map ID. The manually
prefixed discriminator is independently verified in Forge's codec and the
registration bytecode. Corpus SHA-256:
`2bc71ecd05de851d56d83ec0db2805bf0a07e84e20f9e08415f75b1b3c1f57ca`.

```sh
node --test client/addons/pack-xaero-network.test.js
```
