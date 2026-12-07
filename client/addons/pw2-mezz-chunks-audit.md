# Prehistoric World 2 9.3.0: MezzConfig ID 1

On the Forge server, MezzConfig 0.7.1 calls its server synchronization census
on each authorized player join, after sending the identity (ID 0). An active
schema can generate a config snapshot on join and on later changes. ID 1
uses PLAY_TO_CLIENT, with no reply. This is based on the original sender
code and detached captures, not on observing a player join.

The only active mod that refers directly to the public MezzConfig classes
outside the library is JEI 15.75.0.244 (SHA-256
`55bcbee33cae77741b98f5a62a9e2085bf12a76565f0b4d035cab635fd01445c`).
Forge's JEI entry point registers the server config. The stock schema
prepares each boolean as a string through `ConfigFileValueAdapter`;
its scalar alphabet leaves the underlying `BooleanSerializer` output
`true` and `false` unchanged. The probe invokes
the real, read-only `ConfigManager.getServerSynchronizations()` and requires
exactly one `SERVER` schema, `jei/jei-server.ini`, with three
`BooleanSerializer` fields under `permissions`. It inspects schema names
and serializer types, never asks for current config values or calls the
join sender. The ID 0 audit separately records the exact MezzConfig JAR.

The two inputs are synthetic boolean combinations encoded by the original
BooleanSerializer, original schema codec and the original MZCF chunker
using artificial IDs. The original reassembler and schema reader return
the data, and the original registered Forge codec produces, reads and
rewrites each packet. No player or network connection, real server identity,
live handler, or settings change is involved. The probe does not read or
write configuration files; normal disposable server startup is unchanged.

The wire consists of discriminator `1`, a VarInt-sized byte array, a
25-byte MZCF v1 header with a positive signed big-endian i64 message ID,
zero-based index, chunk count and total body size, then the schema body.
The schema body consists of two i32-sized UTF-8 strings, an i32 field
count, and repeated i32-sized UTF-8 triples (category, field, value).
The general MezzConfig transport can reassemble multiple chunks; the
stock schema observed here always fits one packet. This deliberately
narrow observer rejects fragments, other schemas, duplicate/foreign
fields, malformed UTF-8 and values other than canonical booleans. It
keeps only a session flag, never acts on permissions, and clears at
disconnect. The separate detached startup observer verifies identity before
the first schema and clears both flags on disconnect. Neither observer is
installed in normal connection admission.

Reproduce after a fresh disposable stock boot with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_MEZZ_CONFIG_NATIVE=1 OMNI_PW2_MEZZ_CHUNKS_NATIVE=1`:

```sh
OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR=/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-mezz-chunks.test.js client/pw2-mezz-startup-dispatch.test.js
```
