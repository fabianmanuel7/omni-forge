# PW2 9.3.0 item and potion catalog validation

The item catalog is pinned by the SHA-256 of 17,064 canonical names
sorted as ASCII, with one LF after each name and no header. The native
source is the independent BuiltIn registry writer in the approved stock
laboratory fixture. The numeric IDs, manifest contents and raw packets
are not published or reused as live authority. The potion digest was
independently reproduced from the original 104 canonical names.

The stock Forge login snapshots provide the IDs for each session.
The item installer validates the one basket alias and the one
Supplementaries shulker-shell override without creating any extra
numeric row or claiming the Java item behavior. Remaining IDs use a
bounded dense/sparse lookup. The live item and potion views are not
accepted as independent witnesses for the detached PLAY fixture readers.

## Reproduce the native authority

```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_MOB_TYPES=1 OMNI_PW2_ITEM_POTION=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
node tools/pw2-item-name-set.js RUN/pw2-stock-post-frames/item-authority.tsv
```

The ordinary profile and the real server are unchanged. The local
integration check uses a separate unmodified copy with a synthetic
offline identity, ordinary Forge enforcement, and the complete pinned
server JAR set.

## Separate live boot

Same-server comparisons confirmed that the baseline stops at the item
remap, the item-only candidate accepts all 17,064 objects before being
stopped by `alexscaves:deepsight`, and the combined candidate accepts all
104 potions before stopping at `lrtactical:melee_type`. The exact pack
still has 88 required channels outside the candidate. The server also
logged channel-list mismatches, so the next registry is not the only
remaining obstacle. No player joined or spawned and no PLAY keepalive
was observed. The [sanitized report](pw2-offline-item-recheck.json)
contains the original comparison.

Full regression: 670 passed, 183 optional tests skipped, zero failures.
The native item and potion specimens were available for this run.
