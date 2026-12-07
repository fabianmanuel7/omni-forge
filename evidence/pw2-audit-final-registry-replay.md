# PW2 9.3.0: finish the detached Forge registry queue

Verification is limited to one exact disposable Forge 47.4.20 stock boot and an ordered, socket-free replay. No real player, server connection, PLAY handler, or authentication/policy change.

- Frame 24: 149 mob-effect identities, plus the original wire and NBT checks for three detached, unapplied instances (vanilla speed, Alex's Caves sugar rush and YUNG's buffeted). Hidden and factor data are not supported.
- Frame 25: five original LR Tactical data-only type identities and six loaded asset references, verified against its real detached registered pack writer and reader. No throwable entity or behavior.
- Frame 26: three original Twilight Forest dwarf-rabbit identity/texture pairs. Original String DataValue writer and reader, no entity or rendering.
- Frame 27: 140 Forge/BuiltIn enchantment identities; two original detached vanilla/Create name-and-level NBT values; no inventory or application.
- Frame 28: 1,216 exact original entity-type identities; native detached AddEntity specimens for a vanilla bee and Alex's Caves grottoceratops, with scalar coordinates and quantized rotation/motion. No entity is constructed or spawned.

Use the original local stock pack and earlier fixture flags, further enabling OMNI_PW2_MOB_EFFECT, OMNI_PW2_THROWABLE_TYPE, OMNI_PW2_DWARF_RABBIT_VARIANT, OMNI_PW2_ENCHANTMENT and OMNI_PW2_ENTITY_TYPE in tools/real-pw2-post-login.sh. Point OMNI_PW2_LAST_REGISTRIES_SESSION_DIR and each specimen-specific test variable at the same full capture directory.

The lab verified the ordered 28/28 registry frames and explicitly refused PLAY after the last one. Absent, stale, malformed, and out-of-order witnesses fail closed. This is not completion of the 73-item stock Forge preparation queue, much less its advertised 93 mandatory channels. Normal CLI preflight and the real endpoint stay unchanged.
