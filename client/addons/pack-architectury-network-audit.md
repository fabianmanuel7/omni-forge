# Architectury 9.2.14 Forge event envelope and native startup

Exact `architectury-9.2.14-forge.jar`, SHA-256
`218b471d0b8a1f6cda14cfc1beb9eeb0df54304500acc6c5613d9b88ec65d9af`.
Forge `NetworkManagerImpl` registers EventNetworkChannel
`architectury:network` with advertised version `1`. Its writer first
encodes the inner Minecraft ResourceLocation (canonical VarInt byte length
and UTF-8), then directly appends the payload body. There is no SimpleChannel
discriminator or extra body length. `packetIdentifier` reports only the
identifier and body byte count.

On `PlayerLoggedInEvent`, Java sends inner `architectury:sync_ids` with its
actual C2S receiver IDs: fixed big-endian signed int count followed by
ResourceLocations. The Java client replaces its server receiver set and queues
a reply with its *own* local C2S map, using the same inner identifier/body
format. This passive implementation has exactly the native sync receiver in
that map. It returns that one genuine declaration only after a complete valid
native sync which includes that native endpoint; it does not echo server IDs
or claim unsupported mod receivers. It sends no gameplay actions, and no raw
received packet bodies are logged or reflected.

`createPackArchitecturyAdapter({inbound})` takes an optional Map of exact
clientbound ID to a bounded Reader decoder. Added decoders are responsible for
specific checked body semantics and should stage results rather than mutate
state; the envelope validates full body consumption before publication. An
unregistered ID fails closed. Custom transforms and nested mod messages are
not covered by the envelope itself. Observed Fossils messages need a separate
typed handler; generic FTB/KubeJS/other Architectury payloads are not asserted.

`pack-architectury-network-golden.java` executes the original stateless
`NetworkManagerImpl.sendSyncPacket` method's exact instructions in an isolated
class (to avoid the Forge event listener initializer), with 1.20.1's original
FriendlyByteBuf resource framing. It produces Java input and expected output
fixtures without a running game server. Set `OMNI_ARCHITECTURY_JAVA_DIR`
to its output and run
`node --test omni-forge/client/addons/pack-architectury-network.test.js`: 3/3.
