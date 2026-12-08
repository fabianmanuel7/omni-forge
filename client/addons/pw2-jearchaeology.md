# PW2 JEArchaeology display catalogs

Scope: Prehistoric World 2 9.3.0, Forge 47.4.20, original
`jearchaeology-1.20.1-1.0.4.jar` SHA-256
`3bfd4ddafe151ba57e9085155c20b76f95d4bd964ac5d8d83c669085b2508860`.
The exact loaded channel table has `jearchaeology:jea@1`, accepts neither an
absent version nor another version, and has exactly two PLAY-to-client
indices: 1 `SnifferDataMessage`, 2 `BrushingDataMessage`.

## Original producer and receiver

`JEArchaeology.onDatapackSync` constructs the two messages on player join
(`PacketDistributor.PLAYER`) and reload (`PacketDistributor.ALL`). On initial
join, patched Forge's `PlayerList` sends the vanilla PLAY login packet before
posting `OnDatapackSyncEvent`, and sends the initial recipe/tag packets after
posting it. The two handlers call the corresponding
`SniffRecipeCategory.setRecipes` or `BrushRecipeCategory.setRecipes` and mark
the packet handled. These setters replace category lists; they don't reply,
open a menu, touch a tracked entity, or edit gameplay recipes. The headless
session mirrors the read-only lists, not JEI rendering.

A literal class/channel census across the 303 top-level and 279 bundled
JARs checked 111,631 class files, 153,847 script/config resources and 652
external config/script files. Only the two original messages, their
enclosing class, the registration and the original mod class matched.
This checks the stock direct paths, not possible reflection in other packs.

The original wrapper writes a signed big-endian 32-bit list length followed
by recipe resource ID and the actual recipe body. The loot ingredient
contains an ordinary expanded `Ingredient.of(ItemStack[])`, then the
serializer writes a big-endian double chance. Brushing adds a second
ingredient for the brushable block. The stock provider uses a fixed 1.0
chance, gathers a single sniffing recipe, and can split brush lists with
more than 21 or 42 entries into multiple recipes **with the same ID**.
Minecraft/Better Archeology use ordinary concrete ingredients for
brushable blocks. Do not deduplicate recipes by ID or infer a probability
from observed server-generated loot. Ingredient order, exact current
item name/ID, count, chance, and bounded literal Forge share-tag bytes are
preserved as inert presentation state. The adapter doesn't interpret NBT
as item behavior, authorize a recipe, or craft.

The opt-in handler requires the immutable item authority installed from
its own connection's complete verified Forge item snapshot, not a shared
guessed table or the numerical IDs from an earlier boot. Only the gated
PW2 diagnostic can call it. Invalid frames and changed authority leave
both catalogs untouched. A complete frame replaces one category
atomically, an empty frame clears it, and disconnect releases both
categories and the authority. Reports contain only category and sizes.
The input cap is 512 KiB, maximum 512 recipes, at most 1024 stacks per
ingredient and 4096 per catalog, and share-tag caps are 16 KiB per item and
128 KiB per catalog. Named/custom ingredient kinds, unknown item IDs and
malformed item envelopes fail closed. There are no writes or replies.

## Original integration oracle

In the disposable stock lab, enable this capture alongside the original
login requirements and full registry frames. The fixture uses the
original registered Forge channel, real recipe serializer handles and
actual registered encoder/decoder with cursor exhaustion and byte-for-byte
rewrite. Cases include empty lists, a stack count greater than one, named
vanilla loot, a damaged share tag, duplicate brush IDs, and both original
generated catalogs. It checks the current Forge and built-in item
registries agree. It never invokes a client message handler or opens a
network connection.

```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 OMNI_PW2_CHANNEL_INVENTORY=1 OMNI_PW2_JEA_NATIVE=1 \
  bash tools/real-pw2-post-login.sh "$PACK" "$JDK17" "$TEST_EULA" "$RESULTS"
OMNI_PW2_JEA_SAMPLE_DIR="$LAB/pw2-stock-post-frames" \
  node --test client/addons/pw2-jearchaeology.test.js
```

The Node oracle independently reads original item authority frame 4 and
checks that every used wire identity agrees with the native witness, plus
original discriminators, exact packet lengths, shape, attribute values
and truncation rejection. In the 2026-12-08 stock boot it passed all five
tests (no skips). The sniffing frame had 1 recipe, 10 displayed item
options and 95 wire bytes. The brushing frame had 19 recipes, 252 stack
options including brushable blocks, and 2,549 wire bytes; 15 stacks had
share tags. The six frames used 128 distinct items, independently
resolved through the 17,064-item snapshot from that boot. Native output
SHA-256: `6f5d8c92dd69e95dd054f79d9f3fecf45d5d60acbacc7e40b73b0944707e5c1c`.
Loot sampling makes per-boot counts/data evidence, not runtime constants.
This is compatibility evidence for a mandatory channel, not proof of
player entry or a live authenticated session.
