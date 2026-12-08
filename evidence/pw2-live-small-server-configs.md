# PW2 9.3.0: three passive Forge configuration receivers

The opt-in descriptor in [pw2-small-server-configs.js](../client/addons/pw2-small-server-configs.js) contains **configuration-file readers only**. It advertises no mod, recipe, registry or PLAY-channel implementation. [Source registration and exact original JAR identities](pw2-config-queue-next.md).

| Exact server file | Jar version | Retained values after validation |
| --- | --- | --- |
| charginggadgets-server.toml | 1.11.0 | general.chargerMaxEnergy, TOML integer 0..2147483647 |
| lost_aether_content-server.toml | 1.2.3 | “Animal Tweaks” table, two booleans for wing colors and animal sounds |
| xptome-server.toml | 2.2.1 | Integer max_xp 1..2147483647, double retrieval_percentage 0..1, three retrieval/storage booleans |

**Contract.** Stateless frozen readers construct separate immutable projections, only after the last line passes. The caller owns per-session retention and sequence/duplicate/acknowledgment handling. No saver, logging of operator values, filesystem access, entity/item/XP mutations, or outbound packet is present in a reader. The only supported TOML subset is stock-form tables, plain named assignments, decimal integers/floats with optional sign, exponent (floats), digit separators, true/false, LF/CRLF and comments. Alternate generic TOML representations, even when semantically equivalent, may be rejected. Reordering assignments and documents is valid; reordering the upstream Forge handshake is not granted. Bounds: 8192 document bytes, 128 lines, 2048 UTF-16 units per line, and 64 characters per numeric token. Unsupported text, invalid UTF-8, BOM, wrong tables, extra/missing keys, duplicate assignments and scalar type substitutions fail closed.

**Native comparison (2026-12-08).** Revalidated the complete 36-record manifest from one disposable stock boot using the existing verifier before extracting records. Charging Gadgets was index 35 (112 TOML bytes), Lost Aether Content 51 (462 bytes), XP Tome 64 (1053 bytes). These indices and byte counts are evidence from one boot, not allowlist conditions. Three exact original packet documents and seven altered documents produced matching typed field digests under the Java oracle and JS receiver, including integer boundaries, reordered keys, fractional values, exponent form and negative double zero. The oracle loads **NightConfig core + TOML 3.6.4**, pinned by hash; it compares JVM Integer, raw IEEE-754 Double bits and Boolean values, not just syntactic validity. No assertion of a mod-bus effect or joined player follows from this comparison.

To reproduce without modifying a world or contacting a server:

```sh
node --test client/addons/pw2-small-server-configs.test.js
node tools/pw2-small-server-config-crossread.js <verified-stock-frame-directory> <stock-libraries-directory> [jdk-java]
```

The cross-read does not open a socket or emit original configuration contents. It covers three named files, not all 36, and is not an admission test.
