# PW2 9.3.0: Farmer's Delight PLAY sender

Stock Forge **47.4.20**, Farmer's Delight **1.3.4**. The original channel/packet TSVs list
`farmersdelight:main@1`, absence rejected, one message, discriminator 0, encoder and decoder
present, direction **unspecified in the registration**. That registration alone cannot establish
direction. The only installed direct references to the message/channel classes were four classes
in the pinned Farmer's Delight JAR; no matching literal was found in the pack's KubeJS scripts.
The census covered 582 outer/nested JARs and 111,631 class entries. It does not detect arbitrary
reflection or modifications outside this pack.

- Original `ModNetworking.register` uses the directionless `registerMessage` overload with
  `FlipSkilletMessage` and initial discriminator 0. Channel version predicates require exact 1.
- Original `KeybindEvents.preClientTick` checks the local player, active item use, a
  `SkilletItem`, zero `FlipTimeStamp` and explicit consumed key input before `sendToServer`.
  No other producer was found. `FlipSkilletMessage.handle` reads `getSender().getUseItem()`
  and mutates the server's skillet NBT only if the timestamp key is absent. No clientbound
  state, response, automatic keepalive, heat/recipe simulation, or local NBT mutation.
- The standalone original Java encoder and decoding constructor read/write no body. The
  independent native registration supplies the single unsigned discriminator, hence `00`.
  The standalone script invokes the native body codec, **not** a live server action.

The loopback stock profile's `liveFarmersDelight: true` installs an exclusive send-only
capability. Inbound data (even `00`), version drift and overlapping observers are rejected.
The diagnostic leaves the optional `onPw2FarmersActions` callback unset: **no sends**.
When explicitly supplied, controls additionally require the live per-connection item registry,
validated PLAY login and confirmed teleport, no observed open UI, a confirmed active hand from
this player's entity metadata (1.20.1 player metadata key 8, byte flags 1/2), and a matching
inventory item (main hand requires observed server-selected hotbar slot; offhand uses slot 45
of the player menu or raw inventory slot 40). Unknown IDs and pending timestamps are ineligible.
The item ID comes from this boot, not a committed numeric ID. The explicit zero-argument
`flipSkillet()` consumes one witnessed use; absent further evidence it cannot send a second
time. Respawn/menu changes invalidate hand state, disconnect revokes the action. This client
does not initiate vanilla cooking or claim receipt of inventory evidence in every server session.

Reproduce from the repository, using the unmodified extracted server pack, its JDK 17 and an
independently captured directory containing original Forge registry frames 1–4:

    bash client/addons/pw2-farmers-fixture.sh "$PACK" "$JAVA" | diff - client/addons/pw2-farmers.golden.txt
    python3 client/addons/pw2-farmers-direction.py "$PACK/mods" | diff - client/addons/pw2-farmers-direction.golden.txt
    OMNI_PW2_FARMERS_FRAMES="$FRAMES" node --test client/pw2-live-farmers-delight.test.js

The full session test consumes the native registry bytes, an in-memory protocol login and
controlled inventory/metadata observations. All writes are collected in-memory. This proves
the action gate and frame, not a successful real game login or gameplay on a live server.
