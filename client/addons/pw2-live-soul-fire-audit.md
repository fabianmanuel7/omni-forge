# PW2 9.3.0: Soul Fire'd receive-only PLAY projection

Pinned channel: `soul_fire_d:ddfires@1.20.1-4`, Soul Fire'd Forge
4.0.11 (`e9b20bc98b30a6186bf6fc5521e9b130b1d0a1e20e9588cf438f56e81ba07380`),
MC 1.20.1, Forge 47.4.20. This is a per-connection headless mirror of the
definitions communicated over this channel, not a renderer, damage simulator,
Forge registry editor, or world-join result.

## Direction and effects

- Stock channel/packet census records exactly two SimpleChannel IDs (0 register,
  1 unregister), an exact protocol requirement, and **unspecified** direction.
  The channel registration does not grant a permission to send.
- In the original JAR, `ForgeFireResourceReloadListener.handle(OnDatapackSyncEvent)`
  obtains the server player. `FireResourceReloadListener.handle` sends its pending
  removals, then registrations. Both `ForgeNetworkHelper.sendToClient` overloads
  construct their respective original packet in each branch and send only with
  `PacketDistributor.PLAYER` or `ALL`. Neither has a serverbound producer.
- `ForgeFirePacketHandler` enqueues its two handlers, marks handled, and calls
  `DistExecutor.safeRunWhenOn(Dist.CLIENT,…)`. `FirePacketHandler` updates the common
  and client registries, first registration retained (`computeIfAbsent`), unregister
  removes both. No acknowledgement/reply. Java may link rendering or block mixins;
  OmniForge does not execute those effects or expose a packet writer.
- The default fire is a fallback, **not** a mutable definition. Soul Fire'd's
  `CommonModLoader.<clinit>` registers `minecraft:soul` (2 damage, non-inverted,
  vanilla soul fire and campfire). In PW2, Supplementaries' `CompatHandler.setup`
  also calls `SoulFiredCompat.setup` when Soul Fire'd is installed; its implementation
  registers `supplementaries:lumisene` (1 damage, non-inverted, no source/campfire).
  The prior one-mod adapter's single starting definition is insufficient here.
- The installed PW2 distribution contains 303 root mod JARs; we scanned 582
  including nested JARs, 111,631 class entries, relevant script/data files.
  Direct references outside Soul Fire'd matched only Amendments (reads/applies a
  type, no registration or network producer) and Supplementaries (the above).
  No packaged `data/<namespace>/fires/*.json` or matching loose KubeJS
  scripts were found. This census is static; it does not claim to cover arbitrary
  client-only add-ons, reflection, or subsequently installed data packs. Server
  datapack registration/removal events use the same supported wire schemas.
- State begins with the two immutable descriptions; mutations retain at most
  4,096, disappear on disconnect and are never applied to entities or blocks.
  Modified definitions are created only after complete canonical frames decode.
  Floats must be finite; resource IDs and frames are capped. Only action,
  change flag and count go to telemetry, never names/payloads. A connection
  handler stays closed after disconnect. The old single-mod fixture is separate.

## Reproduce

From repo root, with an existing untouched PW2 9.3.0 server distribution and
its Java 17 installation, using no network, account, Forge server or world:

```sh
d=tools/fixtures/pw2-soul-fire
python3 "$d/References.py" "$PACK" | diff -u "$d/references.txt" -
bash "$d/verify.sh" "$PACK" "$JDK"
node --test client/addons/{soulfire-channel,pw2-live-soul-fire}.test.js
```

The Java fixture verifies original JAR hashes; uses actual packet writers and
constructors/readers, the actual fire builder, the actual Forge ResourceLocation
class, and Minecraft/Netty's byte buffer. All four optional block-ID combinations
round-trip with negative damage and inversion; unregister round-trips separately.
IDs are prefixed explicitly using the pack's independently captured native
registration index, not represented as captured network traffic.
`WireContext` is only a sink for Cobweb's startup listener *registrations*: it
accepts no event posts and supplies no codec or registry values. No target JAR
is rewritten; the disposable JVM uses vanilla SRG bootstrap plus the original
Forge ResourceLocation to preserve public validators. The fixture directly
executes Supplementaries' original setup; for vanilla soul it reproduces the
CommonModLoader builder fields (not the enchantment/block-registration side
effects). See `golden.txt` for the resulting two projections and five frame hexes.
