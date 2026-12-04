# FTB Library 2001.2.13 optional-UI-independent startup

Exact `ftb-library-forge-2001.2.13.jar`, SHA-256
`41810281b65336265cae2c88412022d02f2f0a3f28c66a06173d86f98acf14a7`.
`FTBLibrary.playerJoined` sends `ftblibrary:sync_known_server_registries`
inside Architectury's Forge event channel, from its actual known server cache.
It is the only FTB Library packet emitted by the audited startup path.
`FTBLibraryNet` also registers `edit_config` and `edit_nbt` clientbound and
`edit_nbt_response` serverbound, for explicit editing activity only; none is
registered by this passive module.

The body is a VarInt dimension count, that many actual dimension
ResourceLocations, then a VarInt displayed-advancement count. Each advancement
contains its ResourceLocation, Minecraft 1.20.1 chat Component (VarInt UTF JSON),
and Forge ItemStack (presence, numeric item ID, count, named compound NBT).
The Java handler replaces its library cache and sends no reply. This handler
retains a bounded immutable passive snapshot; icons use the exact negotiated
numeric item lookup. Component JSON is never rendered or executed. Icon NBT is
validated structurally and only its length is retained.

`createFtbLibraryNetworkReaders({itemName})` returns only this verified subtype
map for the staged Architectury dispatcher. It doesn't register a separate Forge
channel, acknowledge unknown messages, or handle FTB Teams/Quests subtypes.

The original Java writer ran without a game server on a three-dimension
empty-advancement fixture (`pack-ftblibrary-network-golden.java`). Additional
bytecode-derived fixtures cover actual item/advancement/Component shapes and
malformed frames; they are not a captured join. `OMNI_FTBLIBRARY_JAVA_DIR`
with generated fixtures and
`node --test omni-forge/client/addons/pack-ftblibrary-network.test.js`: 3/3.
