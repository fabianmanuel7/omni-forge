# Exact optional Art of Forging / Compass channels

Minecraft 1.20.1, Forge 47.4.10, Forged Through Time Multiplayer 0.5.1. Evidence is from exact class files, producer call sites, and the two Art of Forging Java decoder/encoder fixtures. No channel declaration or production test is made by this module.

| Channel | Exact version and JAR SHA-256 | Idle/startup conclusion |
| --- | --- | --- |
| `art_of_forging:aof_packets` | Forge network version `1.0`; Art of Forging `1.8.5`, `7b2878d782970576be36d785fda1e505d36221e576f5d3fe974bbfe4c3af326c` | No login sync. A genuine play-time visual update may reach an idle client that is tracking an affected entity. Both registered S2C messages have complete bounded passive readers. |
| `explorerscompass:explorerscompass` | Forge network version `1.0`; Explorers Compass `1.4.0`, `0d9a7705f39a9eac19c33e0fbe5422280048991a341dc0d9471bff32111c502c` | Only serverbound requests or a GUI result to the player who used the compass. Excluded. |
| `naturescompass:naturescompass` | Forge network version `1.0`; Nature's Compass `1.12.0`, `bc3601e9e050802569647de843fe9d3160934c5f31412cba62ca2ea8c1485197` | Only serverbound requests or a GUI result to the player who used the compass. Excluded. |

The two compass mods register 0 (initial search), 1 (teleport request), 3 (next search) and 2 (clientbound SyncPacket). The only constructors/senders of the last are the respective compass item's server-side use/right-click method. Each sends to the invoking player's connection. No player-login, tick, passive inventory or presence producer for either custom SyncPacket was found. Their version acceptance predicates both return true; that fact does not establish UI capability or require register/advertise.

Art of Forging uses one unsigned Forge discriminator and three BE f64 position values in order `x, y, z`:

- **0:** `LifeStealParticlesS2CPacket`; `LifeStealEffect` uses `PacketDistributor.TRACKING_ENTITY` after an in-world effect succeeds. It can therefore reach an observer who initiated nothing.
- **1:** `SoulChargedParticlesS2CPacket`; sent to the initiating player by the explicit in-game ability. The separate passive tick path calls the vanilla server particle broadcast, not this custom channel.
- Both original handlers render only. The headless observer retains the most recent typed visual event, counts observations, and sends no packet or gameplay input. Unknown bytes, nonfinite values or incorrect body lengths fail closed. A constant-pool scan of the other exact pack top-level JAR classes found no extra references to these channel producers or compass SyncPacket classes.

The original packet constructors and writers consumed and re-emitted both fixtures exactly. Reproduce with `bash client/addons/pack-optional-compass-network-fixture.sh /path/to/forge/libraries /path/to/art_of_forging-1.8.5-1.20.1.jar /path/to/java17/bin/java` and `node --test client/addons/pack-optional-compass-network.test.js`.
