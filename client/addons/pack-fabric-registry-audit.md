# Forgified Fabric registry synchronization on the exact pack

## Immediate outcome

No additional registry **login query** is installed by this exact
fabric-registry-sync-v0 module. The separate networking API's native
`fabric_networking_api_v1:early_registration` login exchange is not part of
registry sync; its own handler must obey the real registration protocol.

This exact registry module has a possible **PLAY S→C**
`fabric:registry/sync/direct` custom payload. It is structurally independent
of Forge's registry/config negotiation and is **not** gated on the client
advertising a receive capability. However, the audited pack does not appear
to mark any Fabric registry `SYNCED`: a recursive scan of 242 JARs/45,681
classes (including nested modules) found no outside reference to this
attribute API/allocator or the direct channel. The audited local KubeJS,
scripts and config contain no direct references either. Exact local trials
already reached genuine PLAY (Curios, CreativeCore, Architectury and
Moonlight packets) after the networking exchange without reporting the
direct registry channel before their unrelated stop points. These observations
are not an unlimited PLAY-completion proof or proof against dynamic
registration. There is no reason to pre-advertise or reply to this channel.

## Java bytecode path

1. Forge-annotated `FabricRegistryInit` registers
   `ServerPlayConnectionEvents.JOIN`, calling
   `RegistrySyncManager.sendPacket(MinecraftServer, ServerPlayer)`.
   It skips the integrated server's private/singleplayer profile unless
   debugging. The configured ID is `fabric:registry/sync/direct`.
2. `createAndPopulateRegistryMap(true, null)` includes only local root
   registries marked **SYNCED**, also **MODDED**, which implement
   `RemappableRegistry`. No eligible registries means null map; the caller
   then skips the send. `RegistryAttributeImpl` starts empty,
   `FabricRegistryBuilder` defaults to **MODDED** and **CUSTOM**, and
   `RegistrySyncManager.bootstrapRegistries` only flips `postBootstrap`.
   The registry mixin marking modded entries does not set **SYNCED**.
   Forge registry sync success does not imply that this attribute was set, or
   that the pipeline is suppressed.
3. `DirectRegistryPacketHandler.sendPacket` writes its map and calls
   `RegistryPacketHandler.sendPacket`, which invokes
   `ServerPlayNetworking.send(player, id, buf)`. The exact networking API
   directly creates a native ClientboundCustomPayloadPacket and sends it;
   it contains no per-channel `canSend`/receiver-advertisement gate here.
4. `FabricRegistryClientInit` registers a client **PLAY global** receiver.
   It accumulates and applies the table to native registry state, or
   disconnects on invalid/missing remote mappings. Its `PacketSender` is
   unused; there is no acknowledgment or reverse registry exchange.
5. Connector's nested network mixins inspected here have no registry-direct
   filtering path; the nested registry data loader mixin adjusts data-pack
   resource paths/registration. The registry module's configured mixin lists
   have no login networking mixin. Dynamic registry codecs and vanilla
   join-game dimension data are separate from this static-ID custom payload.

## If the packet is actually observed

Keep it fail-closed until verifying a bounded observer against a local
real capture and an authoritative exact registry mapping. Do not drop or
acknowledge it based on Forge negotiation. The decoded table would use
native-style remap semantics, not define nonexistent local resource types.

- Body stream starts with VarInt registry-namespace bucket count. Each bucket
  has namespace UTF and registry count VarInt. Each registry has path UTF
  and entry-namespace count VarInt.
- Each entry namespace has namespace UTF and run count VarInt. Every run has
  **signed** VarInt delta plus VarInt path count and that many UTF paths.
  Last ID starts at 0 per registry, not per namespace. First ID in a run is
  last ID plus delta; thereafter IDs increment by one. Deltas can be negative
  between namespaces; range, duplicates and counts must be checked. Empty
  namespace means `minecraft`.
- Transport splits the raw serialized stream into full payload chunks, default
  maximum 1,048,576 bytes. **A zero-byte payload terminates it**, not a close
  command or generic empty ack. Routine zlib statistics only run in debug mode
  and are not a compression or data framing field here.

## Exact artifacts inspected

- Forgified Fabric API `0.92.6+1.11.15+1.20.1` SHA-256
  `ffb61c81b9025297048fd647902f4c67c016073c0e94da100125e9aa1168c194`
- Its nested registry-sync `2.3.6+1c0ea72177` SHA-256
  `64be5ac6eb88989e4babc3fdd833aa29de369949b3a4e0ff23c7ccfa2ba0e548`
- Its nested networking API `1.3.14+fb7c822677` SHA-256
  `4b1738c13e90ac5464ef6b06530dac72422c932985d52b44df83869557f43af5`
- Connector `1.0.0-beta.49+1.20.1` SHA-256
  `caf19c97c0fce9158e03e354d4ebf556e8f1745c868da5dc4f6b7498727ab29f`
- Connector nested mod SHA-256
  `c1fabe73c0f2ad1005744d48a16cc6da8ecf61520a6567f43a59cc2f5c51721d`
