# Better Combat headless inbound network (exact Forge pack)

Audited `bettercombat-forge-1.9.0+1.20.1.jar`, SHA-256
`49c69dccf2c641246b4e3deca81ebac21f0ee119e81fc713b838b8e33569eea1`.
The only embedded JAR is MixinExtras. Embedded relocated Fabric networking
classes dispatch the packet wrapper; they are not a separate channel.
`NetworkHandler.registerMessages` registers Forge SimpleChannel
`bettercombat:network@1.0` with discriminator 0, `PacketWrapper`.
`PacketWrapper.encode` writes direction boolean, wire ResourceLocation, and the
body without a private length prefix. This receiver requires server-to-client,
known subtype, and full consumption. Better Combat's mod-side generic Forge
version predicate is not used to relax this client's version validation.

| Clientbound subtype | Original layout and bounded headless behavior |
|---|---|
| `bettercombat:weapon_registry` | Boolean compression, big-endian signed 32-bit chunk count, Minecraft UTF chunks written in 10,000 Java UTF-16-character slices. If compressed, canonical Base64 of GZIP, which the exact Java runtime handles as UTF-8. Gson map of ResourceLocation to typed WeaponAttributes (nested typed attacks, sound and enum fields). Replace local observer snapshot only after entire packet and its schema are valid. No item mutation, hit testing, or action. |
| `bettercombat:config_sync` | Single Minecraft UTF Gson ServerConfig, all 30 declared fields typed. Nullable reference fields may be omitted by Gson. Replace passive config snapshot. |
| `bettercombat:attack_animation` | Signed BE 32-bit entity ID, signed BE 32-bit AnimatedHand ordinal (three exact members), Minecraft UTF animation or exact `!STOP!` value, two finite BE f32. Recognize presentation event without rendering it. |
| `bettercombat:attack_sound` | Three finite BE f64 coordinates, Minecraft UTF sound ID, two finite BE f32, signed BE i64 seed. Recognize presentation event without playing audio. |

`ServerNetwork.initializeHandlers` subscribes one original Forge player
join callback (via relocated `ServerPlayConnectionEvents.JOIN`), which sends
registry first, then config. The client handlers decode/update and do not
reply. No animation or attack request encoder is exported, and these four
receivers do not automate combat. Observations emitted to diagnostics give
only type and counts, without position, item content or config content.
Global packet bound comes from `Reader` (1 MiB); compressed expanded UTF-8 is
capped at 8 MiB. Registry snapshot is capped at 16,384 records; fields,
arrays, strings, and nested shapes are checked within bounded structures.

## Original writer check (no server restart)

With the exact pack Better Combat and Cloth Config JARs and Forge/Minecraft
library classpath, launch `pack-bettercombat-network-golden.java`.
The fixture calls the unmodified `PacketWrapper.encode`,
`ConfigSync.write`, `WeaponRegistry.encodeRegistry` (both settings),
`AttackAnimation.write`, and `AttackSound.write`. The registry fixture has a
typed nested record repeated under 64 synthetic fixture item names, yielding
three original writer chunks in plaintext. These are serializer test
vectors, not the pack's runtime registry.

```sh
BASE=/tmp/omni-integration
J=$(find "$BASE/pack/mods" -iname '*bettercombat*')
C=$(find "$BASE/pack/mods" -iname '*cloth-config*')
LIB=$(find "$BASE/plain/libraries" -name '*.jar' | paste -sd:)
DEST=$(mktemp -d)
java -cp "$J:$C:$LIB" client/addons/pack-bettercombat-network-golden.java "$DEST"
OMNI_BETTERCOMBAT_JAVA_DIR="$DEST" node --test client/addons/pack-bettercombat-network.test.js
```

3 tests passed including five Java writer vectors. The integrated isolated
exact pack probe independently confirmed the runtime registry of 27 rows
followed by the config sync. Its next failure was on a different channel.
