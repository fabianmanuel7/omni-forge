# Prehistoric World 2 9.3.0: MezzConfig ID 0

The exact MezzConfig 0.7.1 Forge JAR is `mezz_config-1.20.1-forge-0.7.1.jar`
(SHA-256 `e7321d592293a09461f3a7dbc19d46f790c7ada63931e6f986cede87dbcbea1c`).
Its v2 `mezz_config:server_config` SimpleChannel registers
`ServerIdentityPayload` (ID 0) and `ServerConfigSyncChunkPayload` (ID 1)
with PLAY_TO_CLIENT direction in Forge 47.4.20.

The original stock call site passes the logged-in server player through
`ConfigForge`, `MinecraftConfigRuntime` and `ServerConfigRuntime`. When
the world has an identity and the client channel exists, its original
sender sends identity, then sends any synchronized schemas. This is
a bytecode finding, not observed traffic from a login. ID 0 is exactly
one discriminator byte plus a Minecraft UUID (big-endian most-significant
and least-significant 64-bit parts). The stock receiver applies only the
first identity, warns on a conflicting later value and sends no reply.

The detached Java fixture obtains the original registered encoder and
decoder from the initialized stock channel. It checks both bindings and
round-trips three specific synthetic UUIDs without invoking either live
handler, without reading the world's actual UUID, and without writing a
configuration. Capture with stock channel inventory from the same boot
using `OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_MEZZ_CONFIG_NATIVE=1` in the disposable stock capture harness.
No extra JAR classpath is needed.
Capture creates `mezz-config-native-manifest.tsv` and `mezz-id-*.bin`.
Run:

```sh
OMNI_PW2_MEZZ_CONFIG_NATIVE_DIR=/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-mezz-config.test.js
```

JavaScript validates fixed-size framing and records only presence; it
does not copy, hash, log or retain a real identity. Later well-framed
identity messages are indistinguishable in this projection and don't
change the flag. Disconnect clears the flag and closes the session.
ID 1 is deliberately unsupported: handling ID 0 does not confer support
for the complete channel and does not modify admission or auth.
