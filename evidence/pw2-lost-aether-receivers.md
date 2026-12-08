# Lost Aether Content 1.2.3: detached receiver evidence, not a channel claim

Stock mod `lost_aether_content-1.20.1-1.2.3.jar` SHA-256
`699cc6fed1ddf8f46becb169f0ffc38acf4a3e93fcdf7f7cdf1ce28deff15505`.
The pinned stock `pw2-native-channels.tsv` and `pw2-native-packets-1.tsv` enumerate
`lost_aether_content:main@1`, rejected when absent, with original
`com.legacy.lost_aether.network.SetWingTypePacket` at index 0 and
`SyncPlayerPacket` at 1, both with writers/readers and no registered network
direction. This is *not* proof either packet goes both ways: both original
receivers run on Dist.CLIENT and the stock producers examined use PLAY_TO_CLIENT.

## Independent codec witness

Run from the checkout:

    bash client/addons/pw2-lost-aether-fixture.sh PACK JAVA17 > /tmp/lac-vectors
    cmp /tmp/lac-vectors evidence/fixtures/pw2-lost-aether-golden.txt
    node --test client/addons/pw2-lost-aether.test.js

The standalone original Forge indexed writer, configured from the exact native
registration evidence, invokes the original two writers. Original decoders consume
the full packet body and re-encode identically. There is no socket, world, client
or call to the game network handlers. 36 signed id/wing boundary vectors plus
4 actual LCPlayer.writeAdditional → packet → LCPlayer.read round trips;
golden digest `3a11b496d740c0342018fb3511cfe02251ae3ba4fe5f79939af82226c534c430`.
The LCPlayer capability holders in this standalone test are detached, **not**
attached to a real player.

* **Wing**: signed big-endian int, then signed byte; the original setter stores the byte
  verbatim (not an ordinal clamp). LCEvents.onTrack only sends for FlyingCow/Phyg
  instances, with the tracking target's ID and its actual capability byte.
  SetWingTypePacket.handlePacket looks up *current ClientLevel* entity by that id,
  then requires an Animal and its attached IWingedAnimal. LCEvents.onCapabilityAttached
  installs this provider on FlyingCow/Phyg, not every Animal; Moa gets a different
  capability. Class inheritance matters and a registry name or spawn envelope
  alone is not an object or evidence of provider attachment.
* **Player**: one unnamed physical NBT compound, no player id. The target is
  Minecraft.player (the local player), through LCPlayer.ifPresent, never an
  arbitrary world entity. LCPlayer.read passes WhaleFogTime and PhoenixRiseTime
  (ints) and InKingFight (boolean) to its setters. Two setters call
  syncDataToClient(), but its sender requires a ServerPlayer and thus does not
  send from the original LocalPlayer. The strict detached projection accepts
  exactly the three fields typed as emitted by the native writer, in any order.
  It fails closed on other legal NBT shapes rather than claiming the full
  permissive Minecraft NBT getter semantics.

The JS observation keeps player fields only for the exact witnessed local
object and level epoch; logout, replacement and unknown world mutations discard
stale data. Positive non-animal player/orb/cart observations cannot be wing
targets. No caller-supplied capability bit or numeric type can authorize a wing
update. In particular the observer does **not** yet apply positive wing records:
there is no installed live certified Animal+IWingedAnimal owner. It performs no
network send, gameplay tick, class simulation, render, authentication or world edit.

## Optional combined native capture

Enable `OMNI_PW2_LOST_AETHER_HOLDERS=1` with stock entity types, channel inventory
and requirements capture. `Pw2LostAetherHolders.capture(server, dir)` constructs
two candidate native animals and two negative controls through their loaded
registered factories, with the live server Level as context, **without inserting
them into it**. It checks the original attached holder's identity and owner and
the still-loaded channel's original S2C indexed frame, and, if vanilla, writes
and cross-reads the original AddEntity bytes. Run the test suite with
`OMNI_PW2_LAC_HOLDERS_DIR=<same-boot frames directory>` to compare the receipt with
the original 1,216-row mapping. This is a dedicated-side factory and attachment
sample, not a physical client-side spawn or real join. The channel is NOT
announced; the next integration step is an audited session-owned client spawn,
resolve, replace/remove lifecycle for positive WingedAnimal targets.
