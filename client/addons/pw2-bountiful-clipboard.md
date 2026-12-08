# PW2 Bountiful clipboard (headless)

Scope is only `bountiful:clipboard_copy@1`, not other Bountiful channels or
the machine's clipboard. The original PW2 Forge table has **one** indexed
entry (ID 1, ClipboardCopy), and the channel rejects an absent remote
version. Its Forge table lists the direction as unspecified: the actual
subscription, subtype, original sender, and client receiver establish S2C.

- Bountiful 6.0.4 Forge SHA-256:
  `ba171d8cf146faa138563b4b7114742e1589fc444fce7503a1779eb80a8a4765`.
  `BountifulSharedApi` registers `ClipboardCopy.Companion.serializer()` and
  the resource ID with `KambrikMessageApi.registerClientMessage`.
  `BountifulCommands` constructs ClipboardCopy and calls sendToClient on
  the invoking server player. Neither the message nor the wrapper replies.
- Exact Kambrik 6.1.1:
  `37d0c2b03a1f3aacb30498d67c35adaca99dc9ecd30f66f383016f4cbc85be8e`.
  The original wrapper serializes via Kotlin to FriendlyByteBuf's UTF string.
  The stock serializer writes one mandatory string, `text`. Strict decoding
  checks tag, canonical exact frame length, UTF-8, Java UTF-16 length and
  complete one-property object. Unknown/duplicate properties, invalid data,
  and extra bytes leave the previous value unchanged.
- The mod's onClientReceived logs and calls KeyboardHandler.setClipboard.
  **Do not log remote text or call the OS.** In the 1.20.1 vanilla client,
  `KeyboardHandler.setClipboard` returns on an empty String; ClipboardManager
  encodes nonempty Java strings as UTF-8, appends a NUL, and passes the
  buffer to GLFW. A headless bounded per-session buffer represents that
  NUL-terminated input: writes replace, empty requests preserve the previous
  value, embedded NUL ends the visible prefix and unpaired UTF-16 surrogates
  become '?' as in Java UTF-8 encoding. Stored bytes are overwritten on
  replacement/disconnect. Events include a changed/request flag, never text.
  No claim is made about changes to a real window/desktop.

Verified via disassembly of `enm.a(String)` and `egy.a(long,String)` from the
official [1.20.1 manifest](https://piston-meta.mojang.com/v1/packages/5882f1572119baa4ff59296580541fc6ad60c8fc/1.20.1.json):
client JAR SHA-1 `0c3ec587af28e5a785c0b4a7b8a30f9a8f78f838` and
mappings SHA-1 `6c48521eed01fe2e8ecdadbd5ae348415f3c47da`.
Neither is redistributed. This inspection does not constitute a live player login.

To repeat the original message codec check without any world or clipboard:
```sh
bash client/addons/pw2-bountiful-clipboard-fixture.sh "$PACK" "$JAVA17" > "$RESULT/clipboard-vectors"
OMNI_PW2_BOUNTIFUL_VECTORS="$RESULT/clipboard-vectors" node --test client/addons/pw2-bountiful-clipboard.test.js
```
The original writer → reader → writer check compares equal bytes and cursor
exhaustion for four synthetic, non-user messages before the JS cross-read.
