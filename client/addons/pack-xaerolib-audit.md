# XaeroLib exact Forge PLAY audit

XaeroLib 1.7.1: identical embedded artifact in pinned Xaero Minimap 26.4.2
and World Map 1.45.0, SHA-256
`ed0b37a56c21b7ae7e502697d0ec9ff4290c208ec3e9fdcf303585e58bc340d2`.
Forge 47.4.10 advertises `xaerolib:main@1.0` in the actual loopback pack
inventory. XaeroLib's channel is distinct from both map channels.
`PacketRegister` and `ConfigPacketRegister` assign the byte-prefixed
discriminator sequence 0–8. Forge selects a single PLAY direction when only
one of the two consumer callbacks is registered, and allows both when there
are both. There are no login-phase types on this channel.

| ID | Direction | Exact body / passive handling |
| -- | -- | -- |
| 0 | S2C | Server presence notification; one marker byte `01`. Native client sets local presence, no acknowledgment or auth response. |
| 1 | S2C | Dimension presence notification; one marker byte `01`. Native client sets level presence, no response. |
| 2 | Both | Named compound NBT with string `c`, the config-channel resource ID. Adapter tracks the received context only. |
| 3 | S2C | Named compound NBT with `o` option-ID-to-tag compound and `r` byte reset flag. Holds typed latest observations without applying policy or settings. |
| 4 | Both | Named compound NBT with `i` profile ID and `o` option compound. Only receive is implemented. |
| 5 | Both | Named compound NBT with `e` list of `i` IDs and `n` names, optional `d` default enforced profile ID, `r` reset byte. Holds the exact received values; does not infer or grant permissions. |
| 6 | C2S | On-demand profile request. No inbound allowance or outbound generation. |
| 7 | Both | Named compound NBT with `i` profile ID. Incoming notification only; no profile deleted by the headless observer. |
| 8 | C2S | Profile creation. No inbound allowance or outbound generation. |

`ServerPlayerConfigSynchronizer.handleLogin` sends #0 and traverses registered
config channels. It selects the channel with #2 and sends server profile
editing info (#5), including an explicit empty reset with no permission,
and sends any configured enforced options (#3). The #1 sender is a server
level notification in XaeroLib's PlayerList mixin. The callbacks for these
messages read/update Java local state and do not send any reply.
`ClientConfigSynchronizer.ensureOutputChannel` is part of explicitly initiated
profile actions, not an automatic response. It is not called by this adapter.

This passive module observes actual wire fields; it does not log untrusted
value contents, manufacture config notices, enforce/fabricate permissions,
send profile operations, or modify Minecraft/game account authentication.
Received option tags are bounded by packet size and NBT depth/node counts,
and event retention is capped at 64 rows / 2 MiB wire bytes. Session reset
clears observed state and respawn resets the level notification flag.

`pack-xaerolib-encoder.java` runs the original pinned writers without
networking and generated eight test vectors spanning all seven S2C IDs, both
profile-info reset forms, an unset option, and genuinely Java modified UTF
with non-BMP text. The discriminator prefix is from bytecode registration.
`node --test client/addons/pack-xaerolib.test.js`: three tests pass.
