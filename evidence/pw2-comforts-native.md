# PW2 9.3.0: Comforts stock registration and gameplay receive probes

Comforts `6.4.0+1.20.1` (JAR SHA-256
`56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c`)
registers exactly two indexed messages on `comforts:main@1` in the stock
Forge 47.4.20 catalog. Neither has an explicit direction or login index.
The channel rejects absence, regardless of whether any packet happens to
be sent during a particular connection. SpectreLib is a separate channel.

## Send path, not a startup notice

The original `ComfortsForgeNetwork.setup()` registers both message
readers and writers. `SleepingBagItem.useOn` can reach
`lambda$useOn$2` from the auto-use/sleep branch (when the user is a
server-side player). The lambda calls the superclass placement method and
only sends after that result consumes the action: PlaceBag first, then
AutoSleep for the resulting bed position. `ForgeSleepEvents` uses
`PacketDistributor.PLAYER` for both calls, so both actual sends are
clientbound **PLAY**, not LOGIN. No login or spawn invocation is evidenced
by these call sites. A static class-byte scan across the 303 top-level
JARs found the two message types and send-method references only in six
classes belonging to Comforts; this is not a proof about reflection,
nested code or scripted gameplay. On receive the original mod mutates local sleep
capability or performs replica placement; neither callback emits a response.
The headless observer does not perform either callback.

| ID | Native class | Layout |
| --- | --- | --- |
| 0 | `SPacketAutoSleep` | One discriminator byte, i32 entity ID, packed BlockPos |
| 1 | `SPacketPlaceBag` | One discriminator byte, i32 entity ID, hand VarInt, 3×float32 absolute hit position, direction VarInt, packed BlockPos, boolean |

The probe uses the live registered SimpleChannel and registered decoder
with four detached synthetic specimens. The original writer → reader →
writer round trip compares every field and both framed byte sequences;
no gameplay handler, player, socket or world is involved. The prior
Forge 47.4.10 and independent writer observations remain available in
[the existing docs](pw2-audit-polymorph-comforts.md). The JS tests compare
the four exact projections, every truncated prefix, trailing data and
dispatch without replies. Nothing here authorizes or implements a
real login or changes normal client policy.

## Reproduction

Use the disposable stock capture runner with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_COMFORTS_NATIVE=1`. Then run:

```sh
OMNI_PW2_COMFORTS_NATIVE_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-comforts-native.test.js
```

The optional exact-runtime tests require native outputs; no evidence is
claimed for a skipped test. The binary samples contain only synthetic
inputs and can remain local.
