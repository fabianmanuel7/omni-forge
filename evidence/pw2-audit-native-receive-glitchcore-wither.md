# PW2 9.3.0: native GlitchCore and Wither receipt tests

An exact stock Forge 47.4.20 process recorded its own registration inventory and wrote five original messages. No client socket, game login, or server-side gameplay callback was used. The one indexed message per channel has no explicitly declared direction in Forge metadata; the original stock send paths provide the clientbound PLAY context.

- GlitchCore: the real Serene Seasons registered config paths supply the two original writer bodies. The strict parser projects both config schemas into immutable per-session memory without logging or persisting config values. Twelve subseasons and the loaded Java config fields are independently compared via digest, including float32 precision.
- Wither Spawn Animation: the actual registered writer and reader round-trip both map boolean cases and the empty world scope. The projected map and world receipt stay per session; no dimension key is invented and no behavior is applied.

The detached observer regression matches the same-boot inventory, consumes all five genuine bodies, rejects cross-channel, malformed and trailing payloads, and checks that no reply was written. The normal client policy and advertised channel support remain unchanged.

Capture once with OMNI_PW2_CAPTURE_REQUIREMENTS=1, OMNI_PW2_CHANNEL_INVENTORY=1, OMNI_PW2_GLITCHCORE_NATIVE=1 and OMNI_PW2_WITHER_NATIVE=1 in tools/real-pw2-post-login.sh. Point OMNI_PW2_GLITCHCORE_FRAMES, OMNI_PW2_WITHER_NATIVE_DIR and OMNI_PW2_NATIVE_CHANNEL_OBSERVERS_DIR at that same capture. Set OMNI_PW2_GLITCHCORE_ORACLE=1, then use:

```sh
node --test client/addons/pw2-glitchcore*.test.js client/addons/pw2-wither.test.js \
  client/pw2-native-channel-observers.test.js
```

Publish only captures' sizes and hashes. The raw stock config and message bodies stay in the disposable lab.
