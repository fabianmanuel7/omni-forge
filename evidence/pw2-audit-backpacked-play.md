# PW2 9.3.0: Backpacked 3.0.9 play-side observations

- Original JAR `backpacked-forge-1.20.1-3.0.9.jar` SHA-256
  `2b9b07d873fc3a913e6f259cd0e85c45999e1f1c03927a7202fbd4f7fb185d14`.
- Minecraft 1.20.1, Forge 47.4.20, Framework 0.8.0.
- Channel `backpacked:play@1`. Its separately audited [login
  catalog](pw2-audit-backpacked.md) is the namespace for cosmetic IDs.

## Direction and original consumers

- `MessageSyncUnlockTracker` is clientbound and is sent by
  `UnlockManager` on Framework's logged-in, respawn and dimension-change
  events, if a tracker exists. The writer starts with a **signed
  big-endian 32-bit count**, then writes canonical ResourceLocations.
  `ClientPlayHandler` adds each observed ID to the current local tracker;
  it does not clear or replace the existing set when it reads this
  message. The presence of a challenge in the login catalog is not an
  unlock.
- `MessageUnlockBackpack` carries one ResourceLocation. The server
  publishes this on unlocking a backpack; the client looks up the ID in
  its catalog, updates the tracker and may display a toast. It does not
  acknowledge this message.
- `MessageSyncVillagerBackpack` is sent on tracking an equipped wandering
  trader. Its body is a **signed big-endian 32-bit entity ID**. The official
  consumer looks up the entity and updates its local trader state, if
  available. It does not acknowledge this message.

The projection accepts only the previously installed exact stock catalog
and only these message types. Ledger state is a bitset over 15 known
IDs; a repeated delta is idempotent. An unrelated or malformed frame
causes no mutation. The trader frame is reported as a scalar event only,
with no entity creation, renderer, or retained trader set. The adapter
does not emit network messages, cannot advertise the PLAY channel,
and is not activated.

Backpack UI/container messages, slots and augments, equipped models,
Framework entity-data transports, other modpack channels, and actual
world admission are outside this projection. For example,
`BackpackContainerMenu.handleSyncSlots` sends `MessageSyncUnlockSlot` to
players with the matching backpack menu open, not as a substitute for
the initial unlock-tracker message. Do not use these three
observations as proof of complete Backpacked PLAY compatibility.

## Original writer evidence

The Java 17 fixture `client/addons/pw2-backpacked-play-encoder.java` has
a standalone entry point that was run against the exact Backpacked and
Framework JARs, the SRG Minecraft server JAR and its Forge library
classpath. This invokes the message classes' own `encode` methods,
without a client, Forge world or account. It emits synthetic bodies for
an empty tracker, a two-ID tracker, an unlock and a tracked trader ID.
In the original registration, `ForgeNetworkBuilder.build` registers
PLAY messages first with counter 1; `Network` registers these message
classes fifth, sixth and ninth. The standalone output omits those
discriminators.

The disposable stock Forge run independently confirmed the entire
SimpleChannel frames, including IDs 5, 6 and 9. The samples served
synthetic values and no account or live server was involved.

| Sample | Bytes | SHA-256 |
| --- | ---: | --- |
| empty | 5 | `49e8e3297545c15ab6a79471a7a34d43e24a8f1cb25ea3d8417c61f699267a3f` |
| tracker | 55 | `c0adec7dbaeaea22686b88410e3784c05c78f3865655178f8a76ddd7454cfed5` |
| unlock | 26 | `06eb96d331a04c398cb0b653bccd68bd6e8a703be56368c76cf473e477781721` |
| trader | 5 | `a4522a83d1a402dd5644885a95737995f55b809d541cfc6f4ac149dd20475f5d` |
