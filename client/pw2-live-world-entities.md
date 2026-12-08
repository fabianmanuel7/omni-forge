# PW2 9.3.0 | 1.20.1 protocol 763 entity packet witness (detached)

No PLAY receiver or Forge registration changes. This is an ordered **packet
projection**, not a native ClientLevel, game loop, proof of a joined player,
or an adapter sufficient for Undergarden. Do not advertise a channel from it.

**Boundary.** Construct `startPw2WorldEntityWitness(login)` per actual socket
only after its own Forge play-start and identity checks. This constructor
checks selected fields; it does **not** validate the handshake, dimension
codec, identity, stream ordering or authenticity for you. Deliver decoded
events via `observe(name, params)` in Minecraft packet order, including
events nested in bundles. No timers, sockets, listeners, responses, globals
or packet buffers retained. `packetFact(id)` returns a frozen last observed
record, or undefined; neither asserts native presence/absence.
`getById(id)` provides only supported positive packet observations or throws;
it **never** turns lack of evidence into a null entity. `level` is an epoch
token, not a native level. `close()` on disconnect or stream gap. Invalid
input/overflow closes and clears the whole witness.

For the narrow Lootr positive, the connection owner may first call
`installPw2WorldEntityTypes(session, acceptedEntityTypeSnapshot)` during
Forge registry acceptance, then `startPw2WorldEntityWitness(login, { session,
entityTypes })` after PLAY validation. The connection token must be unique
and kept with that connection. Installation and binding are one-shot. We
reject wrong name sets, duplicate/invalid numeric IDs, aliases, overrides,
and blocked IDs. Both lookups return the same immutable row, and all IDs
come from the supplied snapshot, not a fixture. The authority brand prevents
passing a lookalike, a detached proof object, or another socket's mapping
under a different token. It does not authenticate the owner's input or
prove that the owner's socket accepted the server. Unbound witness use
does not recognize a Lootr cart.

| Physical 763 event | Effect and limit |
|---|---|
| login / respawn | Seed local ID from the validated login. A respawn (including the same dimension) changes the epoch and forgets all remotes. Same-dimension native respawns may retain remotes: intentionally unknown, not removed. |
| player_info: add_player / player_remove | Player-list membership precedes named player creation. A player-list removal alone does not remove a spawned player. |
| named_entity_spawn / spawn_entity_experience_orb | Positive record of an explicit tracked remote player (requires PlayerInfo) or XP orb. Not a simulation of native ticks, orb lifespan or Forge event cancellation. |
| spawn_entity | Generic vanilla add including mobs/objects/painting. Records actual on-wire type ID and UUID. Numeric type is **not** a vanilla lookup. No custom factory or multipart child inferred; clears previous facts. |
| custom_payload fml:play, index 0 | Validates Forge SpawnEntity outer frame: type VarInt, **fixed i32** entity ID, UUID, finite doubles, pitch/yaw/head, three shorts within producer bounds, one length-prefixed extra-data field, exact exhaustion. Only a bidirectionally matched Lootr cart with zero extra bytes yields the narrow positive. Other types do not execute factory code or parse private extra data, and invalidate older observations. |
| entity_destroy | Forget listed IDs; a later ordered spawn may reuse the ID. No negative lookup or tombstone inferred. |
| collect / unload_chunk | Invalidate collected ID (partial stacks and XP may survive), or forget all tracked IDs on unload (no chunk/position model). |
| custom_payload minecraft:brand | Exact existing string validation and exhaustion, has no world effect in OmniForge. |
| Other custom payloads (including other fml:play indices) | Forget all entity/profile facts rather than assuming third-party consumers do nothing. **Not** an accepted or decoded channel. The owner must still reject unaudited channels as before. |
| Other names fed as lifecycle events | Throw and invalidate; no generic success path. This is not a socket packet dispatcher. |

Intentional limits: 4096 entity rows, 4096 profiles, 4096 IDs per list, 64 KiB
Forge private spawn data, nonnegative signed-31-bit entity IDs.
Exceeding the supported subset is an error, not truncation or eviction. No
native registration can be derived from observed vanilla spawn envelopes.
Client-created entities, history gaps, item/living-entity ticks, spawn-event
cancellation, player/profile races, custom entity packets/factories and
multipart child ID allocation/removal are unproven. A matching row alone
cannot establish an arbitrary native `ClientLevel.getEntity(id)` result.

## Grounding and next productive providers

- The installed pinned minecraft-data protocol 763, used by minecraft-protocol,
  supplies actual event names/field widths. Nine detached tests include real
  1.20.1 clientbound serializer/deserializer roundtrips and synthetic
  discriminator-0 cart envelopes; that tests the JavaScript path, not a
  socket login, actual native cart wire capture, or native factory execution.
- The stock rows checked by tests are a **registry-only** extraction
  from stock saves at `fml.Registries["minecraft:entity_type"].ids` keys
  `K,V`, lexically sorted with `name<TAB>id` header and trailing LF.
  The TSV SHA-256 `14d8daabfee481e201fdbbb410cb395c305f062f134d677010b4e332e8394b23`
  is byte-for-byte equal to the earlier original stock Forge authority
  reported in [final registry boot](../evidence/pw2-final-registry-native-recheck.json).
  The 1216-name digest `73c2ef69…` independently matches the [captured native
  LOGIN frame](../evidence/pw2-registry-tail-native-recheck.json).
- [Forge NetworkInitialization](https://github.com/MinecraftForge/MinecraftForge/blob/1.20.1/src/main/java/net/minecraftforge/network/NetworkInitialization.java):
  SpawnEntity is discriminator 0; OpenContainer is 1.
  [Forge PlayMessages](https://github.com/MinecraftForge/MinecraftForge/blob/1.20.1/src/main/java/net/minecraftforge/network/PlayMessages.java):
  a spawn may legitimately produce no entity; extra data is type-specific.
  Exact PW2 Forge 47.4.20 universal SHA-256
  `3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874`;
  SpawnEntity class SHA-256
  `52cda2cf9923e02de0ee2463f56069ba3e59436e8a8543436ad4d3486bbc52bd`.
  See the pinned bytecode audit in [PW2 Lootr](../evidence/pw2-audit-lootr.md).
- **Lootr specific proof**: `javap -c -p` on the original hashed Lootr
  and Forge JARs confirms `LootrChestMinecartEntity.m_5654_` delegates to
  `NetworkHooks.getEntitySpawningPacket`, which constructs real
  `PlayMessages.SpawnEntity` sent on `PLAY_TO_CLIENT`. The known Lootr
  `ModEntities.lambda$static$0` custom factory directly calls
  `new LootrChestMinecartEntity(LOOTR_MINECART_ENTITY.get(), level)`
  and returns it, without reading the spawn packet. The verified original
  producer has **zero** extra bytes for the cart because no superclass or
  interface implements additional spawn data here.
  The original Forge handler looks up the type, invokes the custom factory,
  assigns the server ID and UUID, then inserts it into ClientLevel when
  present; mod events/runtime conditions are still outside this projection.
  Hence a validated packet asserts a tracked cart observation, not verified
  native render or client-world state.
- **Lootr to complete**: native local capture of spawn/remove/reset, connect
  ordered lifecycle to the existing Lootr open/close model and use a
  real level/section source for block model updates. Missing or stale
  evidence is still unknown, so no absence or no-op proof is established.
  This does not close mandatory `lootr:main_network_channel@2`.
- **Undergarden**: separately establish validated live particle ID/name/
  ParticleOptions singleton, and actual native-compatible entity lookup,
  including when absence is proven. Exercise original Utherium crit packets
  across real remote-target join/removal. This projection is insufficient
  for global absence, arbitrary mod mobs or claimed emitter equivalence.

Run: `node --test client/pw2-live-world-entities.test.js`.

### Compact negotiated identity handoff

The exact loopback PW2 FML candidate now has a one-shot
`takePw2PlayEntityOwner(socket)`. It yields the compact indexes from its own
accepted registry, not the TSV, a copied map, or IDs from another connection.
It is unavailable before validated PLAY, with a different TCP socket or policy, after
failure, or after connection end. The physical login owner must call it
only after its expected local identity check. The consumer must still
dispose its projection on disconnect or a packet gap. One session should
use **one** ordered world witness across eventual receivers, not separately
claim the same token for every mod. This handoff is inert until consumed;
it cannot establish entity presence, activate a channel, or confirm that a
real socket reached PLAY. The original-registry fixtures exercise the
boundary with actual stock snapshot bodies in memory.
