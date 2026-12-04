# Supplementaries exact Forge PLAY network audit

Artifacts: Supplementaries 3.1.43 (`6132fc23a2fe1da0ca57439b35526ee9a1a8d898397ff8e61b2d08fb951cdf6a`) and Moonlight 2.16.34 (`007c05ae799417ca7aa26669c5d97be9dface5b6fc27aca4ca8031cafe4ddd6e`), running with Forge 47.4.10. The pack's local handshake inventory records `supplementaries:channel@0`. The latter is not `@3`: the exact Moonlight Forge builder constructs/registers the SimpleChannel while its version field is initially 0, before Supplementaries calls `.version(3)`.

`ModNetwork` has 34 registration calls. Moonlight's Forge implementation assigns an incrementing discriminator starting at zero. Two registrations refer to the same `ClientBoundSyncTradesPacket` class (#3 and #12); the receiver decodes the same schema for both. The mod sends #2 as an ordinary PLAY packet after `PlayerLoggedInEvent`, not as an authentication or login-phase packet. `OnDatapackSyncEvent` resolves login/reload data calls for #1, #6, #8, #9 and #15. #18 may also arise around join through the player slimed-state hook. No client response is manufactured.

## Receive coverage and client-only behavior

| ID | Flow | Wire observation and behavior not executed |
| --- | --- | --- |
| 0 | S2C | Two JSON chat components and a one-byte mode; no chat/speaker display, narration, title, or commands. |
| 1 | S2C | Globe named compound; no generated globe texture. |
| 2 | S2C | UUID-to-username map; only its count is retained/logged, no authentication state or names cached. |
| 3, 12 | S2C | Container ID, MerchantOffers (three Forge item stacks per trade plus metadata), progression/restock flags; no menu changes or trades. |
| 4 | S2C | Entity ID and three f64 knockback components; not applied to game physics. |
| 5 | S2C | BlockPos and boolean antique ink; no sign rendering. |
| 6 | S2C | Songs list of named compounds; no playback or song-loader mutation. |
| 7 | S2C | BlockPos, two numeric block-state IDs, Direction; no moving block entity or chunk mutation. |
| 8 | S2C | Hourglass list of named compounds; no timer behavior. |
| 9 | S2C | Capturable-mob compound list and optional fish compound; no creature/data codec instantiated. |
| 10 | S2C | Selected song string plus UUID; no GUI. |
| 11 | S2C | Type ordinal and optional i32 extra data, f64 position and direction triples; no particles simulated. |
| 13 | S2C | Numeric entity ID and signed VarInt notes list; no sound. |
| 14 | S2C | Empty open-config signal; no GUI or settings modification. |
| 15 | S2C | Dimension resource key to signed VarInt light-level map; no map rendering. |
| 16 | S2C | Entity ID and flute-playing flag; no animations. |
| 17 | S2C | Effect location, power, relative signed byte block offsets, optional knockback, type and source ID; no world, physics or presentation changes. |
| 18 | S2C | Entity ID and signed VarInt duration; no entity status mutation. |
| 19 | S2C | BlockPos for cannon-control UI; no GUI, control or input. |
| 20–30 | C2S exclusively | SetSpeakerBlock, SetTextHolder, RequestMapData, SetBlackboard, SelectMerchantTrade, SetPresent, SetTrappedPresent, CycleSelectableContainerItem, RequestConfigReload, SyncCannon and RequestOpenCannonGui. Rejected inbound. |
| 31 | Both | Entity ID and quiver Forge ItemStack; no inventory mutation or sends. |
| 32 | Both | Entity ID and party-creeper flag; no behavior change. |
| 33 | Both | Enabled and jar flags, plus optional UUID when bytes remain; no cosmetics change or sends. |

Named compound framing is structurally validated, with the original bytes preserved as private observation for mod-owned data. Its Java serializers and datapack-driven objects are not reimplemented. The adapter retains one latest event of each kind under a 4 MiB wire-byte budget, with a 1 MiB input bound, bounded string/list counts and NBT depth/node bounds. Level changes drop gameplay observations; session end drops everything. Logs contain event kind/count only.

`pack-supplementaries-network.encoder.java` used the original pinned Java writers offline. The discriminator byte was supplied from Moonlight/Forge registration. For types that publicly require a game entity/world to instantiate, fixture data goes through the original wire constructor then its real writer. Nonempty real samples cover #6, #8 and #9, including #9's optional fish compound; focused tests also cover the exact writer's empty #8–#9 forms. Output: 24 vectors for all 23 inbound registrations, with both UUID variants for #33. The standalone registry's numeric item/block IDs are fixture values, not assertions about the full pack. Tests: `node --test client/addons/pack-supplementaries-network.test.js`, 3/3. No full-pack login, rendering, gameplay, or remote operation claimed.
