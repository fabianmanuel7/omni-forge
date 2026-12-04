# Polymorph channel audit

Exact local modpack JAR: `polymorph-forge-0.49.10+1.20.1.jar`, SHA-256 `cbe63a0a1cb6ae8dbc0e29bb96d149a137cd4e714b295fa49d230994091d157f`. `PolymorphForgeNetwork.setup` names `polymorph:main` and both sides require version `1`. Its registration post-increments from zero. Forge `IndexedMessageCodec` encodes a one-byte discriminator.

| ID | Intended direction | Payload and Java behavior |
| --- | --- | --- |
| 0 | S → C | Widget recipe-list snapshot (recipe and output per row, optional selected key) |
| 1 | S → C | Resource location; highlight the recipe in the widget |
| 2 | S → C | Player recipe-list snapshot with the same wire format as ID 0 |
| 3 | S → C | 1.20.1 packed BlockPos then selected recipe resource location |
| 4 | C → S | Resource location; select a recipe in the current player menu |
| 5 | C → S | Resource location; select persistent block-entity recipe for the current context |
| 6 | C → S | Resource location; select a recipe for the open stack-backed context |
| 7 | C → S | Boolean add/remove listener for the current supported open menu; no position or menu ID on wire |

The Java sender emits no body for an empty list. Otherwise it writes a signed big-endian i32 count, then (resource location, Forge ItemStack) for each row, followed by a resource location only if selected. There is no optional-present boolean. Unrecognized/clientbound-inappropriate IDs, noncanonical counts, trailing bytes, and truncated payloads are rejected. Bounds come from the shared recipe slot/NBT reader, packet limit, 1,024 list entries, and a 512-position observer cache. Block positions should be cleared when changing worlds through `resetBlockSelections()`. The observer keeps received values; no recipe lookup, output crafting, graphical menu/widget state or capability simulation is claimed.

`encodePolymorphRequest` returns bytes for explicit player, persistent, stack, and listener request types. It does not send them, validate current menu semantics, or schedule responses. No incoming packet asks for a direct response; serverbound letters represent actions in a client UI. This module is not registered as general channel compatibility.

Bytecode and nine goldens from the exact mod's original encoder registration were checked. The Forge 47.4.10 Java proof loaded only the real Polymorph JAR (with its embedded dependency) plus an isolated diagnostic and encoded all eight discriminator IDs, including empty and nonempty list forms. No client logged in. Tests validate both directions and an additional synthetic bounded NBT example; golden item IDs are the local slim registry's numeric IDs, not asserted as full-pack identities.

```sh
node --test client/addons/pack-polymorph.test.js
bash client/addons/pack-polymorph-fixture.sh /absolute/forge/libraries /absolute/java17 \
  /absolute/eula.txt /absolute/mods
OMNI_POLYMORPH_GOLDEN=/tmp/<printed-test-run>/golden.txt node --test client/addons/pack-polymorph.test.js
```
