# Sophisticated Core and Backpacks recipe serializers

Scope: six inbound recipe serializer bodies in Minecraft 1.20.1, Forge 47.4.10. This is an opt-in recipe reader only. It does not emulate recipe matching or crafting, copy backpack or upgrade state, handle a mod channel, or advertise capability.

| Serializer | Count | Wire body |
| --- | ---: | --- |
| `sophisticatedcore:upgrade_next_tier` | 22 | Vanilla shaped |
| `sophisticatedbackpacks:backpack_upgrade` | 5 | Vanilla shaped |
| `sophisticatedbackpacks:basic_backpack` | 1 | Vanilla shaped |
| `sophisticatedbackpacks:smithing_backpack_upgrade` | 1 | Vanilla smithing transform |
| `sophisticatedcore:upgrade_clear` | 1 | Crafting book category only |
| `sophisticatedbackpacks:backpack_dye` | 1 | Crafting book category only |

## Provenance

- `sophisticatedcore-1.20.1-1.3.84.2308.jar`: SHA-256 `b9262af063edc20459262d3e99890f0a3ea68c86eeddebe63c806ce386079a96`.
- `sophisticatedbackpacks-1.20.1-3.24.67.2109.jar`: SHA-256 `1e241870bc8aab7b709847e447156e12abc44d727ed7954b1c618da74347aa3b`.
- ASM bytecode of `sophisticatedcore.crafting.RecipeWrapperSerializer` shows that `m_6178_` serializes `IWrapperRecipe.getCompose()` directly with the configured vanilla serializer, and `m_8005_` invokes its reader before applying the wrapper constructor. There is no nested identifier or length.
- The constructors of `UpgradeNextTierRecipe$Serializer`, `BackpackUpgradeRecipe$Serializer`, and `BasicBackpackRecipe$Serializer` pass vanilla `RecipeSerializer.f_44076_` (shaped). `SmithingBackpackUpgradeRecipe$Serializer` passes `RecipeSerializer.f_266093_` (smithing transform). `sophisticatedcore.init.ModRecipes` and `sophisticatedbackpacks.init.ModItems` register vanilla `SimpleCraftingRecipeSerializer` for `UpgradeClearRecipe` and `BackpackDyeRecipe`, respectively.
- The pack's official Forge packet exported by the local server supplied six checked-in wire body samples and full indexed boundaries. The optional corpus test pins SHA-256 of both the Java packet and the index and checks all 31 boundaries. It checks the fixture inputs, not a server connection or acceptance.

`sophisticatedRecipeReaders()` creates a new Map of `(packet, offset) => {value, size}` readers for `readMixedRecipes`. Size is relative to offset. Shared Forge ingredient and slot readers enforce the nested wire format. Shaped bodies are limited to 64 cells per dimension and 256 total cells, enum ordinal 0..3, and Minecraft's UTF group length. Do not use any reader to guess a boundary for unknown serializers.

Run the checked-in tests, or include the local pack corpus:

```sh
node --test client/addons/sophisticated-recipes.test.js
OMNI_SOPHISTICATED_RECIPE_CORPUS=/tmp/omni-registry-export-vq01yLBb \
  node --test client/addons/sophisticated-recipes.test.js
```
