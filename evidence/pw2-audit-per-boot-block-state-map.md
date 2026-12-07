# PW2 9.3.0: bind the block state map to each stock boot

Forge registration order is not constant across stock JVM starts. One observed allocation moved the Backpacked and Refurbished Furniture groups; the canonical names and state counts did not authorize reusing the previous absolute state IDs.

The fixture checks all 14,696 canonical Forge/BuiltIn block identities, the one stock alias and the original IdMapper's 1,073,665 forward/reverse state identities. It emits only 14,696 run starts and names, checks each observed run ordinal against that boot's independent numeric block registry, checks each native run length against its original BlockState definition, and verifies four detached original BlockUpdate writer/readers. The raw state ID is never treated as a block ID.

The JS verifier uses the pinned historical atlas only for the stock name set and independent per-name run lengths. It validates the native run boundaries and SHA-256 against that same-boot block frame. A compact binary search resolves states in that session. It refuses a swapped map from a different observed registry layout even if the canonical names and total state count are identical.

Run `tools/real-pw2-post-login.sh` twice with all stock proofs enabled, including `OMNI_PW2_BLOCK_CATALOG=1`. Set `OMNI_PW2_BLOCK_SERIALIZER_SESSION_DIR` to the first completed stock capture, `OMNI_PW2_BLOCK_SERIALIZER_SECOND_DIR` to the second, and run:

```sh
node --test client/pw2-block-catalog.test.js client/pw2-block-serializer-session.test.js
```

For the independent synthetic negative, registration groups and a specimen's absolute state ID are changed coherently. Reusing either old native state rows or an old native packet in that changed session fails. These are sandboxed codecs and detached writers. No chunks or server settings are changed, and neither PLAY nor an actual client connection is allowed.
