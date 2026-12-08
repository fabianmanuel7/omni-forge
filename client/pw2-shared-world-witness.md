# One detached PW2 observer, two read-only projections

`attachPw2SharedWorldWitness(client, acceptLogin, takeOwner)` is opt-in and has no normal-session import, register/announce function, sender, replay socket, or world simulator. Use only before the first PLAY packet from the pinned 1.20.1 client; the existing session owner must verify the physical login. The one-shot FML callback is called once with that socket, and exactly one `startPw2WorldEntityWitness` claims its token. The combined Lootr and Lost Aether observations share its registry, numeric-ID/UUID/profile indexes, and exact immutable spawn and level identities; each receiver stores only its own weak-keyed values. A wing update for a proven cart or a cart update for a proven FlyingCow/Phyg does nothing to either. Unproven targets stop the observer instead of manufacturing absence/capabilities.

`cart(id)`, `wing(id)`, `player()` and `sectionRequest()` read immutable snapshots. The last three return no value before a corresponding observation. Cart state starts closed only for a proven original cart spawn. The section is merely the last request witnessed for that local-player epoch, not an executed render or queue of dirty chunks. Disconnect/phase change, stream errors, inconclusive frames and overly large bundles retire the entire observer; it does not close or control the underlying client. Raw data is not saved. A completed earlier snapshot is not a continuing assertion about the world.

### Actual bootstrap ordering is **not** yet a supported stream

Inspection of the exact Forge 47.4.20 server's patched `net.minecraft.server.players.PlayerList#m_11261_` (class SHA-256 `d7f410a1fe9eb05185b9bd59b49bea8cf9cd24069730951b94b665b64e9b4653`) with JDK 17 `javap -c -p` shows these unconditional calls in the base method:

| Send call offset | Packet |
| ---: | --- |
| 445 | Login |
| 468 | UpdateEnabledFeatures |
| 503 | CustomPayload (server brand) |
| 529 | ChangeDifficulty |
| 545 | PlayerAbilities |
| 564 | SetCarriedItem |
| 579 | **OnDatapackSyncEvent is posted**; subscribed mods can emit additional packets |
| 604 | UpdateRecipes |
| 623 | UpdateTags |

These are bytecode offsets in the patched server, not an actual player trace or a guarantee against pack mixins/hooks. The pinned parser names the first post-login packet `feature_flags` (ID 0x6b). It is intentionally **not allowed** by the detached observer; codec recognition is not evidence about every client receiver. The supported prefix is physical accepted login, audited lifecycle/custom branches, prior validated brand path, and a framed keepalive observation (not a successful response). All other packets/channels fail closed, rather than silently continuing to use stale entities. Accepting this bootstrap family and handling the sync-event emissions remains separate work before production routing.

### Reproduction

Run `node --test client/pw2-shared-world-witness.test.js`. Set `OMNI_PW2_SHARED_WORLD_DIR` to one original native capture containing the 28th FML registry frame, independently exported entity rows, both Lootr cart lifecycles and Lost Aether holder frames. Its test stitches the **unmodified payloads** from the two independent fixtures together cumulatively on one pinned in-memory transport; surrounding envelope framing and PLAY login are test inputs, **not** an actual joint play session. This evidence neither permits announcing the two full channels nor proves world admission.
