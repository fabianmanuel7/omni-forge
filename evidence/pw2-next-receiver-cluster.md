# Next PW2 receivers after Crafting on a Stick

Reference: Prehistoric World 2 9.3.0, Forge 47.4.20. All four channels
below have stock absence predicate `rejected`; the native channel and
packet TSVs pin their versions, IDs, class names, encoders and decoders.
None of these observations enables a channel or proves player admission.

**First pair: MezzConfig and YUNG's Cave Biomes.** Both tables have just
two entries, explicitly PLAY_TO_CLIENT. Neither needs an outbound
response, player account, menu replication, or an entity-ID registry.

- **`mezz_config:server_config@2`**: 0 = first server identity (UUID);
  1 = config snapshot. Exact PW2 original registered writers/readers and
  native schema census are documented in
  [ID 0](../client/addons/pw2-mezz-config-audit.md) and
  [ID 1](../client/addons/pw2-mezz-chunks-audit.md). The single active
  server schema, `jei/jei-server.ini`, fits one MZCF v1 chunk, with three
  typed permission booleans. Current
  [startup observer](../client/addons/pw2-mezz-startup.js) records only
  presence. Implement connection-local first-identity/equality semantics
  without logging or persisting it; apply validated boolean snapshots
  atomically after identity, reject other schemas/fragments, and clear both
  on disconnect. These three flags describe server-supplied settings: they
  **do not grant authority** to send a command, edit settings, or give items.
- **`yungscavebiomes:messages@1.0`**: 0 = icicle shatter; 1 = sandstorm.
  The exact PW2 mod SHA-256 is
  `b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42`,
  identical to the [audited adapter](../client/addons/yungs-cave-audit.md).
  Existing Java writer vectors cover both IDs on 47.4.10; recheck original
  encoded bytes on 47.4.20, use an unsigned discriminator byte, and test
  malformed frames. Reuse bounded immutable presentation state, attach its
  countdown to a client-level tick source, clear on level change and
  disconnect. Do not log raw position/seed or change authoritative weather.

**Second pair: certificate of direction before enabling.** Both registrations
are indexed as `unspecified`: infer neither send nor receive permission
from that value. The original call sites provide the direction.

- **`farmersdelight:main@1`**: only ID 0, FlipSkilletMessage. PW2 JAR SHA
  `34f03eb671ea1ca579b00c98e4541404cb96d1a292014aed9cc5eb45ad8afbce`
  matches the [original adapter audit](../client/addons/pack-farmers-network-audit.md).
  The keyboard handler explicitly sends to the server, which owns the
  held-item update. The original body is empty. Prior direct-reference census
  covered another modpack; check current pack's consumers and add exact PW2
  Java body/registration proof. Implement an explicit-only post-spawn
  serverbound API like Crafting on a Stick, never auto-send on join or
  accept inbound data. The current rejection-only adapter isn't enough.
- **`soul_fire_d:ddfires@1.20.1-4`**: 0 = register fire, 1 = unregister.
  PW2 SHA `e9b20bc98b30a6186bf6fc5521e9b130b1d0a1e20e9588cf438f56e81ba07380`
  matches the [adapter audit](../client/addons/soulfire-channel-audit.md).
  It documents actual S2C sends and no reply; current JS tests are derived
  from bytecode, not captured Java vectors. Check PW2 call sites and
  third-party local starting definitions, then capture both original
  writers/readers. Preserve first registration until removed, bounded
  session-local map, fresh initial values on reconnect. Do not apply damage,
  mutate blocks or simulate rendering.

## Recheck

From the repo root, with `PACK` pointing to the already installed stock
server pack and `FRAMES` to independent, disposable stock captures:

```sh
grep -E '^(farmersdelight:main|mezz_config:server_config|soul_fire_d:ddfires|yungscavebiomes:messages)[[:space:]]' \
  evidence/fixtures/pw2-native-{channels,packets-0,packets-1,packets-2,packets-3}.tsv
sha256sum "$PACK/mods/"{FarmersDelight-1.20.1-1.3.4,soul-fire-d-forge-1.20.1-4.0.11,YungsCaveBiomes-1.20.1-Forge-2.0.5}.jar
OMNI_PW2_MEZZ_CONFIG_NATIVE_DIR="$FRAMES" OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR="$FRAMES" \
  node --test client/addons/{pw2-mezz-config,pw2-mezz-chunks,yungs-cave,pack-farmers-network,soulfire-channel}.test.js \
    client/pw2-mezz-startup-dispatch.test.js
```

Lootr's three codecs and Comforts' two likewise have prior Java evidence,
but Lootr requires a current, typed cart plus removal/world lifecycle;
Comforts requires local placement and sleep effects. Count neither just
because its bytes decode.
