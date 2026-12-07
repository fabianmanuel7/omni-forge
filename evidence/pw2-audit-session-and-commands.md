# PW2 9.3.0: laboratory datapack session and command argument writers

## Session staging

The ordinary client still enforces STATUS admission and does not enable the
PW2 batch. The optional laboratory reader recognizes the exact set of 56
Forge-advertised mod datapack registries without invoking individual
parsers repeatedly. It bounds the original raw dimension field before
decoding, requires an actual end tag and no trailing bytes, and compares an
exact re-encoding before projecting the typed registry maps. None of the
raw NBT graph is kept as session state. All projected maps are published
together, or none on failure; a repeated PlayStart is rejected.

Two distinct tests are important:

- Feed the genuine early Forge queries, ModList and native RegistryData
  bodies to the in-memory login handler. This passes the datapack names
  gate and stops at the first unsupported Forge registry without claiming
  the missing channels or responding to the rejected snapshot. The first
  snapshot in this boot was `minecraft:command_argument_type`, rejected by
  the ordinary installer on `backpacked:backpack`.
- Isolate downstream play-start by using a test-only ModList with no Forge
  snapshots and feeding the original dimension field produced by the
  stock Forge writer. This validates the single-batch publication of all
  56 mod registries (339 rows), not the intervening login steps or a join.
  The native dimension field was 210,103 bytes (SHA-256
  `61d8cc1b5cd69acb73a1f860fd63458de5c62deb0b902ec1291e68e26b597d03`).

## Atomic Forge registry laboratory candidate

The separate staged registry reader verified all 28 original Forge
snapshots structurally, 40,628 rows and 1,443,680 wire bytes. No views
are visible before the entire captured order is successfully read.
Three detached lookups were tested: item (17,064 rows), fluid (52), and
fluid type (25). The original Bagus item dialog resolved Create andesite
alloy from the same boot, not a fixed number. No semantics are claimed
for the other 25 registries, and the staged reader is not wired to Forge
networking or acknowledgments.

## Commands

Probe the real registered vanilla and modded argument serializer objects
and the native class-to-serializer map. Check all names and IDs against
the Forge RegistryData writer from the same boot. A metadata-only entry
is not a proven template. An unavailable factory does not prove that its
argument consumes zero bytes. Native singleton trees put a bounded integer
argument immediately after the original argument template; native Java
reads and rewrites the packet before any JavaScript tests. In this boot
all 85 catalog rows matched the Forge snapshot, with 63 original
singleton command trees and no unavailable singleton factories.
See the [catalog](fixtures/pw2-native-command-arguments.tsv) and
[hashes](pw2-native-command-recheck.json).

Puffish Skills 0.19.2 supplies nonempty category and skill templates. The
category writes a filter ordinal, and the skill writes a UTF-8 name of an
adjacent category argument. Validate the actual mixed tree, including the
integer's two endpoints. Numeric parser IDs always come from that boot's
Forge registry snapshot. No command execution or profile activation is
involved. Of the 30 names missing from the earlier candidate, 23
now have verified offline readers (21 individually allowlisted
singletons, including Backpacked's argument, and both Puffish templates).
The 22 tested new trees round-tripped byte for byte. Seven formats remain
outside the candidate. None of these tests installs a command schema into
the normal FML session.

## Reproduce

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_REMAINING_DATAPACKS=1 \
  OMNI_PW2_COMMAND_CATALOG=1 OMNI_PW2_BAGUS_ITEM_DIALOG=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
frames=RUN/pw2-stock-post-frames
node tools/pw2-command-catalog.js "$frames"
OMNI_PW2_COMMAND_NATIVE_DIR="$frames" OMNI_PW2_POST_LOGIN_FRAME_DIR="$frames" \
  OMNI_PW2_DATAPACK_SESSION_DIR="$frames" node --test tools/pw2-command-catalog.test.js \
  client/addons/pw2-audited-command-tree.test.js client/pw2-datapack-session.test.js
OMNI_PW2_REGISTRY_FRAMES_DIR="$frames" OMNI_PW2_BAGUS_ITEM_DIALOG_DIR="$frames" \
  node --test client/addons/pw2-snapshot-batch.test.js
```

There was no server connection by a player or client, authenticated join,
spawn, reconnection, production change, or verified RAM in gameplay.
