# Aquamirae scroll: passive PW2 9.3.0 receiver

The exact original Aquamirae 6.4.0 JAR
(`aquamirae-forge-1.20.1-6.4.0.jar`, SHA-256
`1a9c845ba2e1fe0bbf321a66453e26e62bb6b528849be2f8281db9f17a0c7aca`)
uses `aquamirae:main@1`. The captured Forge table has **one**
indexed message, ID 0, `com.obscuria.aquamirae.network.ScrollMessage`.
Registration does not declare a direction. The original sender does:
`ScrollEffects.effect()` sends to the affected `ServerPlayer` with
`PacketDistributor.PLAYER`. It sends no response request.

- The sender computes `(int)Math.round(7.0 * Math.random())` and sends
  the value **before** the server's switch with named cases 1–7. **Zero
  is also emitted.** The wire body is one big-endian Java int, hence
  five bytes with the indexed tag. The stock Java codec accepts every
  signed int; the PW2 provider accepts only the eight values the stock
  emitter can generate. Other fields, IDs, extra bytes, truncated
  packets and alternate encodings fail closed.
- `ScrollMessage.handler` queues `AquamiraeClient.scrollSound()`
  and marks the packet handled. The callback does not inspect the int:
  if a local player exists, it requests `AquamiraeSounds.EFFECT_MYSTERY`,
  the fixed `aquamirae:effect.mystery` event. The installed sound
  definition and its asset exist. In the isolated negotiated PLAY
  dispatcher we emit a metadata-only local-player sound request, once
  per receipt. We do not play audio, change the world, emulate the
  server's switch, use an item, run commands, or write a reply.
  Requests are not retained; closing a handler prevents reuse.
- A byte scan of 303 stock mod archives plus 279 embedded archives
  (111,631 classes and 153,847 script/JSON/config resources) for the
  literal channel ID and qualified class names found only the packet
  class and `ScrollEffects.class`. No match was found in 652 external
  config, scripts, defaultconfigs and kubejs files. This is not proof
  against reflection or arbitrary third-party pack extensions.

Independent controls from repository root:

```sh
bash client/addons/pw2-aquamirae-scroll-fixture.sh "$PACK" "$JAVA17" >"$OUT"
OMNI_PW2_AQUAMIRAE_SCROLL_VECTORS="$OUT" node --test client/addons/pw2-aquamirae-scroll.test.js
```

The standalone fixture installs the independently captured index on a
detached Forge IndexedMessageCodec using the original registered
writer, reader, and handler references, encodes, reads to exhaustion and
re-encodes each of the eight stock values and four outside-range controls.
It does **not** run the game handler, dispatch to a player, play audio,
or prove a headless world entry.
