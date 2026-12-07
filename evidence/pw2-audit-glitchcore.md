# PW2 9.3.0: GlitchCore config-sync wire audit

Scope: test-only, passive receive-path implementation. No Forge profile advertises this channel; there was no game server, network login, session verification or config application in this audit.

- Exact local file `GlitchCore-forge-1.20.1-0.0.1.1.jar`: SHA-256 `e42a8b513da08a910c133caeafad9fc2fcc22fdaaa2eb3e2516e9112a5a0db61`.
- `ConfigSync.register` creates `glitchcore:config_sync` and registers one `SyncConfigPacket` with Forge's `MixinPacketHandler`; the mixin starts its counter at 0 and uses `incrementAndGet`. The channel's advertised version is the exact string `1`. The Forge 47.4.20 `IndexedMessageCodec` uses a single discriminator byte.
- The observed protocol shape is ID 1, VarInt-prefixed UTF-8 config identifier, then a VarInt-prefixed UTF-8 config byte array. `PlayerLoggedInEventHandler` sends it to the connected player via the PLAY channel. The client reload is local; there is no application-level response. The passive JS observer does not reproduce config state or gameplay behavior.
- `SereneSeasons-forge-1.20.1-9.1.0.3.jar` SHA-256 `650c35858d335d45adea5445ffaed25ccd433f5cbfe4936ac2694b250177b674`. Its `ModConfig` registers `sereneseasons/seasons.toml` and `sereneseasons/fertility.toml` with GlitchCore. Those are treated as two fixed identifiers; Slash and Windows separator spellings are accepted, not used for filesystem operations. Unknown identifiers and noncanonical framing are refused, with a 64 KiB local text limit. Config contents never enter observations or persist in this decoder.

## Evidence and reproduction

Three small authored TOML test inputs were run through the exact Java packet writer and the verified Forge byte prefix. The transcript is `client/addons/pw2-glitchcore-writers.hex`, SHA-256 `6b973120657faacd2874d6c661303148419689094c3b047e5ad9c5fba18040fd`. The same writer and JS decoder were also used on the two stock local fixture files (6,778 and 485 bytes); only the small authored vectors are checked in.

With Java 17 and an already-prepared official PW2 server fixture:

```bash
pack=/absolute/path/to/pw2-server-fixture
jdk=/absolute/path/to/jdk17
libraries="$pack/libraries"
forge="$libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
cp="$forge:$pack/mods/GlitchCore-forge-1.20.1-0.0.1.1.jar:$(find "$libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
classes=$(mktemp -d)
"$jdk/bin/javac" --release 17 -proc:none -cp "$cp" -d "$classes" client/addons/pw2-glitchcore-encoder.java
"$jdk/bin/java" -cp "$classes:$cp" omniforge.fixture.Pw2GlitchCoreEncoder > "$classes/vectors.hex"
cmp "$classes/vectors.hex" client/addons/pw2-glitchcore-writers.hex
node --test client/addons/pw2-glitchcore.test.js
```
