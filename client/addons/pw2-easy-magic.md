# PW2 9.3.0: Easy Magic enchanting hints

The mandatory Forge channel is **`easymagic:1@1`**, with one index, **0**.
Its census leaves transport direction unspecified; the original
`EasyMagic.registerMessages` uses PuzzlesLib V2 **TO_CLIENT**.
The registration is `S2CEnchantingDataMessage` and rejects an absent mod.
No serverbound codec is implemented or advertised.

## Exact message and source

EasyMagic v8.0.1 JAR SHA-256
`235a2b0be24bc83a89253e0ee4fc973abfc7cc7caed0fdd698dd139ba91ec367`.
PuzzlesLib v8.1.36 Forge JAR SHA-256
`103f1d46c16023e346802a9b2024db885cf8dc3a43ee5106bcd5ed8165073efd`.

After the original Forge indexed discriminator, the codec writes the
signed byte container ID and exactly three lists in slot order. Each list
is a nonnegative signed-byte count, followed by one big-endian signed int
registry ID and one big-endian signed short level per enchantment.
Maximum complete frame: 2,291 bytes. Both independent authorities and
reader/writer fixtures are needed to interpret the registry IDs; these
integers are **not** EnchantmentHelper NBT names or static vanilla IDs.
The producer is `ModEnchantmentMenu#sendEnchantingData`: the server computes
three lists from its configured hint mode and sends only to that menu's
ServerPlayer. The light client neither computes nor selects enchants.

## Real window authority

`EnchantmentTableBlockMixin#use` calls ordinary `Player#openMenu(MenuProvider)`,
not `NetworkHooks.openScreen`. The Forge-patched `ServerPlayer#openMenu`
passes the current counter to the provider, sends vanilla
`ClientboundOpenScreenPacket` with that container and `menu.getType()`,
then initializes and sets the server container. `nextContainerCounter`
increments with `(counter % 100) + 1`, so the original sender's values are
1–100. The Easy Magic provider builds `ModEnchantmentMenu`, whose
`getType()` returns `easymagic:enchanting`; the mod's client setup registers
`ModEnchantmentScreen` for that exact type. A value sent early (e.g., menu
construction has its own listener ahead of the open packet) does not
establish a menu.

Only an actual physical vanilla OpenScreen in validated PLAY can arm that
view. It must resolve by numeric ID **and** reverse name through the
same-session, snapshot-pinned 257-entry menu registry (the stock native
probe verifies Forge snapshot/BuiltIn equality). Exact container ID must
also still match. Other opens, closing, respawn, death, disconnect and
opaque Forge screen openings invalidate the view. There is no title-based,
named-event, detached-data or stale-session fallback that opens it.
No menus are sent, clicked or displayed.

The original S2C handler checks actual `ModEnchantmentScreen` plus exact
`player.containerMenu.containerId`, then replaces the three backing tooltip
lists. We passively replace the three lists at once, resolving numeric IDs
via current 140-entry enchantment authority. Unrelated/stale frames do not
apply hints. Unknown or conflicting identities on the matching screen are
rejected before any change. Reports contain only choice counts. No packet,
inventory mutation, renderer or GUI is invoked.

## Native proof and replay

In a disposable stock boot, `Pw2EasyMagicProbe.capture(Path)` reads the
actually registered SimpleChannel and stored PuzzlesLib decoder for the
sole index. It calls writer → decoder → writer with byte equality and
exhaustion, not the handler/dispatcher. Four stock samples: empty, mixed
vanilla, container 100, and Create Capacity. The independent menu and
enchantment collectors check current snapshot names, IDs and objects; the
enchantment collector checks all 140 rows against BuiltInRegistries with
no aliases, overrides or blocked IDs.

Replay using the native capture's `pw2-stock-post-frames` directory:
```sh
OMNI_PW2_EASY_MAGIC_VECTORS="$FRAMES/easy-magic-native.txt" \
OMNI_PW2_EASY_MAGIC_NATIVE_DIR="$FRAMES" \
  node --test client/addons/pw2-easy-magic*.test.js
```
The replay tests run the production JS session phase, negotiator, registry
installers, physical open parser and handler using original bytes; no
network is opened. This does not claim a genuine player enchantment action
or all mandatory channels of the pack are supported.

The checked-in four native vectors plus stock ID receipts
(`pw2-easy-magic-vectors.txt`, SHA-256
`4d3ffb00851cf6e01a49b15baf1394af8c4f6c3394835212dce7e38a3b493d3d`)
come from the registered same-boot codec. The unit cross-read uses these by
default. A separate run with all 28 native registry frames also exercised
the complete `runSession` entrypoint; two physical-window hints applied,
named-only or stale windows did not, and no custom payload was written.
