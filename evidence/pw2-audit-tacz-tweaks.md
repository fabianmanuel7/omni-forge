# PW2 9.3.0: TaCZ Tweaks 2.15.0 early configuration

- Original JAR: `tacz-tweaks-2.15.0-all.jar`
- SHA-256: `74897daf7b8b8e3a585eaf3b41e17165e4a510c84418ec513235c9cebe1b0ec3`
- Forge 47.4.20, Minecraft 1.20.1, Java 17.
- Advertised protocol string: `tacztweaks:handshake@2.15` (major and minor, not the full mod version).

## Wire and direction

`NetworkHandler.registerLoginS2C` registers `ServerMessageSyncConfig` on
the Forge handshake `SimpleChannel`, with `LOGIN_TO_CLIENT`,
`.markAsLoginPacket()`, and **`.noResponse()`**. Its handler consumes the
config locally. The wrapper's login query ID is not part of this codec.
Do not send a plugin reply for this message or treat it as permission to
announce related play capabilities.

The original encoder writes a Forge discriminator, a signed 32-bit big
endian byte length, then the registered synchronized config entries in
insertion order. `Config` delegates recursively to
`SyncableEntryAddable.DefaultImpls.encode`; there is no field count, field
name, JSON or NBT in the payload. Its real login handler sets the
synchronized config flag and applies local override values; it may notify
the original game's local item state if a local player is present.

## Scope

The parser validates the exact captured schema, rejects oversized frames,
changes to the discriminator, inconsistent lengths, noncanonical values,
and trailing data. It can submit an immutable snapshot to an explicit local
application sink and returns no response. The narrow decoder does not model
gameplay or client UI, does not execute custom formulas, and is not installed
in any profile. Nonempty formula strings are rejected, not interpreted,
persisted, logged, or silently treated as stock. Session acceptance remains
unverified; the separate `tacztweaks:channel` play channel is not implemented
by this adapter.

## Writer evidence

The disposable stock Forge server started and shut down cleanly without
any account or player connection. The Forge queue held exactly one Tweaks
handshake frame: **443 bytes**, discriminator `0`, length `438`
(`00 00 01 b6`), response required `false`.
SHA-256: `4e7b251931d0486e2839c4cb004dd13fc83b9f2a0a548b71d715ac9cb449f581`.

The probe independently called the real writer for each of the 93
config leaves on the same server. Their concatenated bytes match the
frame body exactly, and decoding matches their names, types and values.
The stock frame contains 26 single-byte booleans, one VarInt-counted
list of UTF-8 resource keys, and 22 tuples of two big-endian doubles
and an empty UTF-8 formula. The parser also accepts compatible changes
to those scalar settings, rather than gating on the captured SHA-256.

The [golden fixture](fixtures/pw2-stock-early-login.json) includes the
two original frames and the separate TaCZ acknowledgement writer sample.
To reproduce, copy [the Java probe](../client/addons/pw2-tacz-tweaks-encoder.java)
to `Pw2TweaksProbe.java`, compile using Java 17 with the original Forge
47.4.20 server JAR first on the classpath followed by the stock libraries,
and package the class files with a JavaFML `META-INF/mods.toml` specifying
`modId="omni_pw2_tweaks_probe"`, `version="1"` and `loaderVersion="[47,)"`.
Add the probe JAR only to a fresh, disposable stock PW2 9.3.0 server.
Use the approved test EULA, configure literal loopback for both Minecraft
and Voice Chat, leave online mode, secure profiles and both whitelist
options enabled, disable RCON and use the fixture world name
`pw2-tweaks-probe`. Start and stop the server normally; do not connect a
client. The probe uses the original serializers in that process and
writes one local TSV atomically. It refuses non-stock Tweaks data; do not
run it on an existing world or share a production configuration.
