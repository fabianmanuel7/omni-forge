# PW2 9.3.0 / Forge 47.4.20: OpenContainer envelope (detached)

This is an inspection tool, not a PLAY handler. It never creates a screen,
calls a menu factory, retains a title/payload, sends a packet or advertises
a capability. Resolving a menu type does not establish that its factory
exists on this client or that the menu ever opened.

The original Forge network initialization registers
`PlayMessages.OpenContainer` as index 1 on `fml:play` (its builder has no
explicit direction; the original NetworkHooks sender uses PLAY_TO_CLIENT).
Original wire order: one indexed discriminator, VarInt **type, window**,
serialized Component, length-prefixed private menu bytes. This differs
from vanilla OpenScreen's window/type order. The private bytes have no
universal schema. The native constructor for production takes a MenuType
and resolves it through the runtime registry. The detached Java oracle
instead uses the original private numeric constructor with synthetic IDs.

**Length trap:** NetworkHooks.openScreen first length-prefixes the
additional data and rejects that *prefixed* buffer above 32,600 bytes.
The native writer consumes this prefix and emits a fresh one. The original
decoder separately accepts up to 32,600 **raw** bytes, then exposes only
the raw data, without a prefix. Re-encoding that buffer as-is is incorrect.
The largest extra payload the checked sender can send is **32,597** bytes.
The oracle restores the consumed prefix and verifies every full frame
with the original Forge writer, decoder and writer again (not dispatch).

The observer takes a per-connection owner and independently checks the
accepted 257-name menu snapshot with the existing PW2 installer; no hardcoded
numeric menu mapping is used. The caller must ensure that the snapshot and
frame came from that connection, in order and in PLAY. The supported subset
is windows 1–100 and canonical single-property literal/translation titles
up to 2,048 UTF-8 bytes. Styled/interactive, noncanonical and unrecognized
titles fail closed. Private data is counted and hashed without interpretation.
A returned digest is evidence only of bytes, not of inventory or title effects.
Chunk, player, UI and mod-specific menu state are intentionally out of scope.

Six synthetic vectors use the pinned **original** Forge classes including
IndexedMessageCodec and FriendlyByteBuf in a standalone Java 17 process.
They cover literal emoji and translatable titles, one- and two-byte menu
IDs, and raw payload lengths 0, 1, 127, 128, 16,383 and 32,597. No world,
client, socket, native menu factory or account is involved. Locally:

```sh
set -o pipefail
bash client/addons/pw2-open-container-fixture.sh /path/to/stock-pack /path/to/java17 \
    | cmp - evidence/fixtures/pw2-forge-open-container-vectors.txt
node --test client/pw2-open-container-envelope.test.js
```

A real application would also need the same-connection inventory, the actual
menu-specific additional-data decoder and original screen/factory semantics.
No channel or login result should be inferred from this proof.
