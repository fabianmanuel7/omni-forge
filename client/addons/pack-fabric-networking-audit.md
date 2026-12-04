# Forgified Fabric Networking in Forged Through Time

This is a separate vanilla Custom Query even when embedded in the Forge login
sequence. It is **not** a Forge-negotiated SimpleChannel or a
`fml:loginwrapper` inner packet in the observed exact pack.

- Outer `fabric-api-0.92.6+1.11.15+1.20.1.jar` SHA-256:
  `ffb61c81b9025297048fd647902f4c67c016073c0e94da100125e9aa1168c194`.
- Embedded `fabric-networking-api-v1-1.3.14+fb7c822677.jar` SHA-256:
  `4b1738c13e90ac5464ef6b06530dac72422c932985d52b44df83869557f43af5`.
- Embedded `fabric-registry-sync-v0-2.3.6+1c0ea72177.jar` SHA-256:
  `64be5ac6eb88989e4babc3fdd833aa29de369949b3a4e0ff23c7ccfa2ba0e548`.

## Login

`NetworkingImpl.lambda$new$0` sends `fabric_networking_api_v1:early_registration`
as a raw `ClientboundCustomQueryPacket(id, key, body)`
(`ServerLoginNetworkAddon.createPacket`). The body is a VarInt count
followed by the server's global PLAY receivers as Minecraft ResourceLocation
strings. `ClientNetworkingImpl.lambda$clientInit$1` retains that list as
remote metadata; it builds the reply from its **own** global PLAY receiver
registry. `ClientLoginNetworkAddon` sends the same vanilla query ID with
a raw `ServerboundCustomQueryPacket(id, body)`. No extra field, internal Forge
discriminator, auth action, or outer `fml:loginwrapper` serialization is involved.
Zero supported local application receivers produces **`00`**, not an absent
optional body and not a reflected server list.

`createPackFabricNetworkingSession({receivers})` enforces bounded Java-shaped
lists and only advertises the explicit existing callable local receivers.
Omit receivers for a truthful empty list. Calling `login(body)` returns raw
response bytes without sending anything. Keep this in the established
Forge login sequence rather than altering authenticated profile, registry
validation or other phase checks.

## PLAY

Fabric's `minecraft:register` and `minecraft:unregister` serialize ASCII
resource names separated by a NUL, without a final separator. Its initial
PLAY advertisement omits the frame if there are no receivers. This is
separate from the length-prefixed login format. A received list is just an
observation about the remote's receivers, never activation of a local decoder.

The only Fabric application join candidate found in the nested JAR scan was
`fabric:registry/sync/direct`. The server's Fabric join callback can emit it
without consulting `canSend` if it has a nonempty sync map. The map only
contains registries marked `SYNCED` and `MODDED`; none of the scanned
pack code marks a registry `SYNCED`, and the builder returns null for an
empty map. The already observed exact pack run confirms zero early offers,
zero local offers, and real `join_game` before a separate Architectury
Fossil payload failure. No Fabric registry frames were needed before that point.
Do not advertise the direct registry channel without an actual verifier.

The separate `createFabricDirectRegistryObserver({validateEntry})` handles
a bounded, genuinely received direct registry sequence if one is present.
Raw data chunks concatenate until the zero-byte terminator. The inner
format groups registry and entry namespaces; empty namespace means
`minecraft`. Entries are encoded as runs of sequential IDs, with signed
VarInt start deltas relative to the previous run's last ID, which can be
negative across namespaces. The observer requires independent validation
of each mapping and never changes the existing Forge registry or replies.

## Test evidence

The Java fixture uses the same exact Minecraft VarInt/ResourceLocation
writers as both early-registration handlers, and invokes the original
Fabric `DirectRegistryPacketHandler` grouped-map writer for a case exercising
negative deltas. The input identifiers used by the fixture are synthetic;
the prior exact-pack trace supplies observed query/join evidence. No
server boot was needed for the Java fixtures.

```sh
node --test client/addons/pack-fabric-networking.test.js
# Optional OMNI_FABRIC_GOLDEN points to fresh pack-fabric-networking-probe.java output.
```
