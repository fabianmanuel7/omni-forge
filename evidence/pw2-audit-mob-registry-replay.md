# PW2 9.3.0: native Moa and villager registry consumers

This evidence is from the pinned 303-JAR Forge 47.4.20 laboratory.
The server is a disposable loopback copy with normal auth, whitelist
and secure profiles. No connection, player creation, or production action
is part of these tests.

The existing status policy still refuses an incomplete profile. The two
registry projectors are evaluated in a private, socket-free replay. They
may publish fully verified typed state only for their specific registry.
An unsupported or malformed frame receives no in-memory reply. This
does not imply spawn, gameplay, reconnect or deployed RAM use.

The new verified replay accepts `aether:moa_type` and
`minecraft:villager_profession` as actual frames 2 and 3 in this boot,
after the command registry. It stops without replying at frame 4,
`minecraft:item`: the stock validator rejects the original remaps.
Negative replay tests reject altered native consumer bodies or an
altered registry, and reject missing or duplicate frames before replying.

## Aether

The Forge snapshot contains session IDs and names, not complete Moa
behavior. Separately capture the actual registered Moa objects from that
same boot and cross-check the typed fields before resolving names and
IDs. The original value serializer is a UTF name, not a VarInt
ordinal. The five samples and five native objects cover three Aether
types and two Lost Aether Content types. The native getters substantiate
jump count, exact float speed, spawn weighting, eggs and the two texture
keys; the code does not reproduce movement or models. This applies only to those typed
observations, not all Aether channels or AI behavior.

## Villager data

The original native writer carries a villager type ID, a profession ID,
and a level. The Forge profession snapshot is verified against the
original writer's same-boot authority. The villager type is a separate
built-in registry, not a second profession index. All 18 professions
and all seven built-in types were exercised in 18 native metadata
values, including AE2, Better Archeology and Wan Ancient Beasts.
The projection observes metadata only, not trades or villager AI.

## Reproduce

```bash
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_MOB_TYPES=1 \
  bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR
frames=RUN/pw2-stock-post-frames
OMNI_PW2_MOB_TYPES_DIR="$frames" OMNI_PW2_VILLAGER_DIR="$frames" \
  OMNI_PW2_MOB_SESSION_INTEGRATION_DIR="$frames" \
  node --test client/addons/pw2-moa-types.test.js \
  client/addons/pw2-villager-data.test.js client/pw2-mob-session.test.js
```

See the [same-boot native evidence](pw2-mob-registry-native-recheck.json)
and [Moa constructor fields](fixtures/pw2-native-moa-types.tsv).
