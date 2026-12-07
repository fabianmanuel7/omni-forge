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

## Registered channel and headless config state (PW2 fixture)

The native inventory lists exactly one entry for this channel: version `1`, absent client rejected, wire/registered ID `1`, `glitchcore.network.SyncConfigPacket`; encoder and decoder present, Forge registration direction unspecified. The dedicated-server join producer sends clientbound and the message handler returns immediately on the server side. This is not a login acknowledgement.

`Pw2GlitchCoreProbe` verifies the two actual keys in the initialized Linux `ConfigSync.CONFIGS_BY_PATH` map and uses each registered object's **`Config.encode()`** output, exactly as the join producer does. This distinction matters: the writer re-serializes the in-memory configuration, rather than copying the bytes of the files in `config/`. The probe constructs the original message, asks the original mixed-in handler's registered `SimpleChannel` to write it (including discriminator), and writes two frames only to the disposable fixture directory. No dispatch, client connection, or changes to the configured values. The optional `.sha256` sidecars derive independently from public fields of the loaded mod objects and the original `getSeasonProperties` result for all twelve enum members, using the exact float bit patterns.

`createGlitchCoreConfigHandler()` applies a successfully parsed config to one of two session-local slots. It retains immutable typed fields for fertility, weather, time and aesthetics, whitelisted dimensions and all twelve unique season-property records, not the original text. Unknown names, missing or duplicated sections/keys/subseasons, wrong types, invalid weather intervals, and unsupported TOML constructs fail without replacing the prior state. Limits are deliberate: two paths, 64 KiB of text per frame, 1,024 lines, 4,096 characters per line and 64 dimension keys. This is the shape of the complete stock corpus, **not a general TOML parser or a replacement for client rendering, crop, or weather simulation**. No reply, disk write, or channel advertisement. The original metadata-only observer remains distinct for its limited audit use.

From the repository root, with the disposable native captures:

```bash
OMNI_PW2_GLITCHCORE_FRAMES="$frames" OMNI_PW2_GLITCHCORE_ORACLE=1 \
  node --test client/addons/pw2-glitchcore*.test.js
```

Omit the oracle flag to validate just the two registered-writer frames (older probe), or both variables for the authored cases only. Never commit the server config frames or console logs. This test does not exercise a connected player or change the production profile.
