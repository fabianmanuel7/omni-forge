# Disenchanting Table 5.0.2: placed recipient and physical block update

The earlier two packet codec specimens used a level-less table. This extra gated witness addresses a different question: does the same signed packed position refer to a usable original inventory **after the block at that address changes**?

The fixture runs only inside the temp stock loopback exporter, with its test level name and no players. Using air above the spawn chunk, it inspects one position in five successive states: air, placed original table, stone, recreated original table, and restored air. The occupied phases verify the registered original block entity type, exact Level object, position and new object identity; replacing it must mark the old entity removed. The other phases have a null block-entity lookup, not just a missing ID in a packet cache. A finally block restores the original empty air position. No actual player or tracking packet is required or sent. The two temporary inventories are emptied before the blocks are replaced.

At each state the original `ClientboundBlockUpdatePacket(level, pos)` is written and read back; the decoded `BlockState` must be the same canonical object and its numeric ID must round trip through the actual static block state palette. The exact same Disenchanting Table ID 2 indexed frame is read in each phase. It has one named input coordinate and three original Forge slots: iron pickaxe with a controlled integer NBT marker, Create andesite alloy with a second synthetic integer marker, empty. Only if that address currently resolves to the original table does the fixture invoke original `setInventory`. It compares each resulting item's identity, count and compound to a separately constructed stack after its actual `readShareTag`, using the original item-specific `isDamageable / shouldOverrideMultiplayerNbt / getShareTag` writer rule. This validates those two items, not arbitrary modded share-tag overrides. Not a connected ClientLevel or a player-initiated table update.

## Reproduce

Use the established `tools/real-pw2-post-login.sh` in a disposable stock fixture. Add `OMNI_PW2_DISENCHANT_PLACED=1` and its runner prerequisites; optionally include `OMNI_PW2_ITEM_POTION=1` with registry frames to get the separate same-boot 17,064-entry item authority. No extra mod jars are needed on the Java compile classpath. Then:

```sh
OMNI_PW2_DISENCHANT_PLACED_DIR=/path/to/pw2-stock-post-frames \
  node --test tools/pw2-disenchant-placed.test.js
```

Native `disenchant-placed.tsv` holds original single-block update bodies and the original ID 2 frame from this one disposable run. The JS replay independently decodes both, checks the same position at all five steps, validates state ID reuse only for the same block, reads the two original stack identities/counts/NBT and distinguishes an actual replacement from same-state repetition. If the separate same-boot item table is not supplied the replay explicitly uses the two native same-run `Item.getId` records, not an independent 17,064-item census. No live channel is enabled. Future integration still needs ordered chunk loads, unloads, batched section changes, a *connected* session's block-state authority and supported share-tag semantics; off-screen packets must not turn unknown state into fictional absence.
