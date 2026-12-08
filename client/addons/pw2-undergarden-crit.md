# PW2 Undergarden crit (detached observation, not a declared channel)

**Stock target**: The_Undergarden-1.20.1-0.8.14.jar, SHA-256
`43029e388ab455f8c9bcfc8653b9a57a3eb1ff6b435cf6e58722d2d4c50d2444`.
The channel is `undergarden:channel@1`; position 0 is
`quek.undergarden.network.CreateCritParticlePacket`.

- In the original JAR, `item.tool.UGToolEvents` is the producer. It broadcasts the
  damaged entity's network ID, duration 2, and the registered `UTHERIUM_CRIT`
  singleton. The effect notification is not the attack or the damage calculation.
- Wire: message index 0, two signed big-endian ints (entity, duration), Forge
  particle registry ID (VarInt). This is a reference to a particle type, not the
  Minecraft level-particle codec with its position, speed and options.
- The original client handler consults the current client level for that
  entity ID; when absent it requests no emitter. When present it casts the
  particle type to ParticleOptions and asks the particle engine for a tracking
  emitter. A ParticleType is not generally its own ParticleOptions.
- The JS helper only describes that one producer's effect. It requires a
  bidirectional particle authority and a **complete current-level** entity
  view with a distinct identity token per level lifetime, including re-entry
  into the same dimension. It holds no entity cache, performs no rendering
  and does not fabricate entities or outbound messages. Null means a
  verified absent entity, not unavailable world tracking. The ordinary live
  client does not yet supply the required lifecycle; leave this helper detached.

## Proof boundaries

The opt-in fixture in `pw2-undergarden-crit-java/Pw2UndergardenCritProbe.java`
uses the registered original writer on a disposable stock Forge server and the
original packet reader followed by a byte-identical rewrite. Cases contain a
synthetic positive entity ID, a negative signed-int control, and a non-options
type (dust) never emitted by the stock producer. No player, physical client
handler or actual critical hit is involved.

Run unit tests with `node --test client/addons/pw2-undergarden-crit.test.js`.
Set `OMNI_PW2_UNDERGARDEN_CRIT_DIR` to the capture directory containing
`undergarden-crit-native.tsv` and independently sourced
`particle-type-authority.tsv` to also check native frames against the stock
731-entry particle census. For the combined local Forge fixture, enable
`OMNI_PW2_UNDERGARDEN_CRIT=1`, `OMNI_PW2_PARTICLE_TYPE=1` and the registry
frame hook. A successful native cross-read is not a world join or a reason to
advertise this channel.

Stock witness: one actual capture produced raw ID 267 for Utherium crit and 14
for dust. The original-shape complete frame was `00000000ad000000028b02`.
SHA-256 of the three-row specimen TSV:
`d0cc54fc92a659333dd7b4003574d52ed63e7397e800a480f035aee361515964`.
SHA-256 of the independently exported 731-row particle census:
`315fbd8bd8ba9c5edb185fa76332408809615fb52c626a0d9740815283a70fc2`.
The JS does not hard-code the capture's numeric registry IDs.
