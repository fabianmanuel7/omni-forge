# PW2 9.3.0: AE2 key and fluid identities

Scope: exact Forge 47.4.20 stock pack on a disposable loopback server.
Native writers are used in isolation. No player, connection, inventories,
storage grid, networking handlers, authentication changes or production
deployment is involved.

The exact Applied Energistics 2 15.4.12 JAR SHA-256 is
`b9c5928893a20d3feb0b4393e2c23d756a16d9abee24d9c14c98e6096d53844d`.
The original two AE2 key types are crossed with the Forge snapshot, the
live AE2 registry lookup and its raw ID lookup. Original `AEKey` and
`GenericStack` data writers/readers audit tagless stone and water, with
scalar sample amounts for present stacks and an absent stack. These do
not prove tagged keys or any storage/UI behavior.

Fluid evidence pairs the original 52-entry `minecraft:fluid` and later
25-entry `forge:fluid_type` registry frames with IDs and object identity
witnesses from the same boot. The 52 relations are read from original
`IForgeFluid.getFluidType()` properties. The JS proof refuses incorrect
or incomplete identities and stale relationships. The AE2 writer checks
use the previously installed item table and a detached fluid lookup; the
fluid registry itself is not installed in replay until its actual frame.
The later fluid type table is an audit input only, not installed or
acknowledged in advance.

Reproduce with `OMNI_PW2_AE_KEYS=1`, `OMNI_PW2_FLUID_RELATIONS=1`,
`OMNI_PW2_REGISTRY_FRAMES=1` and `OMNI_PW2_CAPTURE_REQUIREMENTS=1` for
`tools/real-pw2-post-login.sh` using the original local pack and approved
test EULA. Enable earlier capture flags in the same boot for ordered
replay; do not mix evidence from different boots.

Point `OMNI_PW2_AE_KEY_DIR`, `OMNI_PW2_FLUID_SESSION_DIR` and
`OMNI_PW2_AE_FLUID_SESSION_DIR` at that same fully populated fixture
directory, then run:

```sh
node --test client/pw2-ae-key-types.test.js client/pw2-fluid-session-witness.test.js \
  client/pw2-ae-fluid-session.test.js
```

The ordered replay passes frames 13 and 14, for 14 of 28 registry
frames in this exact stock queue. It refuses frame 15
(`aether:advancement_sound_override`, five entries) without a reply.
The audited sequence does not transition to PLAY. All ordinary
configuration, advertised channels and authentication remain unchanged.
