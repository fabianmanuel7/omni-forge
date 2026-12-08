# Platform 1.4.2 entity variant updates, PW2 9.3.0

The exact stock channel is `platform:networking@2`. The original Forge
registration has one indexed packet, ID 1, declared direction unspecified;
`PacketRegistryImpl.registerClientbound` installs this handler and original
tracking update send sites target clients. The active JARs are Platform Forge
1.20.1-1.4.2 (SHA-256 `90a8dbe620614f4be677e43071cfaf01bbad382ad3354088d6caaf182fca7166`)
and VanillaBackport Forge 1.20.1-1.2.2
(`d009a371a86a2d0cd48a64739035213ab24e35ad67e0fa0b7b46550b930bffb5`).
This addition **does not advertise the channel**.

The indexed body is VarInt entity ID; VarInt entry count; then ordered pairs
of UTF resource key and UTF JSON text. The original entry reader resolves
each key through `SyncedDataKey.KEYS` and reads its value using the actual
registered codec. The seven VanillaBackport keys are cow, pig, chicken, wolf,
cat, frog and wolf sound variants. Their values are registry *keys*, not
entity types, skin data, NBT or a claim that the named asset is installed.
Each key uses `RegistryKey.codec()` backed by ResourceLocation and has
`TRACKING_ONLY` sync mode. Producers send changed tracking values, or current
nonempty tracking data at tracking start. These are **not** instructions
for the client to send data back or change server gameplay.

The bounded JS projection accepts the canonical original writer's spelling
of fully qualified resource keys and JSON string values, not arbitrary
JSON. Limits are 8 KiB per frame, 16 ordered pairs (the stock dirty-set
producer can supply at most seven), and 512 ASCII bytes per value.
Repeated keys retain wire order and the last update wins. The session
projection keys its small immutable map by the positive, current spawn
observation, not a reusable numeric ID or UUID; it never allocates an
entity just because an update names it. Unknown is not a native absence:
a target not proven by the narrow underlying world witness fails closed.
The read-only view records received overrides only, not guessed fallbacks,
client rendering or textures. No reply, dispatch, or live profile change.

## Runtime fixture

Set `OMNI_PW2_PLATFORM_VARIANTS_NATIVE=1` together with same-boot requirements
and channel inventory when running the disposable `real-pw2-post-login.sh`
fixture. It checks the seven *already loaded* original key instances against
VanillaBackport's exported fields; it does not bootstrap or inject a key
to make an empty registry pass. It uses the actual loaded Forge channel to
build a physical PLAY_TO_CLIENT wrapper, reads the payload with the original
registered packet class, and requires a byte-identical rewrite. Each test
message carries intentionally synthetic keyed values for all seven native
codecs plus a duplicate first key. The probe exercises the original
`PacketContext.apply` method using a **disposable ServerLevel**, not a
physical ClientLevel. Two sequential temporary armor stands reuse an ID,
have different UUIDs and fresh native containers. The probe checks final
per-key values, original fallbacks, removal and lookup, and never sends
these packets or logs a player in. It removes only its own entities from
the server-side dirty notification queue before the next tick.

Run the resulting independent cross-read with:

    OMNI_PW2_PLATFORM_VARIANTS_DIR=<capture>/pw2-stock-post-frames \
      node --test client/addons/pw2-platform-variants.test.js

Native entity lookup and original holder semantics in this isolated fixture
do not prove the ordinary socket can route all entity lifecycle effects.
Keep this component detached until current per-socket entity authority and
ordering can account for the actual recipient, removals and unknowns.
