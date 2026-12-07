# PW2 9.3.0: full join-world packet and remaining command argument templates

This work uses the original 303 stock JARs with Forge 47.4.20 and a
disposable observer. The server is bound to loopback with online
authentication, secure profiles, and the whitelist unchanged. The
fixtures invoke native writers locally without authenticating, creating
a player, connecting a client, or executing a command.

## Join-world packet

The test inputs are complete **packet bodies** from vanilla's
`ClientboundLoginPacket` writer running on the real Forge pack. They are
not the transport length prefix, packet ID, compression layer or socket
data. Native fixtures use deterministic test-only session attributes
with codec/registry data obtained from the loaded world. The probe records the field bounds inside the native writer. Native Java
then decodes each whole body and checks its fields and registry keys.
The original bodies are 210,457 and 210,486 bytes, with 12 worlds and 62
registry-key sets. Both contain the same 210,103-byte NBT at byte offsets
[297, 210400); the batch creates coherent by-ID and by-name views of all
56 mod registries (339 rows). The pinned 1.20.1 protocol reader also
accepts both complete bodies offline.

The lab-only JavaScript reader validates both the fields before the
dimension NBT and the fields after it. It hands the original in-place
dimension slice to the prior bounded batch decoder; it never reconstructs
that field from a parsed packet. Tests reject truncation, appended bytes,
invalid lengths and dimension offset tampering. There is no new route
from the normal client, nor any claim that STATUS admission or the intervening
Forge handshake was completed.

## Command argument templates

Each supported argument added here is tested against its native
serializer in the exact JAR, with the serializer ID taken from that
boot's Forge snapshot. Use an adjacent bounded Brigadier integer to
check offsets across node boundaries. Do not infer an empty body from a
class name. Valid bytes for argument templates are not a guarantee
of command execution, player admission or complete mod support.

Eight native trees confirm the seven last missing template names
(with two QuarryPlus cases). This completes the 30 previously missing
names in the **offline candidate** when combined with the earlier 23.
The normal Forge command-registry installer still does not install this
candidate. See the [native writer manifest](fixtures/pw2-native-remaining-command-templates.tsv).

The exact JAR versions are Bookshelf 20.2.15, FTB Teams 2001.3.2,
Signpost 2.02.0, Additional Enchanted Miner 1201.1.136, and SecurityCraft
1.10.2.1. The SecurityCraft Java writer's class-name field is only
accepted for the audited conversion enum, and the JS reader neither
resolves classes nor executes them. The QuarryPlus list has explicit
length/UTF-8 bounds and is exercised with empty and populated templates.

## Reproduce

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_FULL_LOGIN=1 OMNI_PW2_REMAINING_COMMANDS=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
frames=RUN/pw2-stock-post-frames
OMNI_PW2_LOGIN_FRAME_DIR="$frames" OMNI_PW2_REMAINING_COMMANDS_DIR="$frames" \
  node --test client/addons/pw2-login-frame.test.js \
  client/addons/pw2-remaining-command-templates.test.js
```

See [the native run hashes and lengths](pw2-full-login-and-arguments-recheck.json).
