# Create processing recipe codec — Forge 47.4.10 / Create 6.0.8

Exact Create jar SHA-256: `6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`. This addon parses recipe records; it does not install serializers in a client profile, claim support for the `create:main` channel, perform any crafting, or alter a server.

## Coverage

The exact `AllRecipeTypes` constructor arguments and concrete recipe classes all route to `ProcessingRecipeSerializer` for these 15 IDs:

`create:conversion`, `create:crushing`, `create:cutting`, `create:milling`, `create:basin`, `create:mixing`, `create:compacting`, `create:pressing`, `create:sandpaper_polishing`, `create:splashing`, `create:haunting`, `create:deploying`, `create:filling`, `create:emptying`, `create:item_application`.

In order, the body carries four VarInt-counted lists: Forge item ingredients, Create fluid ingredients, chance-bearing item stacks, and Forge fluid stacks. After those come VarInt duration and heat ordinal. Both application recipes inherit the trailing `keepHeldItem` Boolean. Direct fluid ingredients use a named fluid registry ID and NBT; tag branches carry resolved optional-present fluid stacks. Fluid *results* omit that optional-present prefix. Item count remains a byte and output chance is IEEE f32; the semantic reader retains registry IDs and NBT.

`create:mechanical_crafting` and `create:sequenced_assembly` have separate audited readers. Mechanical crafting uses the Minecraft shaped format plus a Boolean for mechanical state and then an optional mirroring Boolean. Sequenced assembly uses a Forge ingredient, typed nested ProcessingRecipe bodies (with serializer ID and recipe ID), weighted results, a transitional output and an i32 loop count. Unknown nested serializers fail closed. `create:item_copying` and `create:toolbox_dyeing` are exact SimpleCrafting recipe bodies: one bounded category VarInt. Unverified third-party recipe subclasses are not interpreted by this addon.

The shared Forge ingredient reader handles the verified vanilla stack list and explicit sentinel serializers `forge:compound`, `forge:difference`, `forge:intersection`, `forge:nbt`, `forge:partial_nbt`, and `create:block_tag_ingredient`. On the precise Moonlight 2.16.34 Forge JAR, `moonlight:block_type_swap` is also decoded for the observed `wood_type` layout with source and target IDs and nested Forge ingredient. The headless record preserves the substitution intent without executing Java table lookups. The exact local recipe body capture had 65 such sentinel occurrences and each read successfully. `tetra:scroll` (Tetra 6.17.0) contains one Forge ItemStack whose canonical ScrollData lives in `BlockEntityTag.data`; this reader preserves the raw NBT and normalizes the key, material, ribbon and optional metadata/lists. The exact pack capture contained 10 such instances with six scroll keys, all decoded. No fallback skips unknown unframed payloads.

## Integration primitives

- `readCreateProcessingRecipe(type, packet, offset)`, `readForgeIngredient(packet, offset)` and `readForgeSlot(packet, offset)` each return `{ value, size }` with a relative byte count. `decodeCreateProcessingRecipe(type, packet)` additionally requires full consumption. For IDs in `SPECIAL_TYPES`, use `readCreateSpecialRecipe(type, packet, offset)`.
- `forgeIngredientNativeRead` can be registered via `compiler.readCompiler.addNativeType('ingredient', forgeIngredientNativeRead)` **after** adding the protocol to a separate, read-only ProtoDef compiler. Its vanilla branch returns the expected slot array; explicit custom ingredients return structured records. Do not globally replace NMP's types.
- Collection, packet, depth and NBT-node budgets are explicit. Unknown recipe/ingredient types and malformed data fail rather than skip bytes.

## Verified evidence

On Forge 47.4.10 Java with the exact Create JAR, the fixture invoked the registered serializer to write and read seven records. The resulting bytes are checked independently in Node:

- Crushing: item amount, 50% chance and a 123-tick duration.
- Mixing: direct water (with empty compound), resolved water tag (with the presence bit), lava result and heated condition.
- Deploying: real Create block-tag and Forge NBT sentinel ingredients, including the NBT marker and keep-held-item Boolean.
- Mechanical crafting: the Create-bundled 5×5 crushing-wheel recipe with original flags and item amounts.
- Sequenced assembly: the Create-bundled precision mechanism, including three nested deploy recipes, nine weighted results, the transition item and five loops.
- Item-copying and toolbox-dyeing: the native one-byte misc category from each original bundled recipe.
- The separate exact-pack Moonlight golden uses one compact real Java `block_type_swap` ingredient; no modpack recipe capture is included.

`node --test client/addons/create-recipes.test.js` passed **12/12**. These scoped traces are not a test of all packet permutations or a full modpack connection.

To recreate the Java goldens from an already prepared Forge installation, with Java 17, a Java compiler and an accepted EULA for that disposable environment:

```sh
bash client/addons/create-recipes-fixture.sh /absolute/forge/libraries /absolute/java17/bin/java /absolute/eula.txt /absolute/create-1.20.1-6.0.8.jar
```
