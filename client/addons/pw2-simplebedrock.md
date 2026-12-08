# SimpleBedrockModel: stock server → headless hand animation hint

PW2 9.3.0 / Forge 47.4.20: stock TaCZ 1.2.0-hotfix bundles
`simplebedrockmodel-2.6.3-forge-mc1.20.1.jar` in its JarJar directory.
The mod's `NetworkHandler.init` registers a single message on the required
`simplebedrockmodel:network@0.1.0` channel: `ServerMessageSwapItem`, index
100, PLAY_TO_CLIENT. It is a zero-component Java record: the complete
Forge-framed payload is the single byte `64` (hex), with no body.

- The stock `ServerPlayNetHandlerMixin.applySwapOffhandDraw` sends the
  notification to the player's client following the server's hand-swap
  processing. It does not ask the client to perform the inventory change.
- On the physical client the stock message handler queues a Forge
  `SwapItemWithOffHand` event. `FirstPersonRenderHandler.onRenderHand` latches
  `forceHandSwapFlag` and a client START tick with an eligible animation clock
  and a local player consumes it when evaluating hand render state. Multiple
  arrivals coalesce; player logout resets it. It is not a command, sound,
  inventory synchronization or acknowledgement.
- This session receiver only preserves the bounded visual intent and reports
  its arrival. It sends no packets, changes no inventory and renders nothing.
  Its optional projection can consume it **only** when supplied those three
  eligibility facts. The headless path has no physical renderer/clock; it
  does not manufacture ticks or model state. Disconnect clears all state.
  The outer session is responsible for enforcing negotiated local PLAY phase
  and channel direction. The strict receiver rejects all but the stock frame,
  including trailing bytes even though the empty Java body reader ignores them.

## Reproducing the two controls

`bash client/addons/pw2-simplebedrock-fixture.sh /path/to/extracted/stock /path/to/jdk17/bin/java`
checks the owner, nested payload and Forge hashes. It runs the original
`NetworkHandler$PacketId.S_SLICED_PACKET.value()`, a detached real Forge
`IndexedMessageCodec` using the mod's original record writer, the mod's
original reader, and a Forge re-encode, all without creating a socket, world
or game client. The expected observed line is
`OMNI_PW2_SIMPLEBEDROCK 100 PLAY_TO_CLIENT 64`. This detached control does
not dispatch an actual game event. Native stock registration is independently
pinned in `pw2-native-channels.tsv` and `pw2-native-packets-2.tsv`.

`node --test client/addons/pw2-simplebedrock.test.js` checks the census,
framing, rejection, lifecycle, session isolation, no client access and the
eligible-tick behavior. Neither control is evidence of a full Forge login.
