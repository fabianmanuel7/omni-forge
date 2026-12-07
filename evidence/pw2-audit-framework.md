# PW2 9.3.0: Framework 0.8.0 post-ModList login configuration

- Forge 47.4.20 / Minecraft 1.20.1; channel `framework:handshake@1`.
- Original JAR: `framework-forge-1.20.1-0.8.0.jar`, SHA-256
  `37c267f46d8b8dfa81bae8c9fa9fa6467e456cadecae10722ee91b43437f25a0`.
- Applies **only** to the four stock ID 3 configuration messages. This is
  not a profile declaration or support for login-data message ID 2 or PLAY.

## What a real client does

`S2CLoginConfigData` serializes a ResourceLocation followed by a
VarInt-length byte array. The registered message discriminator is one byte
(3), not part of the config body. `FrameworkConfigManager` resolves the
registered synchronized config by key; its client-side `loadFromData`
parses NightConfig TOML, checks and if necessary corrects its spec, publishes
its properties under a lock and posts the LOAD event. The message handler
waits for the main-thread result. In 0.8.0 its failure branch requests a
disconnect before falling through to the common reply instruction; that
fall-through is **not** treated as successful application here.

## Small, exact-stock projection

| Registered config | TOML bytes | Settings | Inner frame bytes |
|---|---:|---:|---:|
| backpacked:backpack | 26,695 | 42 | 26,719 |
| backpacked:server | 2,608 | 12 | 2,629 |
| backpacked:augments | 1,641 | 6 | 1,664 |
| refurbished_furniture:server | 8,209 | 27 | 8,241 |

An isolated Forge boot produced these four frames with the original
writers and encoded a Framework acknowledgment to the single inner byte
`01`. All four bodies matched their respective stock TOMLs byte-for-byte;
the captured keys, lengths and complete SHA-256 values are in the
[writer summary](fixtures/pw2-stock-post-login.json). All five focused
tests passed with both the true writer capture and stock sources present.
The test replayed the four frames in reverse order to check key-based
selection, not dependence on their observed order.

The optional decoder compares raw key bytes, enforces canonical lengths and
exact packet end, and hashes the received body against its registered stock
document. It exposes the corresponding pre-parsed immutable values only
after an exact match. The four trees contain all 87 leaf settings (including
array values), extracted with Python's standard `tomllib` and independently
compared with `@iarna/toml` against each official file. A comment-only change
is conservatively refused; this decoder does not emulate NightConfig's
general correction rules. The runtime need not retain 39,153 bytes of source
TOML or construct a TOML syntax tree on each session. The immutable trees are
shared, not free; this is a design property, **not a process RSS benchmark**.

`createPw2FrameworkConfigSession(applyConfig)` returns a per-session,
login-only candidate. Its local sink must install the settings into the
relevant consumers and return exactly `true` synchronously before an ID 1
acknowledgment can be produced. The candidate tracks at most four receipts;
an unknown key, changed document, duplicate, failing or async sink yields no
acknowledgment. An integrating caller is responsible for the semantics and
atomicity of its own load hooks; a no-op sink is **not** a complete
implementation of those events. No live profile enables this candidate,
and it cannot answer unrelated login data. No account, whitelist entry,
player login or EC2 service is involved.

## Reproduce

The [stock writer summary](fixtures/pw2-stock-post-login.json) contains
sizes and SHA-256 values, not the raw TOML. Run the disposable writer lab,
then perform the byte-level replay:

```sh
OMNI_PW2_STOCK_CONFIG_DIR=/absolute/path/to/stock-pack/config \
OMNI_PW2_POST_LOGIN_FRAME_DIR=/absolute/path/to/disposable/capture \
node --test client/addons/pw2-framework.test.js
```

Each of the four source TOMLs can be checked independently of the captured
frames. Without the corresponding environment variable the affected replay
is explicitly skipped, not reported as a live or writer-positive test.
