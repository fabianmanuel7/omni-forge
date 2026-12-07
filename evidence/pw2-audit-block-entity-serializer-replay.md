# PW2 9.3.0: blocks and detached entity data serializers

One exact disposable Forge 47.4.20 stock boot, with no client connection or player. Ordered JavaScript replay has no socket and does not enter PLAY.

- Frame 22 binds all 14,696 original Forge/BuiltIn block identities and the original Farmers Delight basket alias. The original state mapper separately proves a compact 14,696-run atlas of 1,073,665 state IDs. Four detached native BlockUpdate bodies cover vanilla stairs, two Create vault states and the canonical bamboo basket. Block IDs are not state IDs. No level, chunk or block is modified.
- Frame 23 binds all 22 original Forge-only serializer identities to the original DataValue serializer lookup. Ten detached bodies cover vanilla String and Painting Holder, and a mod's optional Direction (absence and six enum values) and Vec3. Painting uses prior verified #20. No other serializers or metadata handlers are enabled.

Capture both from the same stock boot with OMNI_PW2_BLOCK_CATALOG=1, OMNI_PW2_ENTITY_DATA_SERIALIZER=1 and all prior capture flags in tools/real-pw2-post-login.sh. Set OMNI_PW2_BLOCK_CATALOG_DIR, OMNI_PW2_ENTITY_DATA_SERIALIZER_DIR and OMNI_PW2_BLOCK_SERIALIZER_SESSION_DIR to the same full capture, then run:

```sh
node --test client/pw2-block-catalog.test.js client/pw2-entity-data-serializer.test.js \
  client/pw2-block-serializer-session.test.js
```

Ordered replay passes 23 of 28 registry frames, explicitly refusing frame 24 (minecraft:mob_effect) without a reply. No authentication, real-network capability or production change.
