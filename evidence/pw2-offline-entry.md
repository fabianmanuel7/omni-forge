# Offline entry attempt on a disposable stock Prehistoric World 2 server

This opt-in test boots a fresh copy of the original 303-JAR server on
`127.0.0.1` with Forge's normal mod negotiation intact. It turns off
Minecraft account verification **only in that disposable loopback copy**.
The allowlist remains enforced and contains one synthetic, deterministic
offline lab identity. The production world, service configuration and
online control are not used.

```sh
OMNI_PW2_JOIN_READINESS=1 OMNI_PW2_OFFLINE_DIAGNOSTIC=1 \
  bash tools/real-prehistoric-world-2.sh PACK_DIR JAVA_17 APPROVED_TEST_EULA RESULTS_DIR 25765
```

The tool tests the candidate's strict session first. If its preflight
reports unimplemented mandatory channels, it uses the already existing
loopback-only diagnostic option to let the client reach the original
Forge negotiation. Both modes use the same known candidate profile.
The diagnostic never advertises an unimplemented channel or modifies a
Forge handler, and does not change the normal default behavior.

The local evidence records client construction, normal and diagnostic
stages, early handler names, whether join and spawn packets arrived, and
keepalives. A successful strict attempt is repeated with an independent
session. Mere TCP connectivity, a received Forge packet, or an offline
username is not evidence of appearing in the world. The harness closes
the server cleanly and deletes the disposable world.
