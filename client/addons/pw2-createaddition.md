# PW2 9.3.0: Create Crafts & Additions energy display, headless

Exact original `createaddition-1.20.1-1.3.3.jar`, SHA-256
`9bf3ae15d86ec95d128542caf10e4b5498e49ca02f725b9302d6daecd5eae1db`.
Forge 47.4.20 registers precisely two IDs on `createaddition:main@1` in
`CreateAddition.postInit`. Neither registration specifies a direction in
the Forge table; the actual send and receive call sites determine direction.

| ID | Route in the original mod | Physical frame |
| --- | --- | --- |
| 0, ObservePacket | Client requests information while a goggles tooltip is populated | 1 discriminator + 8 packed BlockPos + 4 signed BE node |
| 1, EnergyNetworkPacket | Original observation handler sends latest energy data to the observing player | 1 discriminator + 8 packed BlockPos + 4 signed BE demand + 4 signed BE buff |

The four callers of `ObservePacket.send` in the original mod belong to the goggles
tooltips of the connector, liquid blaze burner, modular accumulator, and redstone
relay. The per-client tick decrements a ten-tick cooldown; it does not by itself
send a packet. This headless profile has no goggles overlay or pointed tooltip. No
request is initiated, no cooldown is fabricated, and the JavaScript handler
rejects ID 0 as incoming, even when it is a well-formed original outbound frame.
It does not implement a future UI observing a block and cannot be reused as one.

The ID 1 receiver schedules `EnergyNetworkPacket.lambda$handle$0`, which calls
`updateClientCache` and does not use the position, consult entity/world state, or
send a reply. It assigns two global integer values and the double result of
**signed int subtraction before widening**. For example, buff INT_MAX minus
demand INT_MIN produces -1. The headless session replaces one frozen three-number
snapshot per accepted update, never a map of block positions. A fresh session
starts at zero; closing disposes the previous session's snapshot. The original
JVM has static display fields, so this last step models session isolation, not
a claimed native disconnect callback. Invalid frames do not update the snapshot.

Verification:

- `bash client/addons/pw2-createaddition-fixture.sh PACK JAVA17` reproduces
  `pw2-createaddition-vectors.tsv`: 16 original indexed writer/reader/rewriter
  frames including signed extrema and both overflow directions. The standalone
  process invokes the original **decoded** cache application callback for all
  eight energy frames and checks all three native fields, not just byte layout.
- `OMNI_PW2_CREATEADDITION_NATIVE=1` on the coordinated native stock-channel
  capture supplies `createaddition-native.tsv` from the original loaded
  `CreateAddition.Network` writer. It encodes both packet classes locally and
  does not dispatch a packet or change the dedicated server's display cache.
- `OMNI_PW2_CREATEADDITION_NATIVE_DIR=FRAMES node --test client/addons/pw2-createaddition.test.js`
  checks the actual stock channel's two registrations, all 16 vectors against
  the fresh native capture, malformed/inverted directions, isolation and logout.

A successful codec or registry comparison is not a successful client login,
and no confirmation of a received in-world energy notification follows from it.
