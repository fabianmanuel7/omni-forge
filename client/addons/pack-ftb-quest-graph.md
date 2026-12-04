# FTB Quests 2001.4.22 passive graph receiver (Forge 1.20.1)

The audited exact JAR is `ftb-quests-forge-2001.4.22.jar`, SHA-256
`9ea9d159a78a2724cfe0457b024680fdb52a2126eff9cfa5280a30578f647a68`.
Architectury SimpleNetworkManager sends `ftbquests:sync_quests` as the
prefix for the body directly produced by `BaseQuestFile.writeNetDataFull`.

The receiver reads the full body in the order native Java does:

1. Task and reward tables map ResourceLocation to a VarInt native type number.
   The number is not fixed or copied back to the server.
2. Root configuration includes the FTB-specific stack type (not the vanilla
   stack encoding used for QuestObjectBase icons).
3. A directory allocates IDs for tables, named groups, chapters, quests,
   typed tasks/rewards, and links. IDs remain exact 64-bit hex strings. The
   default group ID zero is implicit, and has its own chapters but no body.
4. The second pass reads weighted tables, named group records, and chapters.
   A chapter contains its quest bodies and then its links; each quest body is
   followed immediately by all of its task bodies and then reward bodies.
5. Trailing data, truncated structures and unknown attached subtypes fail.
   Unused resource IDs in the native type table do not claim implementation.
   There is a one-MiB parent packet bound and a separate 16,384-node bound.

`readPackFtbQuestGraph(reader)` is a pure receive decoder and emits nothing.
It never resolves an icon URL, invokes script or command rewards, interacts
with a menu, claims rewards, or sends team/progress requests. A profile
should report only graph counts, not the optional raw labels, descriptions,
or command payload decoded as inert data. The current selected leaf types
are scoped to the exact fixture, not all variants of the mod.

## Evidence

A local Java Forge Confirmación v19 session produced an actual 370,985-byte
body, SHA-256 `eaeee937a31e484eeec114ed572bb537c0fd8f82bb2dacfe14c1a75369a8d78d`.
The reader consumed it byte-for-byte, yielding four groups (including the
default), 16 chapters, 606 quests, 1,056 tasks, 861 rewards, and zero
quest links/reward tables. The captured bytes are intentionally not shipped.
The optional private fixture test can be run with
`OMNI_FTB_QUEST_GRAPH_LOCAL_FIXTURE=/path/to/local-body.bin node --test client/addons/pack-ftb-quest-graph.test.js`.
Synthetic bounded fixtures additionally cover a link, chapter image, weighted
reward table, loot crate and alternate per-quest flags.
