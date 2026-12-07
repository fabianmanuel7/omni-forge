# PW2 9.3.0: Backpacked 3.0.9 catalog handshake

- Original JAR: `backpacked-forge-1.20.1-3.0.9.jar`
- SHA-256: `2b9b07d873fc3a913e6f259cd0e85c45999e1f1c03927a7202fbd4f7fb185d14`
- Minecraft 1.20.1, Forge 47.4.20, Framework 0.8.0.
- Advertised channel: `backpacked:play@1`. The name is also used for play,
  but the catalog on this route is explicitly registered as a handshake.

## Original consumer and wire contract

`Network` registers 26 separate play messages and one handshake using
`BackpackManager.getSyncMessage()`. The latter creates a
`MessageSyncBackpacks`. Its encoder writes a VarInt row count followed by
each `Backpack.write` payload: one ResourceLocation and two booleans for
challenge presence and the sender's error flag. The error flag does not
become a property of the copied `ClientBackpack`: that copy reconstructs the
translation key and model resource IDs from the ID and retains the challenge
presence marker. The real `MessageSyncBackpacks.handle` hands the rows to
`ClientRegistry.updateBackpacks` and waits for that operation before sending
a `HandshakeMessage.Acknowledge`.

The stock Backpacked JAR contains 15 matching resource definitions. This
profile validates that exact set in any order using ASCII equality and
canonical wire booleans. It retains only flags indexed by the static ID
table and derives model names on lookup. The sender's error bit is separate
diagnostic metadata; challenge presence does not grant any unlock. The
candidate publishes an immutable session-local catalog only after every
row has validated. A bad frame or duplicate installation does not alter the
session or produce a response.

This is a **login-only candidate**, not a play handler. It remains
unregistered. It does not implement play, models, inventory actions, player
challenges, or authentication. It cannot satisfy PW2's status policy or
prove a full server login.

One known remaining step is budgeting the play-side
`MessageSyncUnlockTracker`: `UnlockManager` sends it at login, respawn and
dimension changes when the player has a tracker. It is a separate packet
and must not be inferred from the catalog's challenge marker.

## Reproducing with the original writers

Use `tools/real-pw2-post-login.sh` on a disposable copy of the exact stock
pack, Java 17, and an already accepted test EULA. The probe reads Forge's
login queue and encodes the acknowledgment through Backpacked's original
registered channel. No player identity, login, or packet exchange is
involved. The shared
[fixture](fixtures/pw2-stock-post-login.json) keeps only the stock catalog,
its hash, the encoder's acknowledgment, and Framework's separate
configuration summaries.

The original writer yielded a 360-byte frame with discriminator 28 and
SHA-256 `8e98680b02c00f3456c0604add7e91ca19dce3377d42f04ec0c342e1f1d60a1e`.
The original registered acknowledgment encoder yielded the single byte
`1b` (27). The decoder confirmed 15 IDs, 12 challenge markers, and zero
diagnostic errors before the candidate produced the matching response.
