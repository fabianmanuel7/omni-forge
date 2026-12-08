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
that inventory. No such event is scheduled during this verification. The Node
codec requires an explicit `open_curios` action and constructs bytes only. It
does not know the live session's current UI/player state, write a packet,
install any handler, accept this channel in the inbound direction, or claim
admission support. Login, use of the action in a world, and GUI behavior were
not tested.

Reproduce in a checkout with the original stock server files and Java 17:

```sh
set -o pipefail
bash client/addons/pw2-crafting-on-a-stick-fixture.sh /path/to/installed/PW2 /path/to/jdk/bin/java |
  diff -u client/addons/pw2-crafting-on-a-stick.golden.txt -
node --test client/addons/pw2-crafting-on-a-stick.test.js
```
