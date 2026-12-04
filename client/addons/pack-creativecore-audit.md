# CreativeCore 2.12.39 Forge channel: intentionally partial

Exact `CreativeCore_FORGE_v2.12.39_mc1.20.1.jar`, SHA-256
`3565ddea132785a044ddfca670610a870c976e52d47a957d0a5f1db78563d046`.
`CreativeCore.init` registers the eight packet classes below in order;
`CreativeNetwork` starts at index zero and registers without a declared
direction. The functional directions follow `executeClient`/`executeServer`.
No additional packet/GUI registration references appeared in the exact
top-level/nested mod archive scan; AmbientSounds references the config holder
registry.

| ID | Functional receive/action | Fields |
|---:|---|---|
| 0 | Serverbound configuration change, never sent here | String array, JSON object |
| 1 | Enabled configuration paths | String array, generic List of Strings |
| 2 | Configuration snapshot | String array, JSON object, ignore-restart boolean |
| 3 | Close a GUI layer and layers above it | Signed int layer index |
| 4 | Request to open a named GUI | String name, named-root CompoundTag |
| 5 | Dynamic GUI control update | String path, String control, unnamed typed-root NBT |
| 6 | Dynamic GUI update | String path, unnamed typed-root NBT |
| 7 | Set player inventory slot directly | Forge ItemStack, signed int direct inventory index |

Field order follows `CreativeNetworkPacket` reflection over the exact public
fields. Array/list lengths are fixed signed int32 (not VarInt); UTF lengths
are VarInt. The Field parser for generic Tag writes type byte and tag contents
without any root name, unlike the named CompoundTag parser. Java golden vectors
independently check IDs 1–6; ID 7 uses the already-audited Forge slot codec and a focused unit vector.

`createCreativeCoreObserver({itemName})` provides `observe` and `state`
only. It keeps valid config messages by path, recognizes the exact built-in
GUI creator names `config` and `clientconfig` as layer intents, and records
bounded immediate direct-inventory updates using the exact item resolver.
NBT is validated structurally; the observer does not evaluate arbitrary NBT
or perform game effects. Java layer close can send a reply to integrate real
GUI state; this passive profile sends no traffic. Runtime GUI sync resolution
depends on live Creative GUI/control registries. IDs 5 and 6 can be decoded for
audit, but the observer rejects them rather than assuming callback meaning.
Therefore **do not advertise `creativecore:main` as fully implemented**.

`pack-creativecore-golden.java` invokes the original reflection-based Java
writers without joining or starting a game server. The initial targeted suite passed 3/3. Set
`OMNI_CREATIVECORE_JAVA_DIR` to its output when running
`node --test omni-forge/client/addons/pack-creativecore.test.js`.

## Dedicated startup and scoped stock menu closure

`ConfigEventHandler.playerLoggedIn` subscribes to Forge's
`OnDatapackSyncEvent` (not `PlayerLoggedInEvent` directly). For a dedicated
player it sends ID 1 with enabled paths, then ID 2 with the configuration
snapshot, both from `CreativeConfigRegistry.ROOT`. The root holder path is
an empty string array; startup sends ignore-restart=false. No response is
required. Both handlers can refresh a configuration screen if already open,
but they never open one. The joining server doesn't send GUI actions here.

`OpenGuiPacket.openGuiOnServer` is called by explicit GUI creator flow. It
opens the vanilla menu first (`creativecore:container`, ID 46 in the exact
pack export; literal title is the creator's registered name), then sends a
custom ID 4 for the initial named layer. ID 3 and dynamic IDs 5/6 require an
active integrated menu/screen. The latter can be involved in UI setup or
traffic after explicit opening; no extra interaction is assumed.

`createCreativeCoreStartupReceiver({itemName, menuName})` is separate from
the offline observer. Pass actual vanilla `open_window`, `close_window`,
`respawn` and `login` events to `observeMenuPacket(name, packet)`; menuName
must be the verified numeric menu registry lookup. Pass the channel body to
`receive(data, report)`. It detects the ordered root config pair, retains
the settings, and reports `creativecore_startup_config_synced` without
returning any traffic. It binds only `config` or `clientconfig` to the matching
vanilla menu + server ID 4 pair. For a matching actual server closure of its
only implemented layer (index 0), `receive` returns one exact five-byte
ID 3 echo and forgets that layer; an unmatched, duplicate or out-of-range
close sends nothing. It never initiates a GUI and does not export a policy
handler. Dynamic paths still fail closed. This is support for startup and a
narrow passive GUI lifecycle, not support for arbitrary CreativeCore menus.

The original Java constructors for the root startup pair and zero-index layer
close now produce three additional vectors. The focused suite passed 4/4
against these plus the earlier vectors, without restarting or joining a server.
