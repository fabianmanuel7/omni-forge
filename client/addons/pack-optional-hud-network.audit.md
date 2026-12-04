# Optional-channel packets actually sent by the exact Forge pack

These channels have Join/PLAY producers that do not check whether the
recipient advertised the channel. A Forge version predicate accepting a
missing channel is not a guarantee that the mod will suppress its packets.
The adapter does not advertise anything; it only exposes three separately
keyed handlers for a caller's exact-pack routing. No handlers send traffic.

## AppleSkin 2.5.1, appleskin:sync version 1

JAR `appleskin-forge-mc1.20.1-2.5.1.jar`, SHA-256
`e12419e43e3babc810af289403c5cd96bd7f09809b389acc6bb2f122b4b2a426`.
`SyncHandler` registers #1 `MessageExhaustionSync` and #2
`MessageSaturationSync`. On a living tick for a server player, it sends
saturation if unknown or changed, and exhaustion if unknown or changed
by at least 0.01f. Login removes the cached observation for this player,
so normally both are sent on the first tick. Neither send checks channel
presence nor waits for a request. Each body is one BE f32, and the
receiver retains the latest finite value for each field. These are
Minecraft in-game HUD values, not player input or hunger manipulation.

## PuzzlesLib 8.1.33, puzzleslib:1 version 1

JAR `PuzzlesLib-v8.1.33-1.20.1-Forge.jar`, SHA-256
`f3077a9f817629b8e8929c1951042d1a1adc62d30b72adebd54d2b074a4faf4f`.
`PuzzlesLibMod` registers four ordered clientbound record messages; the
Forge implementation starts at index 0. `ModContext` listens to
`PlayerEvents.LOGGED_IN` and sends #3 `ClientboundModListMessage`
unconditionally, even if the mod-context set is empty. The Forge send
path sends the custom payload directly. Its record serializer uses one
VarInt-counted collection of UTF strings, representing PuzzlesLib mod
contexts, not authoritative full mod inventory or authentication.
The observer never advertises/synthesizes an outgoing mod list.

The other built-in IDs (#0 and #1 capability updates, #2 additional
spawn data) require separate producer/client behavior. A recursive direct
reference scan of the installed pack JARs, including nested dependencies,
found no external PuzzlesLib capability or AdditionalAddEntityData
users. Those messages are outside this join-focused adapter; it rejects
them rather than treating any general library feature as implemented.

## SpectreLib 0.13.17, spectrelib:main version 1

Selected nested artifact comes from Polymorph 0.49.10, SHA-256
`0e2b29d9a55eeaf6196b284b4a964f917254c4102152c328bf82f58b52ade389`;
Comforts 6.4.0 also embeds the older 0.13.15, separately identified as
`fcf2e80b4032dc1664eebb4df850f87d663597e25a1da5725f152486ff69aec7`.
Comforts uses Spectre config tracking and the local world includes the
Comforts server config. `SpectreForgeMod.onPlayerLoggedIn` sends
prepared fragments of a nonempty sync map, followed by one empty frame.
It checks whether the server config data is empty, not the recipient's
channel availability. The sole registered discriminator #0 prepends no
fragment metadata: up to 1 MiB body each, unchanged, with an empty body
as the terminator. The joiner concatenates those chunks and reads a
VarInt-counted map of Java strings to VarInt-prefixed config byte arrays.

The observer verifies available bytes and bounded batches (4 MiB,
four fragments), reads only config labels and lengths, and discards raw
content after decoding. It does not open labels as paths, parse/load/apply
TOML, affect enforced settings, or acknowledge the data. Disconnect
clears partial batches and observations.

## Offline proof

`pack-optional-hud-network.encoder.java` invoked both original AppleSkin
writers, PuzzlesLib's exact record serializer, and SpectreLib's original
ConfigSync wrapper using the exact Java map writer references from
`SpectreConfigNetwork`. The prefix bytes came from audited registration.
The fixture uses only the local Java runtime and JARs, not a server
reboot or connection. `node --test client/addons/pack-optional-hud-network.test.js`
passes three tests including the original five frames, a multipart limit
case, and malformed-input rejection. Separately, the main integration
observed all three real startup streams in its existing exact-pack run.
