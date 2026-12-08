# PW2 9.3.0: JEArchaeology, Easy Magic and offline entry checks

Forge 47.4.20, the original 303 server JARs, local and disposable.
This batch adds two scoped passive receivers, not all PW2 client behavior.
Neither takes player actions or writes a packet.

- [JEArchaeology](../client/addons/pw2-jearchaeology.md) handled both
  **PLAY_TO_CLIENT** catalog packets. A stock Forge capture called the
  original catalog producers. Node independently read the resulting 1
  sniffing recipe and 19 brushing recipes, plus four original registered
  codec controls, through that boot's 17,064-entry item snapshot.
- [Easy Magic](../client/addons/pw2-easy-magic.md) handled the single hint
  message in the current matching Easy Magic screen only. The stock
  registered PuzzlesLib decoder round-tripped four native frames. The
  independent replay exercised the real session dispatcher, the original
  28 Forge registry frames, actual 763 OpenScreen bytes, 257 menu identities
  and 140 enchantment identities. It checked physical input, stale windows,
  a close, and zero writes. No in-world GUI was opened by OmniForge.
- The detached [entity witness](../client/pw2-live-world-entities.md) now
  recognizes one original Lootr minecart factory path from validated
  session-local type identities. The 1,216 original registry rows match the
  earlier native authority. Protocol tests cover multiple carts, removal,
  ID reuse and same-dimension reset. No real cart spawn was captured and no
  Lootr capability is announced.

The original Java captures used an opt-in read-only fixture, not a bot.
The subsequent [offline comparison](pw2-offline-jea-easy-recheck.json)
uses an independent **unmodified** stock boot, with no capture mod, one
synthetic allowlisted account and the previous/candidate profiles on
separate actual sockets. Its rejection counts are from Forge's log, not
offered advertisements or decoded packets. A lower rejection count or
another prefetched registry frame is not a successful join.

When both connections actually complete, the
[offline harness](pw2-offline-entry.md) now requires the separate
`offline-join-proof.json`: no missing channels, both ordered client
receipts, both native join/leave sequences, and a clean shutdown. Tests
exercise the proof gate; they are not stock world-entry evidence.

Integrated test run: 808 passed, 204 optional checks skipped, zero failed
(1,012 total). No live production server, authentication account,
production allowlist, or EC2 deployment was used.
