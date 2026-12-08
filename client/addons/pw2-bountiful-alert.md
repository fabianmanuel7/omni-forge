# PW2 9.3.0: headless Bountiful completion alert

Implements **only** required `bountiful:play_sound_on_client@1`.
The native channel table rejects an absent remote, lists exactly one Forge
discriminator (1) and leaves the transport direction unspecified. Bountiful's
`bridge.BountifulSharedApi` registers `OnBountyComplete` and its generated
serializer with `registerClientMessage`, not the server-message variant.

## Exact scope

* In the stock Bountiful JAR, `BountyData.checkForCompletionAndAlert`
  constructs `OnBountyComplete(SoundEvents.f_11871_, 1.0F, 1.0F)` and sends
  to that ServerPlayer on transition to complete. The supplied sound event is
  `minecraft:entity.experience_orb.pickup`. No generic audio player is needed.
* Kambrik 6.1.1's `SoundEventRefSerializer` uses the sound event registry. Its
  original writer serializes the resource key as a **string**, and its reader
  resolves that string via the registry. Bountiful's kotlinx serializer adds
  the required numeric float fields `volume` and `pitch`; the Forge wrapper
  wraps JSON text in a FriendlyByteBuf UTF string. This headless receiver
  recognizes the one original producer's bytes, not every payload that the
  generic codec could represent. Unknown data fail closed **before** reporting.
* Original `onClientReceived` requires a **nonnull local player**. The exact
  `runLocally` branches skip **both** the sound and the toast when a screen
  is open **or** `showCompletionToast` is false. On the supported path the
  original requests one sound and one PERIODIC_NOTIFICATION with literal
  title “Bounty Complete!” and body “Turn in at a Bounty Board!”.
  This isolated, server-validated PLAY client has no UI or open screen;
  PW2's stock `config/bountiful/bountiful.json` sets `showCompletionToast`
  to true (SHA-256
  `d9d47ef737d069382da1d2bb2b16d52a0f27401fd5c0992a62b7e601b0e0eeea`).
  No claim is made for other client settings/profiles.
* Report only the **fixed request**, not actual sound or a rendered toast.
  No GUI, audio, external action, retained sound history, or client write.
  A new session gets a fresh handler. Disconnect permanently closes the old one.

## Original code verification

```sh
bash client/addons/pw2-bountiful-alert-fixture.sh "$PACK" "$JAVA17" > "$RESULT/alert-vectors"
OMNI_PW2_BOUNTIFUL_ALERT_VECTORS="$RESULT/alert-vectors" node --test client/addons/pw2-bountiful-alert.test.js
```

The standalone fixture pins the Bountiful, Kambrik, Kotlin, Forge and vanilla
SRG JARs. It boots the vanilla registry without starting a server, builds the
same link, prepends ID 1 from the separate, runtime Forge index, and checks
the original wrapper's writer → reader → writer with cursor exhaustion.
Four vectors: exact producer, alternate registered sound, alternate volume,
alternate pitch. The latter three are valid to the native codec but
intentionally rejected by the JS receiver.
Alternatively, a fixture mod in a disposable stock Forge boot may invoke
`omniforge.fixture.Pw2BountifulAlertProbe.captureLoaded()` after startup; this
path uses the **real registered link and SimpleChannel writer**, including its
discriminator, before calling the native reader and rewriter. Neither path
invokes a client handler, connects a player, plays audio or emits a packet.
The native vectors and synthetic dispatch do not by themselves prove login.

The pinned standalone original produced the checked-in
`pw2-bountiful-alert-vectors.txt` (SHA-256
`f90d7d0fc9cec9efcbbbaacfd5c0825a28f48ac82fb530887fbf148d2f27d9f0`).
The completion frame starts `01 50`; the Node suite replays the saved native
output by default, or a fresh capture when the environment path is provided.
