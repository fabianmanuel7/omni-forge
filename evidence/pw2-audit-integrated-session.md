# PW2 9.3.0: staged command schema and original sound body fixtures

Continue to treat the normal client's STATUS policy as the admission gate.
The private in-memory replay below is not a connected client, does not alter
a server policy, and never negotiates unsupported channels. This work does
not prove authenticated login, spawn, reconnection or RAM during gameplay.

## Command registry

The detached per-session command schema takes names and numeric parser IDs
from the original Forge registry frame of that boot. It does not use
hard-coded protocol IDs or replace the normal FML path. The replay can
only record a response after the state for that frame has been validated
and installed, and stops without replying to the first unsupported frame. The actual
stock queue installed all 85 command argument IDs at registry frame
1 of 28. Frame 2, `aether:moa_type`, failed with
`UNSUPPORTED_REGISTRY`; it received no replay response. The same
replay-installed table decoded and re-encoded the native dispatcher
body byte for byte.

The stock command tree fixture serializes the real dispatcher root
without constructing a player or executing a command. The dispatcher tree
is not a claim about the permission-filtered tree seen by a player.
Native Java and the lab reader preserved the 54,943-byte body, 3,357
nodes and 172 direct root entries.

## Sound event registry

The same-boot sound registry supplies the identity of registered sounds.
The original positional and entity-bound Java writers are exercised with
both registry-backed and inline sounds. These are packet bodies with no
transport length, compression, packet ID or connection. Registered
holders encode ID plus one, inline holders use zero, and coordinates
in a positional body use signed eighth-block fixed point. The verified
5,004 entries include `create:cardboard_bonk` at session ID 4237 on
this boot only; the raw holder used 4238. Four exact native bodies were
31, 21, 61 and 51 bytes. The default offline staging plan now publishes
four typed views (item, fluid, fluid type and sound); the other 24
registries remain structural-only in that plan.

The observer is local to the laboratory run. It did not spawn an entity
for the entity-bound writer, use a real username, or send a sound. The
reader is passive and does not attempt playback. A failure in staging one
Forge frame cannot publish a partial sound lookup.

## Reproduce

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_REMAINING_COMMANDS=1 \
  OMNI_PW2_STOCK_SOUND=1 OMNI_PW2_FULL_COMMAND_TREE=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
frames=RUN/pw2-stock-post-frames
OMNI_PW2_SESSION_INTEGRATION_DIR="$frames" OMNI_PW2_POST_LOGIN_FRAME_DIR="$frames" \
  OMNI_PW2_FULL_COMMAND_TREE=1 OMNI_PW2_STOCK_SOUND_DIR="$frames" \
  node --test client/pw2-command-session.test.js \
  client/addons/pw2-session-commands.test.js client/addons/pw2-stock-sound.test.js
```

See [the native run measurements](pw2-integrated-session-recheck.json).
