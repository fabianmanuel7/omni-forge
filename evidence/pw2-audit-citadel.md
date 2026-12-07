# Prehistoric World 2 9.3.0: Citadel receive adapter audit

**Scope:** one candidate channel, `citadel:main_channel@1`, from the exact
Forge 47.4.20 server fixture; offline receive compatibility, not a completed
Forge login.

- Inspected `citadel-2.6.3-1.20.1.jar` in the pack:
  SHA-256 `56c7ab87348a5292583aac787b6cf11b5193e77f02af1d17ea75a96f8640b3ce`
  matches the prior audited JAR. `Citadel#lambda$setup$10` establishes IDs
  0 through 5 in order: properties, animation, tick rate, jukebox dance,
  debug paths, debug path reached. The static constructor declares channel
  version 1 with equality predicates in each direction. Registration
  itself leaves direction unspecified. Forge 47.4.20 uses one unsigned byte
  per discriminator. Handling and real send paths determine
  direction. The adapter is receive-only and never impersonates a sender.
- Compiled and ran `client/addons/pack-citadel-encoder.java` with Java 17, the
  exact JAR, the pack's SRG Minecraft 1.20.1 server library and pack
  dependencies, as a standalone encoder without starting Minecraft or
  opening a socket. The first eight output vectors matched the previous
  transcript byte for byte (`a4bc133e1734f9ba4de7022f482936427d8aa2d7ce8d11a88943f45e2ddc5ea4`).
  Added a ninth vector: the real writer emits a property key beginning with
  U+FEFF. Java's UTF-8 decoding preserves that character; the shared Node
  string reader strips it by default and previously misclassified the key as
  `CitadelTagUpdate`. The Citadel-specific decoder now retains it without
  changing shared decoding policy. New transcript SHA-256:
  `40b9cc2b7623163b237d6244a4b00079a405a3f48e40eff72f32571b1255d8ea`.
- Seven targeted Node tests pass using the regenerated transcript, including
  the literal-key regression and observer lifecycle (metadata-only log,
  no client writes, stable listener count and reset on respawn).
- Alex's Caves 2.0.2 depends on Citadel, per its exact `META-INF/mods.toml`
  (Citadel version at least 2.6.0). This audit does not implement
  `alexscaves:main_channel`, whose separate requirement remains. There is no
  top-level Alex's Mobs JAR in the checked server fixture.

No registry negotiation, authenticated session, or in-world packet delivery
was attempted. The exact local Java vectors support considering this adapted
decoder for an isolated PW2 profile; they do not alone imply that profile
can enter a server.
