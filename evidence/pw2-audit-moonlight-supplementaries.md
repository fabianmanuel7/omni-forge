# PW2 9.3.0: Moonlight and Supplementaries' initial PLAY notices

The stock Forge 47.4.20 [channel catalog](fixtures/pw2-native-channels.tsv)
marks both channels required, protocol 0. Their messages are play packets
sent by their respective stock Forge `PlayerLoggedInEvent` listeners. The
name `ClientBoundSendLoginPacket` does not make either a Forge LOGIN
query or a reason to send any response.

| Stock JAR | SHA-256 | Registered message |
| --- | --- | --- |
| `moonlight-1.20-2.16.39-forge.jar` | `b8488c5004906c8d16f764dd121eaf1c01c7ef614a3f8d6b029f05c9bbcd7754` | `moonlight:channel`, ID 4, PLAY_TO_CLIENT |
| `supplementaries-1.20-3.1.45-forge.jar` | `120608f1a43a63701ba24f42f3d3fe2baa9e846b22d2483a5c5b3614c4e3bdca` | `supplementaries:channel`, ID 2, PLAY_TO_CLIENT |

Stock disassembly (`javap -v -p -c`) of `MoonlightForge`,
`ServerEventsForge`, both `ClientBoundSendLoginPacket` classes and
`ClientReceivers` confirms the send sites and the body shapes:

- **Moonlight:** `onPlayerLoggedIn` calls the no-argument constructor
  and sends to the joining player. The original writer emits a zero-byte
  body. The client action checks a mod distribution notice locally.
- **Supplementaries:** `onPlayerLoggedIn` sends a UUID-to-username map to
  the joining player. Its original `FriendlyByteBuf.writeMap` writes a
  VarInt row count and, per row, a 16-byte UUID and a UTF-8 string with a
  VarInt byte length. The generated lambda references the stock default
  string writer and matching reader. The receiver assigns a GUI suggestion
  cache rather than sending a reply. This observer intentionally retains
  only the count, not a username, UUID, hash of private data or cache.

The JS observer rejects unknown versions, messages, noncanonical lengths,
duplicate UUIDs, malformed UTF-8, truncation, trailing bytes and frames
that exceed its local budgets. Those safeguards are not a claim that
the stock reader rejects exactly the same inputs.

The [detached probe](../tools/fixtures/pw2-post-login/Pw2MoonlightSupplementariesProbe.java)
compiles with Java 17 against the exact stock Forge runtime. It verifies
the native registrations, calls their stock writer and detached reader,
and checks initial synthetic vectors (empty, ASCII and UTF-8) without a
network, real usernames, player, world writes or original PLAY handler.
Run the disposable stock capture harness with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_NATIVE=1` before the native JS assertion:

```sh
OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-moonlight-supplementaries.test.js
```

Neither reader is installed in the normal profile, and the other
registrations (6 Moonlight and 33 Supplementaries) are not covered.
No player ingress, actual packet scheduling, gameplay or RAM is verified.
