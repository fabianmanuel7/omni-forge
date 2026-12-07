# Dedicated Forge login preparation: metadata-only lab

On Forge 47.4.20, the modded, remote-connection branch of
`net.minecraftforge.network.HandshakeHandler` builds its outbound queue with
`NetworkRegistry.gatherLoginPayloads(LOGIN_TO_CLIENT, false)`. The boolean is
the local/in-process connection flag, not the server's authentication mode.
The separate `tickServer()` posts `PlayerNegotiationEvent` for the actual
authenticated profile, then dispatches the queued messages. The fixture
invokes only **the queue's real serializers**. It does not create a connection,
post a player event, send a reply, or prove login.

In the existing disposable registry-export harness, also set
`OMNI_PW2_EXPORT_LOGIN_MANIFEST=1`. No live server or AWS service should load
this diagnostic. The probe runs a single time at startup, with the harness's
pinned original mod set plus the existing fixture mod. It requires the
fixture world name, loopback bind, online mode, secure profiles, whitelist and
disabled RCON. **Do not run this collector as a passive production observer**:
the mods' own payload suppliers execute and may allocate memory, consult mod
state, or throw. A fresh fixture process belongs to every experiment.

`pw2-login-manifest.tsv` has an ordered row per queued Forge frame: local
sequence index, channel, known Forge SimpleChannel discriminator (otherwise
`-`), response requirement, byte count and SHA-256 of the readable payload.
The SimpleChannel discriminator, where audited, is one unsigned octet in
`IndexedMessageCodec.lambda$tryEncode$4`; no arbitrary payload prefix is
saved. No mod-supplied free text, raw bytes, config values, tokens or
player identifiers are written. Hashing uses an 8 KiB scratch buffer and
never advances the Java packet cursor. It does not retain or claim ownership
of the mods' buffers. Bounds: 2048 rows, 16 MiB per payload, 128 MiB total
read, 256 KiB TSV. Output is published atomically; a nonfatal exception
is reported by class only, without a partial successful capture. These
bounds apply after Forge constructs the stock list, not to memory allocated by
the mods themselves.

Sequence describes **one observed run**, not a stable registration order or
a compatibility allowlist. Even a complete metadata capture cannot show
socket handshakes, authenticate a player, confirm that each handler understood
its message, capture unrelated raw/per-player queries, or confirm play.

## Actual PW2 9.3.0 / Forge 47.4.20 result

303 unmodified stock JARs, plus the fixture mod which registers no channels;
371 mod IDs including the probe, full Forge status. One local STATUS query
succeeded. No client attempted login; there were **zero player joins**. The
dedicated Java 17 process reached `Done (59.397s)!`, received `stop`, saved
all dimensions and exited successfully, without a forced kill.

73 queued frames / 71 requiring a response; 1,641,893 bytes of inner data in
total. Largest individual frame was 599,527 bytes (FML registry snapshot).
SHA-256 of the sanitized per-run TSV:
`271d65e095cddeec5bf48e8a253d4118eafda7217c681b7e11aff284215561ac`.

| Queue index | Channel and role | Count | Response required |
|---|---|---:|---|
| 0 | `tacz:handshake`, 400 bytes | 1 | yes |
| 1 | `tacztweaks:handshake`, 443 bytes | 1 | no |
| 2 | `fml:handshake` discriminator 5, mod metadata | 1 | no |
| 3 | `fml:handshake` discriminator 1, ModList | 1 | yes |
| 4–31 | `fml:handshake` discriminator 3, registry snapshots | 28 | yes |
| 32–67 | `fml:handshake` discriminator 4, server configuration | 36 | yes |
| 68–71 | `framework:handshake` discriminator 3, 26,719 / 8,241 / 2,629 / 1,664 bytes | 4 | yes |
| 72 | `backpacked:play`, a **login** message despite its name, 360 bytes | 1 | yes |

At the measured revision (373eee6), even after implementing all mandatory
STATUS channels, the inner mod-login branch of `client/fml3.js` accepts only
already negotiated channels. Its map is empty before ModList; it therefore
could not accept the observed first TaCZ packet. It also always expects a
reply buffer, which would not model TaCZ Tweaks' no-response message.
These are data/phase model mismatches, not authentication issues. A proper
implementation needs a *specific* early-login decoder and an optional/no-reply
contract for the exact version and message, validated with the original
writers and expected registry semantics. Do not acknowledge opaque data,
mark play as negotiated early, patch out validation, or infer a capability
from its name. Current session compatibility, RAM after login and EC2
suitability remain unverified.
