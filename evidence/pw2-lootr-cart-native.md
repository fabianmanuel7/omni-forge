# Lootr cart: original server entities and native packet bodies

`tools/fixtures/pw2-post-login/Pw2LootrCartProbe.java` is an opt-in observer in the **disposable** PW2 9.3.0 / Forge 47.4.20 server harness. The fixture intentionally adds and then discards two otherwise empty Lootr carts in its own temporary level; it must never be installed on a persistent server. No real or simulated players connect, no loot is opened, no blocks are changed and no packet is sent. The harness pins all 303 original server JARs. Lootr is `0.7.35.94`, SHA256 `01200ee5889e6bcc3c5fa8f32b7b49a4bd58e653699eeb655c6f2dd314e3ce51`.

**What the sample checks:**

- A registered `lootr:lootr_minecart` object, its current numeric ID and the original Forge snapshot agree. Both temporary entities are looked up by ID **and** UUID in their actual server level. After each discard, both lookups must be empty. A second newly constructed cart explicitly receives the first cart's now-vacant server-assigned ID before registration. Its fresh UUID must differ. This is a controlled ID-reuse test, not a claim of spontaneous reuse.
- Each spawned cart's original `getAddEntityPacket` delegates to Forge. The observer takes the original `fml:play` wrapper's discriminator-0 bytes. The native `PlayMessages.SpawnEntity.decode` must consume the complete body and give the exact type ID, entity ID, UUID, position, and zero-length extra payload. The mod's registered `EntityType.customClientSpawn` is exercised on that native decode with the disposable **server** Level; it must return a separate entity of the correct original class. This is not a running Minecraft ClientLevel.
- The real registered `PacketHandler.HANDLER.toVanillaPacket(...,PLAY_TO_CLIENT)` supplies `lootr:main_network_channel` frames: OpenCart (0), CloseCart (1), UpdateModelData (2). The original message constructors consume the entire wire body; native cart setters toggle the newly created model, and vanilla SectionPos converts the two coordinate examples to (-1,-1,-2) and (0,1,1). The vanilla removal packet constructor/writer/reader independently verifies the same physical ID after discard.
- These are original packet classes and registered writers with **controlled inputs**, not a real player's gesture or an observed network send. For example, Lootr's server-side cart open is conditional on a non-spectator player; ChestUtil's close is part of sneak handling, not necessarily GUI closure. On the game client the original receiver checks its world, looks up an entity and checks the class before changing the model. For UpdateModelData it checks world and player before scheduling a renderer section update. The fixture never dispatches a client handler and makes no claim to draw anything.

**Reproduce** on the same explicitly disposable, loopback-only harness:

```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
OMNI_PW2_ENTITY_TYPE=1 OMNI_PW2_CHANNEL_INVENTORY=1 OMNI_PW2_LOOTR_CART_NATIVE=1 \
  bash tools/real-pw2-post-login.sh "$PACK" "$JDK" "$EULA" "$RESULTS" "$PORT"
```

`lootr-cart-native.tsv` contains two complete groups of spawn/open/close/model/remove. Its per-run IDs and UUIDs are intentionally not baked into the client; use the entity-type table from this exact boot. A failure file is not evidence of success. Even a passing capture and local replay do not prove that a socket has admitted OmniForge or sent any of these frames. Do not advertise a channel merely because this fixture passed.
