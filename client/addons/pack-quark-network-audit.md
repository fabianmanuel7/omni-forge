# Quark 4.0-462 channel

Exact Quark Forge 1.20.1 JAR SHA-256: `c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478`. Exact Zeta dependency 1.0-31 SHA-256: `cd1786902a79434f8fd762d741019d9c8a79725fef7e30a89c153c934e1e6a9e`.

`QuarkNetwork.init` creates `quark:main@4` through its own Zeta network handler, not the `zeta:main@1` flags channel. Both version predicates require exact version `4`. All 17 registrations are in Forge play, with no login payloads. Forge writes a single discriminator byte. Zeta writes supported public fields in name order, excludes unsupported field types, and uses vanilla codecs for the basic Minecraft datatypes.

| ID | Direction | Wire fields after discriminator |
| --: | --- | --- |
| 0 | C→S | Sort inventory: boolean forcePlayer |
| 1 | C→S | Inventory transfer: booleans restock, smart |
| 2 | C→S | Double door: packed BlockPos |
| 3 | C→S | Harvest: packed BlockPos. Java's public InteractionHand field has no codec and is omitted |
| 4 | C→S | Request emote: Minecraft UTF string |
| 5 | C→S | Change hotbar: big-endian signed i32 bar |
| 6 | C→S | Rotation lock: boolean presence; if present, two i32s for 3D direction value and half |
| 7 | C→S | Item sharing request: Forge ItemStack |
| 8 | C→S | Bundle scroll: i32 containerId, f64 scrollDelta, i32 slotNum, i32 stateId |
| 9 | C→S | Backpack: boolean open |
| 10 | C→S | Matrix enchanter: i32 arg0, arg1, arg2, operation |
| 11 | C→S | Crate scroll: boolean down |
| 12 | C→S | Variant update: Minecraft UTF string |
| 13 | S→C | Variant restore: Minecraft UTF string |
| 14 | S→C | Emote: Minecraft UTF string, 16-byte UUID, signed i32 tier |
| 15 | S→C | Trident visual update: Forge ItemStack, signed i32 entity ID |
| 16 | S→C | Shared item: 1.20.1 JSON chat component (UTF), 16-byte sender UUID, Forge ItemStack |

All four inbound layouts are implemented. Variant restore does not trigger the serverbound variant action in Java. No packet asks for a reply. The observer retains the latest observation per kind, including typed stack identity and bounded NBT bytes, with bounded decoded chat and UTF lengths. The observer keeps the chat component as data only; it neither evaluates the component nor follows its links or actions, and reports only event kind/count. It does not track entity lifecycles or animate emotes, render chat, place blocks, emulate menus or implement outbound actions. It fails closed on unknown IDs, wrong direction, truncation, trailing bytes, bad JSON, or a bounded resource limit.

Java originals: isolated Forge 47.4.10 loaded exactly Zeta, Quark and a diagnostic, with copies of the pack common configs. The original Forge IndexedMessageCodec generated one sample for every registration, including all four clientbound shapes, NBT-bearing ItemStack data, multibyte UTF and signed i32. The diagnostic emitted bytes only; no client logged in and no full-pack join is established. These local runtime item IDs are specific to the fixture.

```sh
node --test client/addons/pack-quark-network.test.js
bash client/addons/pack-quark-network-fixture.sh /absolute/forge/libraries /absolute/java17 \
  /absolute/eula.txt /absolute/mods 25581 /absolute/config
OMNI_QUARK_NETWORK_GOLDEN=/tmp/<printed-test-run>/golden.txt \
  node --test client/addons/pack-quark-network.test.js
```
