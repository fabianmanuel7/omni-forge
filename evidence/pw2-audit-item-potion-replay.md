# PW2 9.3.0: native item and potion proofs

The original 303-JAR Forge 47.4.20 test installation is disposable and
bound to loopback. No player connects and no authentication is changed.
The private replay runs in memory, leaves the ordinary STATUS admission
gate intact, and never announces new network capabilities. Packet bodies
are not player inventory mutations or evidence of an authenticated join.
This original queue passed item and potion as frames 4 and 5, without
changing the previous command and mob witnesses. It stopped at frame
6, `lrtactical:melee_type`, with no in-memory reply.

## Item inventory

Match the full original Forge item snapshot to the independently
enumerated built-in item objects and their IDs from the same boot. An
alias resolves to its canonical basket rather than gaining a numeric
entry. The Supplementaries shell replacement preserves the
`minecraft:shulker_shell` key and ID; observing its owner is not
implementing the replacement's gameplay.

Use original container content and slot writers to check empty slots,
cursor framing, modded stacks and the tag that Forge shares for a
damaged stack. The bounded readers only observe data and resolve IDs
within that same session. The Java authority matched 17,064 item
names/IDs and registered objects, and ten native packets covered 56
inventory/cursor positions. They do not play container actions, create
inventory state in a running game, or reinterpret another pack's IDs.

## Potion identity

Compare all 104 original Forge potion names and IDs to the BuiltIn registry in
the same boot. Validate the `Potion` name written by the original
PotionUtils and ItemStack path, with vanilla, modded and absent-tag
cases. That name is not the numerical potion ID and is not an effect ID.
These tests do not simulate potion effects.

## Reproduce

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_MOB_TYPES=1 OMNI_PW2_ITEM_POTION=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
frames=RUN/pw2-stock-post-frames
OMNI_PW2_INVENTORY_DIR="$frames" OMNI_PW2_POTION_DIR="$frames" \
  OMNI_PW2_ITEM_POTION_SESSION_DIR="$frames" \
  node --test client/addons/pw2-item-inventory.test.js \
  client/addons/pw2-potion-data.test.js client/pw2-mob-session.test.js
```

See [the native proof](pw2-item-potion-native-recheck.json). To avoid
committing the whole generated item table, the proof records its hash,
size and row count. Re-run the original Forge witness to reproduce it.
