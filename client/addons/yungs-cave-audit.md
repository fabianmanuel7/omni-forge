# YUNG's Cave Biomes receive-only adapter

**Scope:** Java/Forge 1.20.1, YUNG's Cave Biomes 2.0.5, required channel `yungscavebiomes:messages` version `1.0`. JAR SHA-256: `b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42`.

The pinned mod's NetworkModuleForge registers exactly two `PLAY_TO_CLIENT` messages, both represented in the adapter. These are not client responses:

| Discriminator byte | Wire data, big endian | Headless handling |
| --- | --- | --- |
| 0 | Three binary64 coordinates | One immutable icicle particle-presentation event; no block changes, particles need no renderer. |
| 1 | Boolean, signed int remaining ticks, signed long seed, signed int total duration | Replace the level's immutable sandstorm presentation snapshot. The seed is a lossless decimal string. |

The adapter retains at most one last icicle presentation event and one sandstorm snapshot. `tick(n)` advances the display state only and follows the Java client's countdown semantics, clearing its active visual state on the tick after reaching zero. The host must call `resetLevel()` on a dimension/level change; default construction resets per connection. It does not fabricate gameplay events, change server weather, send any reply, or claim compatibility for unrelated registries and channels. The exact mod declares dependencies on YUNG's API 4.0.6, TerraBlender 3.0.1.10, and GeckoLib 4.8.4 in this pack; their network/registry behavior is independent from these two messages.

`node --test client/addons/yungs-cave.test.js` from `omni-forge` exercises signed/fractional coordinates, lossless negative and positive seeds, active/inactive replacement, countdown, reset, malformed values, wrong IDs, and no outgoing response.

The two independent Java writer samples are reproducible via `yungs-cave-encoder.java` (packet writer only) and `yungs-cave-fixture.sh` (starts the exact four mod JARs in a separate local Forge 47.4.10 instance, verifies their hashes, and uses Forge's actual registered encoder without making any player connection):

```sh
bash client/addons/yungs-cave-fixture.sh /absolute/forge/libraries /absolute/java17 /absolute/approved/local/eula.txt /absolute/local/pack/mods
node --test client/addons/yungs-cave.test.js
```

The typed adapter is not registered in OmniForge's default profile. The sample proof is codec-level, not a full modpack join or a deployment.

## PW2 9.3.0, Forge 47.4.20, client-only presentation

In this pack the mod's JAR is byte-identical. The release's
`NetworkModuleForge` registers both directions explicitly as PLAY_TO_CLIENT;
the pack's independent native packet census assigns shatter to byte 0 and
sandstorm to byte 1. Forge's exact `IndexedMessageCodec.consume` reads an
unsigned byte, not a VarInt. The standalone writer check re-runs the mod's
actual `toBytes` methods under the installed Forge/Minecraft classes and
prefixes the independently audited IDs. It reproduces the same two complete
25/18-byte samples as the previous Forge fixture without starting a server:

```sh
bash client/addons/pw2-live-yungs-writers.sh /absolute/pw2-pack /absolute/java17-jdk
node --test client/addons/{pw2-live-yungs-cave,yungs-cave}.test.js
```

The opt-in live handler owns one adapter per connection. Only the newest
shatter and storm remain in RAM; reports identify the event and channel, never
coordinates, seed, or raw payloads. Per `ClientLevelMixin`, advance the storm
once per client level tick and clear the state when the level instance changes
or the connection ends. A same-level respawn is not itself a new level. The
real mod's handlers use the current client level and do nothing if it is null.
A stock `join_game` and server-side presence remain separate integration tests.
