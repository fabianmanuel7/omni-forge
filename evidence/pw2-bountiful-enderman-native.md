# PW2: Bountiful clipboard, Enderman flash, and Tom’s configuration

Stock PW2 9.3.0 / Forge 47.4.20, 303 original server JARs. Both
receive-only IDs were checked against the same fresh native network
inventory. The separate stock-JAR Java fixtures ran sequentially without
a world, connection or player:

- [Bountiful clipboard](../client/addons/pw2-bountiful-clipboard.md)
  round-tripped four original serializer/wrapper vectors. Only the
  ephemeral session's own virtual clipboard is updated. Empty input
  leaves it unchanged, text is not echoed, and replacement or disconnect
  clears old retained bytes. The client does not use the host clipboard
  and does not advertise the other Bountiful channels.
- [Enderman flash](../client/addons/pw2-enderman-flash.md) round-tripped
  the original empty body under Forge's exact ID 1, and the original
  callback set a coalescing flag twice without another effect. The
  headless receiver records one request, not a fake hurt event or
  rendered overlay, and clears the state at disconnect.

The independent native queue contained 36 config frames; [Tom’s Simple
Storage](pw2-toms-server-config.md) is included among the six supported
files (counting Forge itself). The harness observed the already-loaded
ten scalar fields in the original singleton and cross-read the
same-boot bytes. Five original configs and twelve changed samples matched
the stock NightConfig parser. This proves neither a storage interaction
nor that a headless socket reached this queue position.

Integrated exact-fixture run: **765 passed, 199 optional skips, 0 failed
(964 total)**. Neither native JVM touched a production system.
