# Particular: exact no-action PLAY receiver (PW2 9.3.0)

Minecraft 1.20.1 / Forge 47.4.20. Particular Reforged 1.6.2 JAR SHA-256
`4b1f8c41ee33d2a028be86e4a60749d90aeaef59e05285949633293f54cba4c7`.
The loaded stock channel census rejects absence for `particular:main@1`.
Its only registered message is `NetworkHandler$DummyPacket`, ID **0**;
Forge records original encoder and decoder, no explicit direction. The
status inventory's boolean alone is not evidence of support or optionality.

* In the exact original, `Main.commonSetup` enqueues `NetworkHandler::init`
  on the common setup event. The latter registers the one message. A particle
  registry and COMMON visual settings exist elsewhere; the network handler
  reads neither. It doesn't initialize a sync cache or send a login request.
* The writer returns without writing. The reader constructs a new fieldless
  packet and uses no bytes. `handle` enqueues an empty runnable and calls
  Forge's local `setPacketHandled(true)`; this is not an acknowledgement on
  the wire. There is no branch on sender, client, direction or gamestate.
* Generic serverbound and player-targeted send helpers exist. A static scan
  of 303 top-level plus 279 nested JARs (111,631 class entries), their script
  and configuration resources, and 361 loose config/script resources for the
  exact slash- or dot-qualified network class found only Particular's
  `Main`, `NetworkHandler` and `NetworkHandler$DummyPacket`. No gameplay
  call site constructs a dummy or calls the send helpers in those originals.
  This is not a claim about dynamically constructed third-party scripts.
* The headless receiver validates exactly one byte, `00`; the native body
  round trip is empty in both directions. No state needs to be retained,
  and no unsolicited request, reply, render, resource or world mutation
  should be emulated. Only the disconnect flag is per session. No client,
  callback or network handle is retained. Unknown or padded frames
  are rejected rather than mistaking unrelated bytes for a dummy packet.

Reproduce from the repo root:

```sh
bash client/addons/pw2-particular-fixture.sh /path/to/stock-pw2 /path/to/java17 |
  diff - client/addons/pw2-particular.golden.txt
node --test client/addons/pw2-live-particular.test.js
```

The Java probe invokes the original encoder, decoder and re-encoder
without a player or world. It adds the discriminator independently checked
in the stock registration census. This proves the exact codec, not a real
ingress, successful login or a graphical implementation of the mod.

**Not Signpost:** the independent Signpost fixture covers only the empty
join notice (206 / signed registration -50). The 23 other registrations,
including post part changes (0–3), waypoint GUI/teleport requests (4–8)
and waystone state, cannot be replaced by a generic empty handler.
