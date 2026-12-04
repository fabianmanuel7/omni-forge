# Sophisticated Backpacks channel (Forge 1.20.1)

Exact JAR SHA-256: `1e241870bc8aab7b709847e447156e12abc44d727ed7954b1c618da74347aa3b`, mod and wire version `3.24.67.2109`. The pinned Sophisticated Core dependency's base `PacketHandler.init` registers split #0 before calling the subclass's `SBPPacketHandler.registerMessages`. These registrations are Forge play only, not part of login:

| ID | Direction | Meaning |
| --: | --- | --- |
| 0 | S→C | Inherited split frame: VarInt byte count, phase byte, fragment bytes |
| 1 | C→S | Open backpack |
| 2 | C→S | Toggle upgrade |
| 3 | C→S | Explicit contents request, used for a tooltip/inventory interaction |
| 4 | S→C | Backpack contents: UUID, named nullable compound |
| 5 | C→S | Inventory interaction |
| 6 | C→S | Block tool swap |
| 7 | C→S | Entity tool swap |
| 8 | C→S | Close backpack |
| 9 | S→C | Client render/layout metadata: signed i32 slot index, named nullable compound, signed i32 columns taken |
| 10 | C→S | Open another player's backpack |
| 11 | C→S | Block pick |
| 12 | S→C | Capture effect: EntityType resource string, named nullable compound, two XYZ vectors (f64 each), yRot and xRot (f32 each) |
| 13 | C→S | Release captured mob |

Only #4 and #9 implement `ISplittableMessage` in the exact Backpacks JAR.
Core's sender uses 1,048,570 data bytes per full part, phase 1/0/2
(first/middle/last; phase 2 can also be solo), and a VarInt inner ID. The
receiver rejects other virtual IDs and retains at most 4 MiB in assembling,
with a separate cap of 32 recent observations and 4 MiB of retained wire
sizes. NBT is bounded and retained as opaque, detached wire bytes; absent
NBT remains `null`. This observer does not modify inventories, attach capabilities,
play graphics, interpret contents as instructions, send replies, or emulate
the GUI or any of the serverbound actions. The captured mob animation is
not taken as evidence that an entity was actually removed.

The Backpacks login, respawn, and dimension callbacks actually send a
`sophisticatedBackpackSettings` NBT tag using *Core's* player-settings packet
(ID 6 on `sophisticatedcore:channel`), not a payload on this channel.
The known Backpack contents notifications are request-triggered or tied to
open GUI state; #9 is client render/layout synchronization; #12 is a visual
broadcast. None is a request to reply.

## Proof

`pack-sophisticatedbackpacks-network.java` calls the exact original Java
writers for the three app payloads, the nullable #9 variant, and the original
Core splitter on a 1.07 MB #4 using the audited registration IDs. This
was run offline with Minecraft/Forge runtime dependencies and the two exact
mod JARs, without a server, client connection, or full-pack reboot. The six
compressed wire vectors are in `pack-sophisticatedbackpacks-network.golden.txt`
(SHA-256 `ca3655ba26cf12048ee9c86d16b1fab2b8187987b635d773f172c5fa53adba13`).
This verifies wire decode and reassembly, not successful gameplay or login.

```sh
node --test client/addons/pack-sophisticatedbackpacks-network.test.js
# Optional: OMNI_SBP_GOLDEN points to fresh Java probe output.
```
