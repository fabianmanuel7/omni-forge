# Prehistoric World 2 9.3.0: native Forge channel registrations and Bagus Lib

The dedicated server runs the exact 303 stock JARs (Forge 47.4.20)
plus a disposable observer. It binds to loopback, keeps ordinary online
authentication, secure profiles and the whitelist, and never accepts a test
player. The observer reads native registration metadata. It doesn't invoke
a listener, registered game handler, or packet reader, and does not send a
packet. A separate fixture calls selected original Bagus Lib writers with
synthetic values, also without a connection.

## What the catalog says

Each channel is matched to the original Forge STATUS protocol version and
the server's outcome for a missing remote channel. For SimpleChannel, the
catalog describes the effective inbound lookup by one-byte wire
discriminator, including the original Java registration ID, message class,
declared direction, and whether a reader and writer were registered.
Directions omitted by the mod stay unspecified. Presence in the catalog
does not imply the message was sent, received or implemented. A registered
channel without an observed SimpleChannel may use an event channel or
another transport; it must not be counted as empty or complete. A few
internal channels are registered even when not in the saved STATUS.

Two independent stock boots produced byte-identical catalogs, recovering all **93** mandatory channels and their
**844** indexed IDs (837 distinct classes). Of those, 235 explicitly declare PLAY to client, 186
PLAY to server, one LOGIN to client, and 422 are unspecified. Four of the
93 have an observed SimpleChannel with an empty indexed map. No STATUS
row changed; the three extra registrations were internal Forge channels.
The raw TSVs are checked in as `fixtures/pw2-native-channels.tsv` and
`fixtures/pw2-native-packets-{0,1,2,3}.tsv`; concatenate packet shards in
numeric order to recover the exact native bytes.

## Bagus Lib 5.6.1

The adapters project original PLAY writers for IDs 0, 2, 4, 5, 6, 7,
8, 9 and 10. This covers the camera, dialog and animation structures
without UI rendering, transmission or profile activation. Stock Java code
sends IDs 1 and 3 from the client to the server; the registration itself
omits directions. The ID 6 writer was exercised with an empty stack, a
named iron pickaxe and Create andesite alloy. The item IDs were resolved
from the original Forge item snapshot of that very boot. The adapter
checks structural NBT bounds, keeps only its byte count, and requires a
caller-provided authority for current-session IDs. There is no published
runtime ItemStack installer or Bagus capability advertisement.

## Reproduce in the authorized local lab

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1 OMNI_PW2_BAGUS_PLAY=1 \
  OMNI_PW2_REGISTRY_FRAMES=1 OMNI_PW2_BAGUS_ITEM_DIALOG=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
node tools/pw2-channel-inventory.js RUN/pw2-stock-post-frames/{channel-inventory,channel-packets}.tsv
OMNI_PW2_BAGUS_PLAY_DIR=RUN/pw2-stock-post-frames \
  OMNI_PW2_BAGUS_ITEM_DIALOG_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-bagus-{play,item-dialog}.test.js tools/pw2-channel-inventory.test.js
```

No authenticated join, spawn, reconnect, or RAM in play is verified here.

Hashes, counts and sample sizes are in [the recheck](pw2-channel-inventory-recheck.json).
