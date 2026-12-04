# KubeJS 2001.6.5-build.26 passive Architectury stage synchronization

Exact `kubejs-forge-2001.6.5-build.26.jar`, SHA-256
`1769312192fbf9d72f45054ba61130523bfb471b5f480a4bff8c210ec09400bb`.
`KubeJSPlayerEventHandler.loggedIn` and respawn call `Stages.sync()`,
which broadcasts `kubejs:sync_stages` inside Architectury to online
players. The compiled join code sends optional error notifications via
vanilla chat, not a second mandatory KubeJS plugin message. Typed
`kubejs:add_stage` and `kubejs:remove_stage` handle actual later deltas.

| Architectury ID | Packet body after the ResourceLocation envelope |
|---|---|
| `kubejs:sync_stages` | UUID (two BE longs), VarInt stage count, UTF stage labels |
| `kubejs:add_stage` | UUID (two BE longs), UTF stage label |
| `kubejs:remove_stage` | UUID (two BE longs), UTF stage label |

A full sync replaces the subject's stage set, even if empty. Deltas apply to
the referenced subject; a delta before the first snapshot is retained as
partial state rather than assuming the initial set. Decode must consume the
entire body before updating. Bounded label, player, stage and retained-memory
limits apply. Labels, UUIDs and stage contents are not emitted by the envelope
diagnostics. No outgoing traffic, script evaluation, stage grant logic or
other active gameplay. Arbitrary `send_data_from_server`, paint, UI error
requests and script reload stay outside the registered subset.

`createKubeJsNetworkReaders()` returns the exact Architectury Reader map.
`createKubeJsStageObserver()` additionally exposes `state()` and `clear()`.

Original Java packet writers produced four vectors (empty and nonempty sync,
add, remove) without starting a server. Run
`node --test omni-forge/client/addons/pack-kubejs-network.test.js`
with `OMNI_KUBEJS_STAGE_JAVA_DIR` pointing at the output of
`pack-kubejs-network-golden.java`: 3/3 passed.
