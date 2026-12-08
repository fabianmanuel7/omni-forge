# Deep Aether entity fields: detached, not an admission capability

Target: `deep_aether:main@1`, not the separate `deep_aether:deep_aether` declaration.
PW2 9.3.0: original Deep Aether 1.1.7 SHA-256 `ab6bce474afa41edb53299d6ccbba6af22b881b7a7eab4988124ba6b6eff7feb`;
Aether's nested Nitrogen 1.0.12 SHA-256 `3a2a3c1eba2b96119fa98fa2f25ec2c67e55f30c967c33a408ba98729c3c90f8`.

`DAPacketHandler.register` registers DAPlayerSyncPacket then DAMoasyncPacket; neither call restricts direction.
Both inherit Nitrogen's SyncEntityPacket/SyncPacket. For the stock field bindings, the registered frame
contains the packet index, fixed big-endian i32 entity ID, FriendlyByteBuf UTF field name, fixed i32
type ordinal, presence boolean, and (when present) fixed signed i32 or boolean. A null value does not apply
the field. The narrow decoder accepts canonical original representations of the five known fields only.

* DAPlayerCapability: slider activation and scarf wrapping are booleans; wind-shield cooldown and
  blade-of-luck damage are signed ints. Blade updates save the previous damage and set the change flag.
* MoaEffectCapability: the Moa's effect amplifier is a signed int.
* Both packets resolve the target by the entity ID in the receiving level. A local player's mere existence
  does not prove it is the target. Client-side owner lookup and capability application are not installed.
  Packet registration does **not** establish an S2C-only channel: the original SliderEye uses Nitrogen
  Direction.SERVER for player field updates. This module does not implement any trigger or send any traffic.

The optional loaded-stock probe constructs a ServerPlayer and Aether Moa with their actual attached
capabilities, neither inserted into the level; no connection or gameplay action. For each of five bindings
it calls the holder's original packet factory, actual channel writer, actual concrete decoder, rewrites,
checks the original decoded tuple and uses the installed field consumer. The JS replay independently
decodes every original frame and compares getter history including old blade state. These are
server-side attached-object semantics and normal S2C packet representations, not a physical ClientLevel,
native C2S behavior, live world entrance or permission to announce this channel.

Capture gate: `OMNI_PW2_DEEP_AETHER_SYNC=1` with the original lab server and requirements/census;
replay: `OMNI_PW2_DEEP_AETHER_SYNC_DIR=<frames> node --test client/addons/pw2-deep-aether-sync.test.js`.

Verified in the 2026-12-08 disposable Forge boot: 18 original frames / 2 packet IDs / 5 attached
bindings, TSV SHA-256 `260ac17f1889cac0b6be8b9add21921085181f1ae893a404f440c44a81452901` (entity
IDs are boot-local; not a cross-boot identity). Both parser and original-frame replay tests passed.
