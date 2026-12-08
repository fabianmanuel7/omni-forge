# LR Tactical: one typed Forge server-config receipt

Pinned: Prehistoric World 2 9.3.0, Forge 47.4.20,
`lrtactical-forge-1.20.1-0.4.4.jar`, SHA-256
`0cde358e4828d5781ec4feb30f8a5b08efaea94a0b103670e4c766d6ce54ed1c`.
`me.xjqsh.lrtactical.EquipmentMod.<init>` registers
`ModConfig.Type.SERVER` using `config.ServerConfig.init()`. That original
method declares exactly these four keys:

| Table | Key | Native type | Inclusive range |
| --- | --- | --- | --- |
| `["flash shield"]` | `flash_shield_max_durability` | Integer | 1–32767 |
| `["flash shield"]` | `flash_shield_cooldown` | Integer | 20–32767 |
| `[throwable]` | `flash_shield_cooldown` | Double | 0.01–2.0 |
| `[melee]` | `melee_max_target` | Integer | 1–512 |

The repeated key spelling is original. The mod binds the second occurrence
to `CROUCHING_INIT_SPEED_PERCENT`, not the first occurrence's holder.
There are no direct references to `ModConfigEvent` or `IConfigEvent` in
this JAR. This is an audit of the mod's typed fields, not a claim about every
listener elsewhere in the pack.

The receiver only accepts these sections and complete typed fields. Sections
may be reordered but never repeated. The parser returns deeply frozen
per-session state without logging or writing configuration, enabling actions,
registering a PLAY channel, or treating all TOML documents as compatible.
The independent test reads the four real Forge ConfigValue holders after
the original config has loaded, including the raw IEEE-754 bits for the
Double. The native fixture emits only a digest.

From the repository root, use the disposable stock post-login exporter with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 OMNI_PW2_FORGE_CONFIG_QUEUE=1 OMNI_PW2_TOMS_CONFIG_VIEW=1 OMNI_PW2_LRT_CONFIG_VIEW=1`.
Point the config cross-reader at that boot's frame directory, full stock
libraries, and matching Java 17 binary. It compares the original queue
records and changed documents with NightConfig, and compares both mods'
stock loaded-state digests independently. It does not modify a live world
or prove a socket reached the Forge configuration stage.
