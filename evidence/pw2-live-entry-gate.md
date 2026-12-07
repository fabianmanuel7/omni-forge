# PW2 9.3.0: Normal client gate against the running stock server

This check uses the unmodified dedicated server fixture's 303 JARs on
loopback, with online mode, secure profile enforcement and the allowlist
all enabled. It drives the ordinary OmniForge `runSession` preflight
against the actual status ping, twice: once with the default profile and
once with an explicit candidate that uses the two existing canonical
TaCZ login implementations. The candidate does not advertise arbitrary
channels, add a fake mod list, or change the normal default profile.

No account, token, login socket or authentication request is used. The
test has a hard stop at client construction if a future profile clears
preflight. That stop is not a join. The status client and the Forge world
startup are real; there are no synthetic status packets in the evidence
file. The case is separate from the synthetic TCP regression tests.

Run in the repository root, with the original fixture and approved
local EULA:

```sh
OMNI_PW2_JOIN_READINESS=1 OMNI_PW2_CLIENT_GATE=1 \
  bash tools/real-prehistoric-world-2.sh PACK_DIR JAVA_17 APPROVED_TEST_EULA RESULTS_DIR 25764
```

The results directory contains `client-gate.json`, with the normal
preflight stage/code, missing required channel count and the verified
stock status fingerprint for both runs. Server shutdown remains clean
and follows both checks. No test credentials or raw packets are
retained. This cannot measure play-time RAM, reach actual spawn, or
validate a production deployment.

A genuine subsequent join needs sufficient implemented capabilities,
the original runtime's registry and configuration exchanges, and an
operator-authorized Java identity in an isolated allowlist. Verify
player join, confirmed position, keepalive, clean disconnect and
reconnection; none of these can be inferred from the preflight result.
