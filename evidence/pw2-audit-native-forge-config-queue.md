# PW2 9.3.0: detached original Forge configuration queue

The optional capture uses the genuine exact Forge 47.4.20 stock loopback preparation queue. It checks the 73-slot shape and performs native S2CConfigData read/rewrite for the 36 Forge config positions. Parsing is syntax/shape-only in a throwaway in-memory table. No settings handlers run and no config is applied.

The detached JavaScript verifier checks the exact 36-name inventory, same-boot order and SHA-256, canonical framing, strict UTF-8, bounded TOML structure and the Forge-specific schema. Its output consists of immutable names, lengths, hashes and shape metrics, not setting values. The framed body aggregate is 129,787 bytes (128,760 bytes of TOML); 36 originals were verified.

Enable OMNI_PW2_FORGE_CONFIG_QUEUE=1 with the stock registry/requirements fixture. Set OMNI_PW2_FORGE_CONFIG_QUEUE_DIR to that same disposable capture and run:

```sh
node --test client/pw2-stock-forge-config-queue.test.js
```

Keep raw config and Forge-display bodies in the disposable lab. Do not check them in, distribute them, apply them, or use them as a production configuration policy. The ordinary client path is unchanged. The 36 config bodies are proven separately, not as a completed 73-frame socket-free replay or as a real login.
