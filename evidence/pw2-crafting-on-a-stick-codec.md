# PW2 9.3.0: Crafting on a Stick serverbound action

Exact mod: `crafting-on-a-stick-1.20.1-1.1.5.jar`, SHA-256
`b66dada0efff8ce5e89ecf84fdeb7b38ef4d72f23fb89644dec7065690858eac`.
The stock [STATUS inventory](prehistoric-world-2-9.3.0.json),
[native channel census](fixtures/pw2-native-channels.tsv), and [native packet
table](fixtures/pw2-native-packets-0.tsv) prove the required channel is
`crafting_on_a_stick:main@1.0.0`, not version `1`. The exact JAR
`COASPacketHandler` declares the same string as its supplier and both
acceptance predicates. It registers only discriminator 0,
`SBOpenCurios`, with the explicit direction `PLAY_TO_SERVER`.

The original writer and reader each operate on an empty packet body. The
native Java probe calls both from the pinned original JAR. It separately
prepends the one-byte Forge discriminator from the previously captured stock
registration, obtaining `00` (no body). This is not an independent rerun of
the stock registration census or a full server boot.

The original client sends this only when the Curios key is consumed with a
local player and no open screen. On the server, the handler looks up the
sender's equipped Curios slots and invokes each eligible ItemOnAStick from
that inventory. No such event is scheduled during verification.

The exact-stock loopback candidate can explicitly enable the **send-only**
capability with `liveCraftingOnAStick: true`. Ordinary profiles stay unchanged.
The canonical factory provides a typed, revocable control: the optional
`runSession` callback `onPw2CraftingActions(actions)` can capture the
single operation `actions.openCurios()`. Constructing, binding, joining,
spawning, and reconnecting do **not** send a request. The operation takes
no arguments. It requires the channel's matching negotiated version, an
accepted PLAY login with verified registry NBT, and a confirmed teleport;
respawn requires a new position before another use. Known open screens
suppress the control, and teardown revokes it without retaining the client.
All clientbound frames on this channel are rejected, including the valid
serverbound byte used in the wrong direction. An overlapping login or raw
observer cannot claim the channel.

The full session path was tested with recorded early-login packets and a
synthetic peer, including one **explicit** write captured in memory. No
such write is made in the real server diagnostic, and no GUI result,
server-side item use, or admission is inferred from the synthetic test.

Reproduce in a checkout with the original stock server files and Java 17:

```sh
set -o pipefail
bash client/addons/pw2-crafting-on-a-stick-fixture.sh /path/to/installed/PW2 /path/to/jdk/bin/java |
  diff -u client/addons/pw2-crafting-on-a-stick.golden.txt -
node --test client/addons/pw2-crafting-on-a-stick.test.js client/pw2-live-crafting-on-a-stick.test.js
```
