# PW2 9.3.0: Kambrik diagnostic channel

The installed `Kambrik-6.1.1+1.20.1-forge.jar` (SHA-256
`37d0c2b03a1f3aacb30498d67c35adaca99dc9ecd30f66f383016f4cbc85be8e`)
and captured [SimpleChannel table](../../evidence/fixtures/pw2-native-channels.tsv)
agree on `kambrik:test_msg@1`. Absence is rejected. The [stock indexed
table](../../evidence/fixtures/pw2-native-packets-1.tsv) has just ID **1**;
its Forge direction field is unspecified, not evidence of two-way traffic.

- `KambrikModForge` registers the generated `TestMsg.Companion.serializer()`
  against the client link for `kambrik:test_msg`. The Forge bridge's
  `registerClientMessage` sets up ID 1 and the original
  `ForgeClientMsgWrapper`. Its reader and writer call the link's kotlinx
  JSON reader and writer and Minecraft's no-argument-limit UTF-8 string
  methods (`m_130277_` / `m_130070_`). The schema is one required string
  field named `msg`. The bound on the entire JSON string is 32,767 Java
  UTF-16 code units, at most 98,301 encoded UTF-8 bytes.
- The mod's `KambrikCommands` constructs `TestMsg("net send here")` and calls
  `sendToClient(source.playerOrThrow)`. The wrapper queues
  `TestMsg.onClientReceived`, marks the event handled, and sends nothing.
  The handler prints a single diagnostic locally. This is **not** a remote
  command, interactive prompt or chat message.
- OmniForge emits a local diagnostic containing only the decoded text's
  length. No untrusted text goes into logs or network output, and nothing
  is retained after that call. Each receiver closes on disconnect. It rejects
  unexpected indices, noncanonical lengths, invalid UTF-8, duplicate or
  unexpected keys, wrong value types and trailing bytes before reporting.
- The standalone Java fixture exercises the original generated serializer,
  stock default link configuration, native wrapper writer/reader/writer and
  real FriendlyByteBuf. Its four inputs are the mod's debug command literal
  and three synthetic boundary/escaping examples. The discriminator is
  independently taken from the stock indexed table; the probe neither
  registers a channel nor runs a server, command, login or world. Its output
  is **not** a capture of a live PLAY delivery.

From the repo root, with the original extracted pack and Java 17 installed:

```sh
bash client/addons/pw2-kambrik-test-fixture.sh /path/to/PW2 /path/to/java > /tmp/kambrik-vectors
OMNI_PW2_KAMBRIK_VECTORS=/tmp/kambrik-vectors node --test client/addons/pw2-kambrik-test.test.js
```
