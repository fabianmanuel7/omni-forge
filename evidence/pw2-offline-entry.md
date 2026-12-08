# Offline entry attempt on a disposable stock Prehistoric World 2 server

This opt-in test boots a fresh copy of the original 303-JAR server on
`127.0.0.1` with Forge's normal mod negotiation intact. It turns off
Minecraft account verification **only in that disposable loopback copy**.
The allowlist remains enforced and contains one synthetic, deterministic
offline lab identity. The production world, service configuration and
online control are not used.

```sh
OMNI_PW2_JOIN_READINESS=1 OMNI_PW2_OFFLINE_DIAGNOSTIC=1 \
  bash tools/real-prehistoric-world-2.sh PACK_DIR JAVA_17 APPROVED_TEST_EULA RESULTS_DIR 25765
```

The tool tests the default candidate's strict session first. If preflight
reports unimplemented mandatory channels, the runner compares the preceding
validated receiver set with the current receiver set using independent
loopback sessions on one stock boot. Set `OMNI_PW2_OFFLINE_LATEST_ONLY=1`
to omit the historical intermediate profiles. No variant advertises an
unimplemented channel or changes server-side Forge negotiation.

The local evidence records client construction, normal and diagnostic
stages, early handler names, datapack declarations versus decoded bodies,
whether join and spawn packets arrived, and keepalives. Any verified
session is repeated with an independent connection. Mere TCP
connectivity, a received Forge packet, or an offline
username is not evidence of appearing in the world. The harness closes
the server cleanly and deletes the disposable world.

A reported successful reconnect also has to produce a separate
`offline-join-proof.json` after clean server termination. Its verifier checks
both exact-stock client receipts (zero missing, ordered join/teleport/
keepalive/completion, no forced socket shutdown) and the stock log (one
loopback boot, two join-and-leave sequences, then shutdown). Each native
login must also match its client's TCP source port and PLAY entity ID; the
harness records those only as local evidence, not in the proof summary.
The RSS field is the peak of the local client process over both connections,
not a per-session measurement or an EC2 result. A refused comparison does
not produce this file, and unit tests of the verifier are not live proof.

## Same-boot retest with the live datapack option

The strict test still failed preflight (90 of 93 required channels
missing). The older diagnostic stopped before replying to the ModList
because it did not recognize the 56 advertised datapack names. The
opt-in diagnostic validated all 56 names and advanced to Forge's
`minecraft:command_argument_type` snapshot. It stopped at the unsupported
`backpacked:backpack` argument type. No datapack bodies were received;
Forge sends those with the PLAY login packet, which this run did not
reach. The world log showed no player join. See the
[comparison](pw2-offline-datapack-recheck.json).

The direct protocol parser test verifies how the physical NBT field is
extracted, not that the stock server reached that path. Existing
socket-free tests remain separate from the real offline diagnostic.

## Same-boot command and Moa retest

The unmodified offline test installed all 85 original command argument
types with the command option. This fixed the Backpacked snapshot error
and exposed Aether's Moa registry. The combined diagnostic then also
installed all five stock Moa descriptors with IDs from the actual
connection. It stopped at the unknown
`ae2:fluix_researcher` villager profession. The Serene Seasons receiver
was included in the last profile, but no PLAY packets reached it.
The candidate still lacked 89 of 93 mandatory channel versions; the
server independently logged mod-channel mismatch during the run.

No client completed LOGIN, joined, spawned, or received a keepalive.
The PLAY command decoder only passed unit/protocol parser tests, not a
live command tree. See the [run comparison](pw2-offline-commands-recheck.json).

## Same-boot villager profession retest

The unmodified offline server sent all 18 professions, including
`ae2:fluix_researcher`. The candidate installed their original,
connection-local IDs, reached the item registry and stopped at
`Unsupported stock registry remapping: minecraft:item`. The profession
view does not implement villager behavior or the separate villager-type
registry. The candidate additionally offered its bounded GlitchCore v1
config receiver; its profile still lacked 88 of 93 mandatory channels.
The server separately logged a mod-channel mismatch. Neither the
GlitchCore receiver nor the PLAY datapack and command readers received
live bodies, and there was no verified join or reconnection.

See the [run comparison](pw2-offline-villager-recheck.json). The ordinary
profile is unchanged. The expected item alias and override are described
in the [remap audit](pw2-remap-and-datapack-recheck.json); the item name set
still needs independent verification without reusing captured wire IDs.

## Same-boot LR Tactical registry retest

The prior candidate stopped at the LR Tactical type registry. The opt-in
candidate installed the one audited type, `lrtactical:normal`, using the
current connection ID, then stopped at the Applied Energistics cable bus
in `minecraft:block_entity_type`. No `lrtactical:network` version was
advertised: the original channel has other packets the registry reader
does not implement. The strict profile stayed unchanged and the
diagnostic still lacked 88 mandatory channel versions. No player joined.

The next unaccepted frame contained 667 block entity types and no
remaps. Its raw hash differed from the historical frame, but the
canonical, sorted registry/ID/name rows hash matched the independent
native audit. That match anchors the recorded names-only checksum for
the next round without making old numeric IDs authoritative. The
telemetry did not install or acknowledge the block entity registry and
does not imply support for its NBT or chunks. See the [local connection
comparison](pw2-offline-lrt-recheck.json) and the [verified names
digest](fixtures/pw2-block-entity-name-set.json).

## Same-boot block entity and Wither channel retest

On the original offline loopback server the combined experimental
candidate installed all **667** block-entity identities from its own
connection and then accepted the stock Forge display-context snapshot.
A prior same-boot probe confirmed the same block-entity names digest but
a different canonical ID-row digest than the historical audit. The
catalog deliberately pins only the names and does not install any NBT,
chunk, or Java object behavior.

The Wither Spawn Animation v1 profile now installs a fresh receiver for
its audited server-to-client packet, with both map flag values and the
empty world scope recognized. This accounts for one more of 93
mandatory channels in status (88 missing previously, now 87). No
Wither PLAY packets reached the client in the stock run; their handling
was independently exercised in a simulated negotiated PLAY session.

The combined probe ended with a connection reset after display contexts.
A block-only probe reset earlier, and the server independently logged
mod-list channel mismatch. No player joined or spawned, no keepalive
was received, and there is no verified reconnect. The default profile
still lacks 90 required channels. See the
[same-boot comparison](pw2-offline-block-entity-recheck.json) and the
[next independently audited channels and identities](pw2-admission-next.md).

## ConfigLib, tool tiers and three typed registry identities

The exact original Forge writer emitted a 1,217-byte Better Archeology
ConfigLib packet with 25 values. The candidate's receive-only overlay
matched the original Java reader's state digest and clears at disconnect.
The native Forge tier writer produced a third different ordering of the
same 24 names. The opt-in client keeps the order sent in this session,
with exact membership, and clears it at disconnect. Tier handling adds
no declaration, because the version was already a core Forge capability.

The experimental login can now validate the next Backpacked, Twilight
Forest and AE2 identity tables, in their original positions and without
reusing old numeric IDs. Detached data proofs are still separate, and
these tables do not install any of the three mods' PLAY channels. The
Create Enchantment Industry codecs are detached reference tools; neither
registers a channel nor sends game actions. See the
[CEI codec audit](pw2-cei-edit-codec.md).

In a separate unmodified offline stock-server boot, the current
candidate removed ConfigLib from Forge's **actual** version-rejection
list (87 to 86); the comparison added no other rejected channels. Its
client-side login accepted Backpacked's 13 augment identities,
the stock stat-type snapshot, and Twilight Forest's five enforcement
identities. The reference reset after display contexts; the candidate
reset after enforcement. It did not receive the menu or AE2 identity
snapshot, nor any ConfigLib or tier PLAY packet. There was no
join, spawn, keepalive or reconnect. Both Forge boots shut down cleanly.
See the [same-boot comparison and separate native writer evidence](pw2-offline-configlib-tier-recheck.json).

## Crafting on a Stick and menu identities

The exact candidate can negotiate Crafting on a Stick v1.0.0. Its only
packet is an explicit zero-argument, serverbound Curios action. The action
is unavailable until the session has negotiated that version and confirmed
its position after PLAY, and it is revoked at disconnect. Normal startup
never sends it, including the real-server diagnostic. The headless client
still does not implement Curios itself.

A separate exact native Forge writer run confirmed 257 menu identities.
The login opt-in validates their full names and uses only the IDs received
on that connection; it does not authorize opening menus, slots, or click
semantics. Original frames #1–13 were also replayed successfully through
the login state machine off socket. The same native run verified four
Create Enchantment Industry samples against the original Forge writer and
reader. CEI stays detached and is not advertised. See the [menu audit](pw2-audit-enforcement-menu-replay.md),
[Crafting on a Stick codec](pw2-crafting-on-a-stick-codec.md) and
[CEI native samples](pw2-cei-edit-codec.md).

On the separate disposable stock boot, the reference and candidate were
tested on the same server. Forge removed only Crafting on a Stick from
its actual version-rejection list (86 to 85). The candidate then accepted
all 257 menu identities and both AE2 key-type identities on its real
socket, reaching past the reference's Twilight Forest snapshot. The
candidate disconnected with EPIPE before fluids; there was no PLAY,
join, position confirmation, keepalive or successful reconnect. No
Crafting on a Stick action was sent. Both lab servers shut down cleanly.
See the [same-boot socket comparison](pw2-offline-crafting-menu-recheck.json).

## MezzConfig, YUNG's Cave Biomes and a bounded catalog batch

In the standalone native writer test, the exact YUNG JAR emitted both
registered clientbound payloads byte for byte, with the stock unsigned
SimpleChannel discriminator. The client retains presentation state per
level; it does not render, reply, or report coordinates or seeds.
In a separate stock Forge/MezzConfig writer and reader run, both registered
Mezz packet IDs were verified, including two different typed JEI settings
frames. The exact client receive path retains only connection-local
snapshot state and cannot grant server permissions or send a reply.
See the [YUNG writer audit](../client/addons/yungs-cave-audit.md) and
[Mezz receiver audit](../client/addons/pw2-live-mezz-config-audit.md).

The login opt-in includes exact names-only catalogs for #14–21. They
retain current numeric IDs in bounded arrays, not historical IDs,
and reject remaps and unknown names. No recipes, sound, fluid, particle
or painting behavior is installed. #22–28 are still explicitly rejected.
The [native tail comparison](pw2-registry-tail-native-recheck.json)
documents the separate catalog source evidence.

On the same disposable stock server, Forge rejected 85 channel versions
for the reference and 83 for the new candidate. It removed only
MezzConfig and YUNG's Cave Biomes from its actual rejection list. The
candidate installed all 52 fluid identities and the 5 Aether advancement
sound identities on its socket, then reset before the recipe-serializer
snapshot. The rest of the batch was not reached. Neither receiver got a
live PLAY packet in this run, and no join, confirmed position, keepalive
or reconnect was observed. Both stock boots shut down cleanly.
See the [actual socket comparison and native Mezz frame hashes](pw2-offline-mezz-yungs-catalog-recheck.json).

## Farmer's Delight, Soul Fire'd and the remaining registry identities

For the exact pack, the only Farmer's Delight indexed packet is an empty
client-to-server skillet flip. The receiver rejects inbound frames.
The sender can be used only through an explicit action in negotiated,
position-confirmed PLAY with the session witnessing the player's own skillet
in active use. The stock socket diagnostic never installs that action
callback and never sends the packet. See the [original writer audit](pw2-farmers-send-only.md).

Soul Fire'd has just two clientbound packet types in the pack. Their
original Java writers and packet constructors were verified, including
optional fields, and the local state includes the original
Supplementaries startup registration. The receiver keeps only bounded
descriptive definitions, first registration wins, and never applies
damage, sends a packet or logs resource names. Disconnect clears the state.
See the [native Soul Fire audit](../client/addons/pw2-live-soul-fire-audit.md).

A separate stock native writer exported all 28 registry snapshots. The
ordered in-memory replay accepted them with the current IDs; corrupt,
missing, truncated and reordered frames were not acknowledged. The
last seven include 14,696 block identities with the one verified
Farmer's Delight alias; block IDs are not block-state IDs. No chunk,
entity, recipe, sound or other game behavior is inferred. The original
remaining Forge configuration queue is tracked in the
[next config audit](pw2-config-queue-next.md).

On the same disposable stock server, the candidate narrowed the actual
Forge version-rejection list from 83 to 81, removing only Farmer's
Delight and Soul Fire'd. Its real socket accepted the recipe-serializer
identity catalog (#16) and then closed with EPIPE before the
sound-event snapshot. The later catalogs were verified by the
separate native frame replay, not that socket. The candidate did not
enter PLAY, receive a position or keepalive, or reconnect successfully.
No skillet action or live Soul Fire payload was observed.
See the [actual same-boot socket comparison](pw2-offline-soul-farm-tail-recheck.json).

## Particular and the first typed Forge-config profiles

Particular's exact stock registration has one message, ID 0 with no
body. The original Java reader and writer round-tripped the one-byte
frame. The pack and bootstrap reference census found no producers that
send it during normal operation; the original registered handler marks
it handled without changing state or writing. The opt-in receiver
matches that wire behavior and rejects all other bodies. See the
[Particular audit](pw2-live-particular.md).

A separate native Forge boot produced all 36 original configuration
frames after the registry queue. Three have new per-session typed
receipts: Charging Gadgets, Lost Aether Content and XP Tome. Only these
and Forge's existing configuration parser are covered, not the 32
remaining files. Original and changed samples matched NightConfig;
the in-memory replay accepts the independently verified supported
frames in varied order after all 28 registries, rejects duplicates
and unknown files without a reply, and clears the projections at
disconnect. See the [three schema checks](pw2-live-small-server-configs.md).
The new [detached CEI menu decoder](pw2-cei-menu-opening.md) is not a
channel declaration. The opt-in Java opening probe compiled, but the
native opening capture, slot 36 and selection evidence remain pending.

On the same disposable original server, the reference had 81 rejected
channel versions and the candidate had 80. Particular was the only
change in Forge's actual rejection list. The candidate's socket closed
with EPIPE after the Aether advancement-sound identity snapshot; no
configuration or Particular PLAY body arrived. Which pipelined registry
was last read varies across boots as Forge closes the connection. There
was still no join, confirmed position, keepalive or reconnect. Both
stock boots shut down cleanly. See the
[socket comparison and native config metadata](pw2-offline-config-particular-recheck.json).
