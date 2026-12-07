# PW2 9.3.0: original Forge preparation queue in one in-memory replay

The exact stock Forge 47.4.20 replay consumes all 73 original positions in order, from TaCZ and Forge metadata to the last Backpacked LOGIN query. Slots 1 and 2 are consumed without a reply. The other 71 produce validated local responses: the declared ModList contents are checked semantically; native Framework and Backpacked acknowledgements are compared byte-for-byte. This is not a response trace from an authenticated client.

The same socket-free lane verifies 28 native registry frames and their per-boot authority, 36 original ordered config bodies, and four Framework plus one Backpacked post-list login queries. Config bodies must match same-boot length/hash receipts and previously validated TOML. Mod configuration callbacks are not called in this lane. Post-list handlers must be the genuine privately branded factory functions and retain their original identities and bounds. This does not register the homonymous Backpacked PLAY channel.

Missing, reordered, altered, and stale evidence is rejected without an extra response. The normal client still applies its channel and authentication policy. The replay cannot start PLAY or turn into a connected client. Unknown permissions and server-side compatibility are not inferred.

Capture the exact stock package with the prior complete registry flags plus `OMNI_PW2_FORGE_CONFIG_QUEUE=1`. Then point `OMNI_PW2_FULL_FORGE_QUEUE_DIR` and `OMNI_PW2_FORGE_CONFIG_QUEUE_DIR` at that completed disposable capture, and run:

```sh
node --test client/pw2-stock-forge-config-queue.test.js client/pw2-full-forge-queue.test.js
```

Only hashes, byte counts and test metrics are committed. Raw stock TOMLs, display metadata and game payloads remain in the disposable capture.
