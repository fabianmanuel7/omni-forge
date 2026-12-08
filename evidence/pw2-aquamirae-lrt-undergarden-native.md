# PW2: scroll sound, LR Tactical config, and detached crit-particle packet

Exact Prehistoric World 2 9.3.0, 303 original server JARs, Forge 47.4.20.
The origin of each packet and original codec were tested separately from
the real headless admission attempt.

- [Aquamirae](../client/addons/pw2-aquamirae-scroll.md): the stock original
  emitter sends ID 0 with the signed int from 0 through 7, inclusive.
  Twelve standalone original registered-codec vectors verified all eight
  emitted values and four wire-only controls. The scoped headless receiver
  records just the fixed local sound request; it doesn't play audio, run
  server-side scroll logic or reply.
- [LR Tactical](pw2-lrt-server-config.md): in the native queue we checked
  the four fields across three tables, including the distinct integer and
  double fields with the same leaf name. All four original already-loaded
  holders matched. The NightConfig cross-read validated six original and
  fifteen changed documents, including the preserved Tom's Storage control.
  Seven files are supported counting Forge itself, not the whole 36-frame
  config queue. These were independent writer/loader checks, not actual
  socket config receipts.
- [Undergarden](../client/addons/pw2-undergarden-crit.md): the original
  registered writer and reader agree byte-for-byte across three specimens,
  including a type that exists in the 731-entry original registry but
  isn't valid for the native ParticleOptions cast. The detached reader
  does not create entities and retains no state. The channel is **not**
  advertised; it still needs the current world's entity lifetime view.

Integrated original-fixture run: **776 passed, 200 optional skips, 0
failed (976 total)**. The native exporter stopped cleanly; no production
operation was performed.
