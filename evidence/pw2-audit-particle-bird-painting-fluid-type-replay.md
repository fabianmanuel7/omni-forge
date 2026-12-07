# PW2 9.3.0: particle types, tiny birds, paintings and fluid types

Native provenance: an exact disposable Forge 47.4.20 stock-pack boot,
with its original registry frames, no client connection and no player.
The ordered JavaScript replay is in memory only and does not enter PLAY.

* Frame 18 matches the 731 original particle type identities in Forge
  and BuiltIn. The original level-particle writer and reader cover
  only three detached bodies: vanilla flame (empty options), vanilla
  dust (four floats), and Create airflow (three signed integers).
  Unsampled options stay unsupported; no particle is spawned.
* Frame 19 matches all four named Twilight Forest tiny bird variants and
  their original texture keys. The original String EntityDataAccessor
  DataValue writes and reads each name without instantiating a bird.
* Frame 20 matches all 160 exact painting identities, dimensions and
  bound Holders. The original DataValue writer and reader round-trip
  each Holder; original static NBT helpers recover the same real keys.
  No artwork is loaded and no painting entity is created.
* Frame 21 optionally matches all 25 Forge fluid types to their actual
  incoming registry snapshot. It requires the exact earlier #14 fluid
  view; its native 52 relationships cover all 25 types in reverse.
  It does not expose an installed type table before the real frame or
  claim bucket, gas, or fluid behavior.

Use `OMNI_PW2_PARTICLE_TYPE=1`, `OMNI_PW2_TF_TINY_BIRD_VARIANT=1`, and
`OMNI_PW2_PAINTING_VARIANT=1` alongside earlier capture flags
(including `OMNI_PW2_FLUID_RELATIONS=1`) with
`tools/real-pw2-post-login.sh`. Use the same full capture for
`OMNI_PW2_PTBP_SESSION_DIR`, `OMNI_PW2_PARTICLE_TYPE_DIR`,
`OMNI_PW2_TF_TINY_BIRD_VARIANT_DIR`, `OMNI_PW2_PAINTING_VARIANT_DIR`,
and the previous replay environment variables, then run:

```sh
node --test client/pw2-particle-type.test.js client/pw2-tf-tiny-bird-variant.test.js \
  client/pw2-painting-variant.test.js client/pw2-fluid-session-witness.test.js \
  client/pw2-ptbp-session.test.js
```

The optional ordered lane progresses to frame 21 of 28 and explicitly
refuses frame 22 (`minecraft:block`). The earlier #17-only and #20-only
replay gates are unchanged when later evidence is absent. There is no
change to the ordinary client, authentication, server, or advertised
capabilities.
