# Exact-pack Forge tier ordering

Forge 47.4.10 declares `forge:tier_sorting@1.0` as a SimpleChannel with
single clientbound PLAY discriminator 0. The original
`TierSortingRegistry.SyncPacket.encode` writes the ordered ResourceLocation
list with a VarInt size prefix. No reply is generated.

The only exact-pack mod call to `TierSortingRegistry.registerTier` found by
scanning class references in 115 top-level mod JARs and their nested JARs
(242 archives total) is `se.mickelus.tetra.TetraRegistries.<clinit>` in
`tetra-1.20.1-6.17.0.jar` (SHA-256
`261ea9e0a09b314f8db58d02e75a9f543238f2e3dfe950f605e592686f631e6f`).
Disassembly shows the actual name `tetra:maxed_forge_hammer` with
`List.of(Tiers.NETHERITE)` as the after dependencies and an empty before
list. Forge's native registrations supply wood → gold → stone → iron →
diamond → netherite, so there is only one dependency-respecting order.
No `data/forge/item_tier_ordering.json` override was found in those
archives or the exact unpacked server fixture.

`decodePackTierOrder` is a strict named exact-pack data observer only. It
checks the entire frame and only returns a frozen copy of the validated
sequence. It neither modifies tools, mining and world behavior nor sends
any replies. The generic Forge decoder still rejects modded entries.

`pack-tier-order-golden.java` directly calls Forge's original SyncPacket
writer offline on the independently audited IDs, with the Forge
SimpleChannel discriminator verified from registry source and placed
before the encoded body. Its original writer output is recorded as
`pack-tier-order-golden.hex`. No server was booted for this scoped task.

```sh
node --test client/addons/pack-tier-order.test.js
```
