# Prehistoric World 2 9.3.0: Forge tier synchronization

Target: Forge 47.4.20, specifically the stock universal JAR with SHA-256
`3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874`. This
is not the seven-tier fixture for another pack. Do not reuse that order.

The original `TierSortingRegistry.playerLoggedIn` calls `syncToPlayer`
on a server player. If the remote channel exists and the connection is
not in-memory, Forge creates its private SyncPacket from the current
sorted tiers mapped to their registered names. It sends that packet via
the PLAYER distributor. The registered codec uses discriminator zero on
PLAY_TO_CLIENT. The body is a VarInt count followed by ResourceLocations.
The client handler projects the names to registered tiers and sets global
client tier order; it does not send an acknowledgement. This is a call-site
finding, not an observed player join.

The opt-in fixture reads the actual post-start sorted list, verifies every
identity against the live Forge registry, and passes the corresponding
private packet through the original registered writer, registered reader,
and writer again. No event, packet send or mutable client handler is
invoked. Capture at the same stock startup as channel inventory. The
fixture emits `tier-sorting-native.bin` and `tier-sorting-native.tsv` when
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_TIER_SORTING_NATIVE=1` are set for the disposable stock runner.
The Java helper requires only the regular server/Forge Java 17 classpath.
The stock capture had 24 ordered registered tiers in 543 bytes; its frame
SHA-256 was `f7f11400a1eca8174b2c4d3bd08fc2f4a6b70e0c020e29b2b27e9f990ea9ac7c`.
A second stock boot produced the same 24 names in a different order in
543 bytes, SHA-256
`83673ece4051259de3845f91b28867e14b22c2591cc59e8c8beed2fbb3230ff9`.
The decoder rejects either frame when using the other boot's evidence.
Do not make either observed order a pack-wide constant.
The existing vanilla-only decoder rejects the original PW2 frame. The
scoped dispatcher test accepts the same bytes with an explicit local
decoder and emits only the tier observation, not a PLAY response.

Run the decoder and capture tests:

```sh
OMNI_PW2_TIER_SORTING_DIR=/path/to/pw2-stock-post-frames \
  node --test client/addons/pw2-tier-sorting.test.js client/pw2-tier-sorting-dispatch.test.js
```

Set `OMNI_PW2_TIER_SORTING_OTHER_DIR` to a second capture with a distinct
order to also exercise cross-boot rejection.
Without the first directory the native comparison is skipped, not counted as
a pass. JavaScript stores only the pinned, bounded order for its own
session; reset clears it. A caller must supply trusted local evidence:
consistency between a manifest and a payload does not authenticate a
server. This module neither implements tool/mining behavior nor declares
network compatibility or changes admission.

## Exact-pack live order

A fresh isolated stock native export produced 24 registered tiers in 543
bytes with frame SHA-256
`565d205eede78afeff6417ad0c5c392d268b54d8f1724fb705783b29d35c9630`.
The [source fixture](../../evidence/fixtures/pw2-tier-order-native.json)
retains that specific writer's order only to reconstruct and check its
bytes; the live reader pins the **set**, not the historical ranks. It
validates all 24 unique names and stores the newest order on the current
connection. This does not implement item harvesting, mining or damage.

In the exact loopback candidate, the decoder requires a matching Forge
tier ModList version and a validated PLAY login. Synthetic negotiated
PLAY tests exercised the actual dispatcher's resync, failure and teardown
paths. The server sends no reply-dependent transaction on this channel;
the receiver writes no packet. No stock PLAY delivery or world entry is
implied by these tests. The ordinary vanilla-tier decoder and the capture-
specific detached decoder remain separate. No mandatory channel coverage
count changes just because the tier reader was enabled.
