# Tetracelium PLAY network audit

- `tetracelium-1.20.1-1.3.2.jar`: SHA-256 `d5990d4678fd28ab3a24aee0a5dcaa1c8f2d50e4a764022903bd41b4b9ac0aeb`.
- `mutil-1.20.1-6.3.0.jar`: SHA-256 `a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8`.
- `TetraceliumMod` instantiates its own mUtil `PacketHandler` for `tetracelium:main@1`
  and adds exactly two PLAY messages in `FMLCommonSetupEvent`. Their registration
  is unconditional, independent of the optional Twilight Forest effect setup;
  registration alone does not show whether the feature is active. No login packet.
- `0`, `TwilightBoltPacket`: C2S only, empty body. The producer
  `TwilightBoltEffect.sendPacket` uses `sendToServer` and the consumer delegates
  to `handleServer`. The passive adapter rejects it inbound and never sends it.
- `1`, `SapParticlePacket`: S2C only. The producer `SappingEffect` uses
  `sendToAllPlayersNear`. First comes a byte `InteractionHand` ordinal (0 main,
  1 off) or 2 for no hand, followed by a Vector3f in x/y/z order as three BE
  binary32s. The observer retains one typed presentation event, not simulated
  particles or other gameplay effects, and clears it on level/session changes.
- The three fixtures come from the pinned Java writer for all hand/sentinel
  cases. Discriminator byte is supplied from bytecode order; packet bodies
  use the original encoder. No full-pack server, live connection, or socket
  is needed. `node --test client/addons/pack-tetracelium.test.js`: 3 passed.
