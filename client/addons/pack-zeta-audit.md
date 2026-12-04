# Zeta flag protocol (exact Minecraft 1.20.1 pack)

This audit concerns `zeta:main@1`, not the separate `quark:main@4` UI and gameplay channel. Zeta `1.0-31` JAR SHA-256: `cd1786902a79434f8fd762d741019d9c8a79725fef7e30a89c153c934e1e6a9e`. The exact companion Quark `4.0-462` JAR SHA-256 is `c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478`. References to the named global flag manager/event/registration classes across the 242 mod archives (including nested JARs) were found only in those two JARs.

| Forge stage | Discriminator | Direction and behavior |
| --- | ---: | --- |
| Play | 0 | Server sends flag update |
| Play | 1 | Explicit client flag update (not requested or sent automatically here) |
| Login | 98 | Server sends local flags; Forge registration expects a response on non-integrated connections |
| Login | 99 | Client response with its own flags, not copied server flags |

`ZetaModInternalNetwork.init` registers these distinct stages and directions. `ZetaMessageSerializer` alphabetizes the message's public fields, so after the Forge discriminator the wire order is **signed big-endian i32 `expectedHash`**, **signed big-endian i32 `expectedLength`**, then **VarInt word count + big-endian u64 words**. Within each word, Java `BitSet` sets the least significant bit for the lowest flag index. The last serialized word is nonzero unless the array is empty. Private `loginIndex` is not part of this body; the existing Forge wrapper must handle the query identifier.

Zeta sorts flag names with Java String order and computes Java List.hashCode over those strings. The hash/length are schema checks, not authentication. `createZetaObserver()` decodes either server phase without replying or guessing what ordinal indices mean. To generate a real Zeta login response, `createZetaChannelFromLocalFlags(Map)` requires the caller to supply its **independent, truthful local map**, checks the incoming schema matches it, and uses only those local values to build #99. No fallback, empty ACK, remote bitmap echo, or default fixture values are supplied. The pure play writer returns bytes but never sends them. This module is not automatically registered and does not emulate Quark features, module settings, or interface behavior.

The isolated Forge 47.4.10 run loaded only the exact Zeta and Quark JARs, the diagnostic, and copies of the pack common TOMLs (Quark hash `ba418304ec921428e632a552ec4772687500fa3bdb7c82aa17b8b356b2819b03`; Zeta hash `b5ae0f1685b3136c29758855f06e1eb4fa9878ef78d25b7adcbcd88391074c86`). It supplied five wire samples from original Forge `IndexedMessageCodec` registrations, an actual slim-scope list of 262 names (231 true) and signed Java hash `-2112938341` (`0x820f1e9b`). This is local serializer evidence; no client logged into the fixture and no full-pack boot was attempted. The checked-in flag dump is test data, not an Omni capability manifest. Both tests also passed against freshly generated output.

```sh
node --test client/addons/pack-zeta.test.js
bash client/addons/pack-zeta-fixture.sh /absolute/forge/libraries /absolute/java17 \
  /absolute/eula.txt /absolute/mods 25582 /absolute/config
OMNI_ZETA_GOLDEN=/tmp/<printed-test-run>/golden.txt node --test client/addons/pack-zeta.test.js
```
