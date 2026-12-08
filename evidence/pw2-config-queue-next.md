# PW2 9.3.0: next Forge server-config receivers

**Scope:** passive OmniForge client, Forge 47.4.20. No new runtime handler, network session, account, or admission is claimed here.

## Native proof versus live coverage

The original 73-query queue has 28 registry frames at indices 4–31, then 36 `fml:handshake` discriminator-4 config frames at 32–67, then four Framework and one Backpacked LOGIN queries. The exact **set** of config names comes from [the census](fixtures/pw2-stock-login-requirements.json); use the server's own queue for a particular boot's order. [The Java probe](../tools/fixtures/pw2-post-login/Pw2ForgeConfigQueueProbe.java) consumes native `S2CConfigData` bodies, checks cursor exhaustion and byte-identical re-encoding. [The verifier](../client/pw2-stock-forge-config-queue.js) reconstructs the bounds, order, original hashes and parsed shape. [The full replay](pw2-audit-full-forge-queue-replay.md) does this in memory. None invokes the mods' config loaders.

The normal ID-4 path in [fml3.js](../client/fml3.js) recognizes [Forge's own eight-key schema](../client/forge-config.js); other filenames require an explicit versioned `policy.configurationFiles` loader. Keep the detached queue and hashes out of normal sessions: neither a fixed stock hash nor arbitrary syntactically valid TOML is evidence that the client understands an operator's changed value.

## Two small adapters to build first

The definitions below were checked against the original SERVER registrations, their bytecode and the **key shapes** of the stock world config. No server settings or original documents are included.

- **`charginggadgets-server.toml`.** JAR `charginggadgets-1.11.0.jar`, SHA-256 `4948bd0d92215e0e101a96028f72d8fb06c0dbb619b39160306d10655c669437`. `com.direwolf20.charginggadgets.ChargingGadgets` registers SERVER; `Config$CategoryGeneral.<init>` defines the only setting, `[general] chargerMaxEnergy`, an integer in **0..2147483647** inclusive. The charging tile/item read the field; a passive receiver must not instantiate or mutate either.
- **`lost_aether_content-server.toml`.** JAR `lost_aether_content-1.20.1-1.2.3.jar`, SHA-256 `699cc6fed1ddf8f46becb169f0ffc38acf4a3e93fcdf7f7cdf1ce28deff15505`. `com.legacy.lost_aether.LostContentMod` registers the world spec as SERVER; `LostContentConfig$World.<init>` defines exactly `mutation_wing_colors` and `mutation_animal_sounds` under the single table `["Animal Tweaks"]`, both booleans. The helper `com.legacy.structure_gel.api.config.ConfigBuilder.makeBoolean` delegates to Forge's boolean definition (Structure Gel 2.16.2 SHA-256 `1584a5aed31c0f63e53c29d53cf4e069cdabf358e785240cc500702dc5918e3e`). Consumers include `WingedAnimalCap` and `LCEvents`; receiving settings alone must not create an entity, play sounds, or modify a registry.

**Follow-up: `xptome-server.toml`.** JAR `xptome-1.20.1-2.2.1.jar`, SHA-256 `5928265b95ddf073834560c6cc3a0ca997c8d2eec134a1d7fd4f1451e92a79d9`. `bl4ckscor3.mod.xptome.XPTome.<init>` registers this exact SERVER filename. `Configuration.<init>` defines five top-level keys: `max_xp` integer 1..2147483647; `retrieval_percentage` double 0..1 inclusive; `retrieve_until_next_level`, `retrieve_xp_orbs`, `store_until_previous_level` booleans. The explicit mod-bus listener is `onCreativeModeTabBuildContents`, not a config subscriber. Do not perform item actions or XP mutations.

**Subscriber evidence limit.** Class-file census of these exact mod JARs (24, 129, 5 classes respectively) found no references to `ModConfigEvent` or `IConfigEvent`. This is evidence against a direct typed subscriber in these JARs, not a proof about reflective listeners, dependencies or every Forge event. The schema audit is not a native application/effect trace.

## Promotion criteria

1. Add bounded strict-UTF-8 TOML loaders to **one fresh candidate session**, retaining only the three first-batch typed values. Validate complete input before recording state/acknowledging. Reject missing/extra tables or keys, invalid ranges, type substitutions, duplicate names, and repeated documents. Do not write files or log values.
2. Compare parsed fields and types with the native Forge/NightConfig reads on the stock documents and changed valid values; exercise integer endpoints, integer-vs-float spelling, nonfinite numbers, and bad fixture ordering. JS numbers alone do not distinguish TOML integers and integral-valued floats. Use synthetic checked-in vectors; keep raw stock documents local. Verify session reset and no additional ACK on error.
3. Do **not** enable the other config names, weaken a PLAY channel check, promote an entire homonymous channel, or allow out-of-order registries/post-list queries. Two loaders would cover three of 36 files including Forge, not finish the login, and would not reduce the mandatory PLAY-channel count.

For reproduction, disassemble the class names above via `javap -p -c -classpath <pinned-jar> '<qualified-class>'`; use `-v` on the registration classes to resolve method handles.
