# Supplementaries 3.1.43 recipe bodies (Forge 1.20.1)

Exact JAR: `supplementaries-1.20-3.1.43-forge.jar`. SHA-256: `6132fc23a2fe1da0ca57439b35526ee9a1a8d898397ff8e61b2d08fb951cdf6a`.

`net.mehvahdjukaar.supplementaries.reg.ModRecipes` registers 13 operations using Moonlight's `registerSpecialRecipe`, passing a vanilla `SimpleCraftingRecipeSerializer.Factory`. The matching Forge 47.4.10 / Minecraft 1.20.1 Java serializer reads/writes one `CraftingBookCategory` enum VarInt, and no ingredients, result, or custom payload follow it. The operation stays identified by its serializer name; this read-only adapter does not assert that those dynamic recipes can be evaluated by the bot.

The fourteenth serializer, `supplementaries:sus_crafting`, is `SusRecipe$Serializer`. Its original Java encoder and decoder agree on category VarInt, Forge `Ingredient`, then Forge `ItemStack`. The adapter preserves the real ingredient and result, using the shared Forge readers rather than guessing a byte length.

The exact pack emitted one recipe per category-only serializer and three `sus_crafting` recipes: suspicious gravel, bricks, and sand. The indexed corpus test checks the original serializer and recipe ID headers, then ensures every decoder independently stops exactly at the Java endpoint while seeing the remaining packet bytes. Result: 16/16 indexed bodies across 14 serializers, 5/5 addon tests with the corpus present. The three compact Java payloads are embedded as fixtures in the unit test. This does not announce the Supplementaries gameplay channel, run a craft, or connect to any external server.

To run against a local copy of the exact pack fixture (directory containing `omni-pack-recipe-fixture.bin` and `omni-pack-recipe-index.tsv`):

```sh
OMNI_SUPPLEMENTARIES_RECIPE_CORPUS=/path/to/local/export \
  node --test client/addons/supplementaries-recipes.test.js
```
