# Comforts receive adapter, Minecraft 1.20.1 Forge

Implementation: `comforts.js`. Tests: `node --test comforts.test.js` from this directory.

- Exact artifact: `comforts-forge-6.4.0+1.20.1.jar`, SHA-256 `56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c`.
- `ComfortsForgeNetwork` creates `comforts:main` with literal channel version `1`. Both validators compare equality to `1`, so a missing client channel is not accepted. This matches the required-channel evidence from the exact pack.
- `setup()` registers exactly two messages. Both consumers look up an entity in the **client** world. The original AutoSleep updates sleep-capability state, and PlaceBag reconstructs a BlockHitResult and runs the client replica of placement only for a player holding a sleeping bag. There is no client response associated with either packet.
- `0 / SPacketAutoSleep`: one unsigned discriminator byte, i32 entity ID, then an eight-byte packed Minecraft BlockPos (signed 26-bit x, 26-bit z, 12-bit y). The adapter stores the latest position per observed entity.
- `1 / SPacketPlaceBag`: discriminator, i32 entity ID, VarInt enum hand, three big-endian float32 absolute hit coordinates, VarInt enum direction, packed BlockPos, strict inside boolean. The adapter stores the latest event for each observed entity. It does not predict an authoritative block change or send movement, place, sleep, or inventory actions.
- Invalid or unknown packets fail closed and do not alter state. Each packet type has independent bounded state and is reset by allocating a new adapter.

## Exact encoder fixture evidence

A real Forge 47.4.10 Java 17 loopback server loaded only the exact Comforts JAR and the temporary read-only probe. After normal setup, the probe constructed two synthetic event instances and passed them to the real channel's `IndexedMessageCodec.build`. It did not add a network handler, permit a guest login or send any network message. The exact resulting bytes are committed in the tests:

```text
auto-sleep 0000000539ffffecc000351fec
place-bag 010000053901c2998000c19c00004454480005ffffecc000351fec01
```

To reproduce, copy `comforts-audit-probe.java` to `ComfortsDiag.java`, compile using Java 17 against the isolated Forge 47.4.10 libraries, and package the classes in a local diagnostic JAR whose `META-INF/mods.toml` declares `modLoader="javafml"`, `loaderVersion="[47,)"`, and `modId="omnicomfortdiag"` under `[[mods]]`. Add that diagnostic and the exact Comforts JAR to a fresh approved loopback copy. Search the server log for `OMNI_COMFORTS_SAMPLE`; shut down the copy after capture. The tests already include these external encoder vectors, so no debug Forge copy is necessary for the JS test command.

## Limits and dependencies

Comforts depends on Forge and Minecraft, and embeds SpectreLib 0.13.15+1.20.1 via JarJar. SpectreLib has a distinct `spectrelib:main` v1 channel; this adapter does not implement it or its config. It also does not implement Comforts blocks, items, sleep capability lifecycle, or the modpack's registries. The module is not self-advertised by the production CLI. The verified result is a complete receive parser for the two messages on this one channel, with read-only headless semantics, not a login to the full pack or a deployment.
