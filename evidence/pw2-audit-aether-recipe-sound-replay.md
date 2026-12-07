# PW2 9.3.0: Aether advancement sounds, recipe serializers and sound events

Scope: exact Forge 47.4.20 stock server boot on disposable loopback, with no
client connection or player. The Java fixtures use original registries and
native selectors/writers/readers in isolation. The JavaScript fixtures handle
only bounded data in in-memory FML replay, with no gameplay, audio, crafting,
player inventories, handlers, or authentication changes.

* Frame 15 covers all five Aether advancement sound override objects. Original
  selection was tested on six loaded advancements and two detached
  namespace cases. It distinguishes no match from the registered
  `minecraft:intentionally_empty` sentinel and preserves specific dungeon
  priority over the general ancestry match.
* Frame 16 covers all 177 original Forge/BuiltIn recipe serializer identities.
  The real recipe manager supplies three special crafting serializer bodies
  (repair, book cloning, Sophisticated Backpacks dye) and one distinct vanilla
  stonecutting body. Only these four single-recipe bodies are verified;
  stonecutting binds the original tagless stone and slab IDs to the already
  installed item authority. Nothing invokes matching or crafting.
* Frame 17 covers all 5,004 original sound identities, including the
  packet-facing registry holder map. The four detached native packet bodies
  cover positional and entity forms with registered and inline sounds. None
  is played, routed, or used to resolve an actual entity.

Run `tools/real-pw2-post-login.sh` with the original local pack and an
approved test EULA. Enable `OMNI_PW2_AETHER_ADVANCEMENT_SOUND=1`,
`OMNI_PW2_RECIPE_SERIALIZER=1`, and `OMNI_PW2_STOCK_SOUND=1` alongside
the preceding full native capture flags and registry frames. Pass the
same capture directory to `OMNI_PW2_AERS_SESSION_DIR`,
`OMNI_PW2_AETHER_ADVANCEMENT_SOUND_DIR`, `OMNI_PW2_RECIPE_SERIALIZER_DIR`,
and `OMNI_PW2_STOCK_SOUND_DIR`. Keep earlier replay inputs on the same
boot; do not mix evidence.

```sh
node --test client/pw2-aether-advancement-sound.test.js \
  client/pw2-recipe-serializer.test.js \
  client/addons/pw2-stock-sound-authority.test.js \
  client/pw2-ae-fluid-session.test.js
```

The exact ordered replay progresses through 17 of 28 original registry
frames and refuses frame 18 (`minecraft:particle_type`, 731 entries).
The new detached proofs do not authorize PLAY or enable live network
capabilities. No hosted server, AWS service, or default branch is changed.
