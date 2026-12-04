# Fossil Forge 9.3.4.0 offline recipe evidence

Artifacts: `fossil-recipes.js`, `fossil-recipes.test.js`. Exact mod: `fossil-forge-1.20.1-9.3.4.0.jar`, SHA-256 `e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03`.

## Wire audit

Disassembled the four registered serializers in the supplied JAR and followed their base types. At this version no recipe result is inferred from a name or an unrelated serializer:

| Serializer | Java base writer | Body in wire order | Exact fixture entries |
|---|---|---|---:|
| `fossil:culture_vat` | `WithFuelRecipe$WithFuelRecipeSerializer` | Input Ingredient, fuel Ingredient, result ItemStack, duration i32 BE, fuel duration i32 BE | 122 |
| `fossil:worktable` | `WithFuelRecipe$WithFuelRecipeSerializer` | Same fields, with its actual worktable values and durations | 30 |
| `fossil:analyzer` | `MultiOutputAndSlotsRecipe$Serializer` | Input Ingredient, VarInt list count, sorted cumulative f64 BE threshold + ItemStack pairs | 36 |
| `fossil:sifter` | `MultiOutputAndSlotsRecipe$Serializer` | Same pair encoding, with its actual sifter inputs and thresholds | 2 |

The output number is a cumulative **threshold**, not an independent probability. The writer emits the sorted keys of a Java NavigableMap. The decoder keeps measured 64-bit values without normalizing, including real analyzer final positions up to 114. Seven explicit empty output ItemStacks in the fixture are retained as null, not conflated with a missing list field. The largest observed output list had 98 pairs.

Forge Ingredient and ItemStack helpers retain wire IDs and NBT; they do not fabricate names or registry entries. All body reads are bounded and any unknown type or malformed/truncated field fails. These readers return a relative consumed byte count to their caller, without touching the shared Minecraft protocol or installing a live handler.

## Verification

The exact Java-exported packet and index are external artifacts and are not bundled here. Their SHA-256 values:

- `omni-pack-recipe-fixture.bin`: `3193def1e9084a6d17fbaff6f4eee918b93c847ef9901341c9fc2079d92123f1`
- `omni-pack-recipe-index.tsv`: `fce31c85c07e7fb30618e07f84bb6c53ebd0b653d69815caae5e44e41db44b29`

With `OMNI_FOSSIL_RECIPE_CORPUS=/path/to/export node --test fossil-recipes.test.js`, the corpus test decodes the matching serializer and recipe IDs in each indexed header, passes the entire packet at the body's offset (the indexed end is not used as the decoder's bound), and verifies that the decoder stops exactly on the Java index's end for every one of the 190 entries. Four small authentic body vectors are built into the default tests; no full recipe corpus is copied here.

This verifies four body adapters against the exact offline export. Other modded recipes, active registries, production connection, and EC2 are out of scope.
