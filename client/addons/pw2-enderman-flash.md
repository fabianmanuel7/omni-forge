# Enderman Overhaul flash, exact PW2 9.3.0

Enderman Overhaul 1.0.4, Resourceful Lib 2.1.29, Forge 47.4.20. The fixture
script pins the SHA-256 of all three original artifacts and the mapped server
JAR. Stock native registration lists one indexed message, ID 1, on the
mandatory version-1 channel `endermanoverhaul:main`.

The original `NetworkHandler.init` explicitly passes `SERVER_TO_CLIENT` and
`ClientboundFlashScreenPacket.HANDLER`. Resourceful Lib's
`PacketChannelHelperImpl.registerChannel` initializes the index to zero;
`registerS2CPacket` increments before use and registers the original handler's
encoder and decoder. It calls Forge's overload without a direction argument.
This explains the native table’s “unspecified” direction without inferring
that the client normally sends this packet. `ModUtils` sends the flash
to an affected player. There is no client response. The mod-level packet ID
`endermanoverhaul:flash_screen` is not an additional string on the wire.

The original handler encodes zero body bytes, decodes to a new empty record,
and sets `FlashOverlay.shouldFlash = true`. Resourceful Lib invokes its S2C
callback only with a local player. OmniForge restricts this receive-only
handler to negotiated, validated PLAY. The headless projection is one boolean:
duplicate requests coalesce. It neither draws a flash nor mutates player hurt
or damage state. The original renderer only clears the latch on a render call
with a non-null local player, hurt time **exactly 5**, and a last damage source
whose causing entity is an EndEnderman. Lesser times and nonqualifying sources
do not clear it. Applying a wall-clock timeout or inferring a hit from the
message would be incorrect. With no renderer the bit can stay set, and is
discarded at disconnect so it cannot cross sessions. A direct class-pool name
scan of the 303 root and 279 embedded mod JARs (111,631 classes) found the
overlay class referenced only by itself, the registered packet handler and the
original Forge GUI subscriber. This checks direct references, not reflection.

Detached reproducible control:

```sh
bash client/addons/pw2-enderman-flash-fixture.sh "$PACK" "$JAVA17" > "$RESULT/vector"
OMNI_PW2_ENDERMAN_FLASH_VECTOR="$RESULT/vector" node --test client/addons/pw2-enderman-flash.test.js
```

The control binds the original methods to an isolated Forge indexed codec at
the independently captured discriminator, cross-reads/re-encodes all bytes,
and runs the original packet callback twice. It does not open a connection,
instantiate a real graphical client, render, or invoke the normal Forge S2C
player lookup. This alone is not evidence of a full PW2 world join.
