# Prehistoric World 2: TaCZ entity-data login mapping

Scope: Prehistoric World 2 **9.3.0**, Forge **47.4.20**. The local stock
`tacz-forge-1.20.1-1.2.0-hotfix.jar` SHA-256 is
`6b26506e73cfbc8ad56c39d4da09b9463dfa7e23b8b13389b80354e526548f5d`.
Forge reports `tacz:handshake@1.0.14`; the captured queue describes this
packet as requiring a response. Its separate `tacz:network` play channel
is not implemented by this adapter.

## Checked contract

`NetworkHandler.register()` installs the discriminator-1 `Acknowledge`
codec before discriminator-2 `ServerMessageSyncedEntityDataMapping`.
The latter writes a signed 32-bit big-endian row count, then the class
resource location, key resource location and assigned nonnegative VarInt
for each row. The Forge wrapper/request identifies the login transaction;
there is no extra login index in the TaCZ payload.

Stock `SyncedEntityData.updateMappings` resolves the received class and
data keys through its local registry and installs a map keyed by server
IDs for later decoding. An unknown key closes the connection. For this
exact pack, the nine known keys share `minecraft:living_entity` and IDs
0 through 8. Their types come from the local TaCZ registration, not from
a type tag transmitted by the server:

| Key in namespace `tacz` | Registered wire type |
| --- | --- |
| `shoot_cool_down` | long |
| `melee_cool_down` | long |
| `reload_state` | TaCZ `ModSerializers.RELOAD_STATE` |
| `aiming_progress` | float |
| `draw_cool_down` | long |
| `is_aiming` | boolean |
| `sprint_time` | float |
| `is_bolting` | boolean |
| `throwable_using` | integer |

The projection accepts only the known 400-byte structure and all nine
distinct keys and IDs. It checks class/key names against raw bytes and
keeps the received ID ordering in one private nine-byte typed array.
It retains no packet or arbitrary strings. The inactive per-session
candidate commits the validated projection atomically before returning
an ACK. A malformed frame or repeated install returns no reply.

## Verification

Recorded in a disposable loopback boot of the 303 stock mods plus
the [test-only writer probe](../client/addons/pw2-tacz-tweaks-encoder.java).
The probe invoked Forge's registered server-side login suppliers for the
original frame, and the original TaCZ Forge channel encoder for ACK.
It did not connect a client or authenticate an account. The 400-byte mapping
in this run had SHA-256
`39aeba34ae4504d9f544e3922b2900617d2353d6c2259ad15f391bbd536542eb`, and
the registered ACK encoder returned the single byte `01`. Row order can
vary; neither this observed order nor its hash is a client acceptance gate.
The server stopped normally and saved its dimensions.

The test replays the captured mapping through the early Forge dispatcher
and compares its response with the original Java encoder. Separate tests
cover changed row order and wire assignments, malformed data, duplicate
keys and IDs, and independent installation across sessions:

```sh
node --test client/addons/pw2-tacz-entity-sync.test.js
```

Nothing in the default client imports or enables this candidate. This
validates only mapping and the response encoding; it does not decode
TaCZ play packets, run mod mechanics, prove login, or quantify whole
client memory. The stock login, whitelist and secure profile checks
remain out of scope and unchanged.
