# Soul Fire'd Forge channel (Minecraft 1.20.1)

Exact JAR: `soul-fire-d-forge-1.20.1-4.0.11.jar`,
SHA-256 `e9b20bc98b30a6186bf6fc5521e9b130b1d0a1e20e9588cf438f56e81ba07380`.

ASM bytecode inspection of `ForgeNetworkHelper`, `RegisterFirePacket`,
`UnregisterFirePacket`, `FirePacketHandler`, `FireManager`, `FireClientManager`
and startup classes confirms the single channel `soul_fire_d:ddfires@1.20.1-4`
and its two server-to-client messages:

- **0 / register:** fire type ResourceLocation, big-endian Float32 damage,
  invert-heal-and-harm boolean, source-block presence boolean with optional
  ResourceLocation, campfire-block presence boolean with optional ResourceLocation.
- **1 / unregister:** fire type ResourceLocation only.

Forge 47.4.10 SimpleChannel uses an unsigned-byte discriminator. No reply is
sent by either Java receive handler. Common startup registers `minecraft:soul`
with damage 2, invert false, `minecraft:soul_fire`, and
`minecraft:soul_campfire`. Ordinary fire is a fallback rather than an entry.
The Java global fire and client rendering registries preserve the first
definition until unregister; the headless adapter mirrors those registration
effects, retains only values relevant to this payload, and reports whether
each receive changed the map. It does not render effects, reproduce damage,
create blocks, or load other mods' local-only Java definitions.

The adapter bounds table size and resource strings, checks full consumption,
and rejects noncanonical booleans, non-finite damage, and fire registrations
that the Java builder would sanitize to a fallback type. Negative finite
damage is preserved as metadata.

`node --test omni-forge/client/addons/soulfire-channel.test.js`: 2/2, including
duplicate protection, unregister/re-register, optional fields, and malformed
inputs. Bytecode-derived unit evidence, not a network capture or full modpack
compatibility test.
